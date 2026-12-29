/**
 * P11 unit (through the real IPC handlers): Session Restore — previewing a
 * saved Session (`sessions:restorePreview`) and restoring it through the one
 * Launch engine (`launch:restore`).
 *
 * Covers:
 *   - preview classification: will open, will run (autoRun), will ask
 *     (unapproved command), missing-exe, missing-folder, empty-command
 *   - disabled snapshot items excluded from preview and restore plan
 *   - end-to-end acceptance scenario: 2 apps (1 missing on disk, 1 valid) +
 *     1 approved command + 1 unapproved command
 *   - snapshot isolation & immutability: Restore never edits or re-enables
 *     anything in workspace_items, workspaces, or sessions — even when the
 *     user answers "Always allow" during Restore
 */
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  dialog: {
    showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] }))
  }
}))

import type { IpcEnvelope } from '@shared/ipc-contract'
import type {
  LaunchProgressEvent,
  LaunchResult,
  RestorePreview,
  Session,
  WorkspaceItem
} from '@shared/types'
import { closeDatabase, openDatabase } from '../../src/main/db/database'
import { runMigrations } from '../../src/main/db/migrations'
import { listItemsByWorkspace } from '../../src/main/db/repositories/items'
import { createSession, getSession } from '../../src/main/db/repositories/sessions'
import { getWorkspace } from '../../src/main/db/repositories/workspaces'
import {
  OwnedProcesses,
  type CommandChild,
  type CommandSpawn
} from '../../src/main/engine/processes'
import type { ApplicationSpawn, SpawnedChild } from '../../src/main/engine/steps'
import type { IpcEventSink } from '../../src/main/ipc/deps'
import type { HandlerRegistrar } from '../../src/main/ipc/handle'
import { registerAllHandlers } from '../../src/main/ipc'
import type { PathKind } from '../../src/main/security/itemPaths'

type FakeListener = (event: unknown, raw: unknown) => Promise<IpcEnvelope<unknown>>

class FakeChild extends EventEmitter {
  pid?: number
  constructor(pid: number) {
    super()
    this.pid = pid
  }
  unref(): void {}
}

interface Harness {
  invoke(channel: string, input: unknown): Promise<IpcEnvelope<unknown>>
  ok<T>(channel: string, input: unknown): Promise<T>
  progress: LaunchProgressEvent[]
  results: LaunchResult[]
  nextResult(after: number): Promise<LaunchResult>
  waitForProgress(predicate: (event: LaunchProgressEvent) => boolean): Promise<LaunchProgressEvent>
  createWorkspace(name: string): Promise<string>
  addItem(workspaceId: string, input: Record<string, unknown>): Promise<string>
  missingExes: Set<string>
  missingFolders: Set<string>
  openedApps: string[]
  openedFolders: string[]
  openedUrls: string[]
  commandSpawn: ReturnType<typeof vi.fn<CommandSpawn>>
  commandRegistry: OwnedProcesses
}

function buildHarness(db: DatabaseSync, dataDir: string): Harness {
  const handlers = new Map<string, FakeListener>()
  const registrar: HandlerRegistrar = {
    handle(channel, listener) {
      handlers.set(channel, listener as FakeListener)
    }
  }

  const progress: LaunchProgressEvent[] = []
  const results: LaunchResult[] = []
  const progressWaiters: Array<() => void> = []
  const resultWaiters: Array<() => void> = []

  const events: IpcEventSink = {
    launchProgress(event) {
      progress.push(event)
      for (const wake of progressWaiters.splice(0)) wake()
    },
    launchResult(result) {
      results.push(result)
      for (const wake of resultWaiters.splice(0)) wake()
    }
  }

  const missingExes = new Set<string>()
  const missingFolders = new Set<string>()
  const openedApps: string[] = []
  const openedFolders: string[] = []
  const openedUrls: string[] = []
  let nextPid = 7000

  const appSpawn: ApplicationSpawn = (exePath) => {
    openedApps.push(exePath)
    const child = new FakeChild(nextPid++)
    queueMicrotask(() => child.emit('exit', 0, null))
    return child as unknown as SpawnedChild
  }

  const commandSpawn = vi.fn<CommandSpawn>(() => {
    const child = new FakeChild(nextPid++)
    queueMicrotask(() => child.emit('exit', 0, null))
    return child as unknown as CommandChild
  })
  const commandRegistry = new OwnedProcesses()

  const resolveExecutable = async (exePath: string) =>
    missingExes.has(exePath)
      ? ({ ok: false, code: 'ENOENT', message: `Executable not found: ${exePath}` } as const)
      : ({ ok: true, exePath, viaWhere: false } as const)

  const statKind = async (path: string): Promise<PathKind> =>
    missingFolders.has(path) ? 'missing' : 'directory'

  registerAllHandlers(registrar, {
    db,
    dataDir,
    events,
    stepDeps: {
      spawn: appSpawn,
      resolveExecutable,
      settleMs: 10,
      statKind,
      openPath: async (path) => {
        openedFolders.push(path)
        return ''
      },
      openExternal: async (url) => {
        openedUrls.push(url)
      },
      findBrowser: async () => null
    },
    itemPathDeps: {
      resolveExecutable,
      statKind
    },
    commandRuntime: {
      spawn: commandSpawn,
      killTree: vi.fn(async () => {}),
      settleMs: 10,
      registry: commandRegistry
    }
  })

  const invoke = async (channel: string, input: unknown): Promise<IpcEnvelope<unknown>> => {
    const listener = handlers.get(channel)
    if (listener === undefined) throw new Error(`No handler for ${channel}`)
    return await listener({}, input)
  }

  const ok = async <T>(channel: string, input: unknown): Promise<T> => {
    const reply = await invoke(channel, input)
    if (!reply.ok) {
      throw new Error(`${channel} failed: ${reply.error.code} ${reply.error.message}`)
    }
    return reply.data as T
  }

  const nextResult = (after: number): Promise<LaunchResult> =>
    new Promise((resolve, reject) => {
      if (results.length > after) {
        resolve(results[after]!)
        return
      }
      const timer = setTimeout(() => reject(new Error('Timed out waiting for launch:result')), 3000)
      const check = (): void => {
        if (results.length > after) {
          clearTimeout(timer)
          resolve(results[after]!)
          return
        }
        resultWaiters.push(check)
      }
      resultWaiters.push(check)
    })

  const waitForProgress = (
    predicate: (event: LaunchProgressEvent) => boolean
  ): Promise<LaunchProgressEvent> =>
    new Promise((resolve, reject) => {
      const existing = progress.find(predicate)
      if (existing !== undefined) {
        resolve(existing)
        return
      }
      const timer = setTimeout(
        () => reject(new Error('Timed out waiting for launch:progress')),
        3000
      )
      const check = (): void => {
        const match = progress.find(predicate)
        if (match !== undefined) {
          clearTimeout(timer)
          resolve(match)
          return
        }
        progressWaiters.push(check)
      }
      progressWaiters.push(check)
    })

  return {
    invoke,
    ok,
    progress,
    results,
    nextResult,
    waitForProgress,
    createWorkspace: async (name) => {
      const ws = await ok<{ id: string }>('workspaces:create', { name })
      return ws.id
    },
    addItem: async (workspaceId, input) => {
      const item = await ok<WorkspaceItem>('items:create', { workspaceId, ...input })
      return item.id
    },
    missingExes,
    missingFolders,
    openedApps,
    openedFolders,
    openedUrls,
    commandSpawn,
    commandRegistry
  }
}

describe('session restore preview and execution through IPC', () => {
  let dataDir: string
  let db: DatabaseSync
  let harness: Harness

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'aureon-restore-'))
    db = openDatabase(join(dataDir, 'context.db'))
    runMigrations(db, { dataDir })
    harness = buildHarness(db, dataDir)
  })

  afterEach(() => {
    try {
      closeDatabase(db)
    } catch {
      // Already closed by the test.
    }
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('returns NOT_FOUND when previewing or restoring a missing session', async () => {
    const previewReply = await harness.invoke('sessions:restorePreview', { id: 'no-such-session' })
    expect(previewReply.ok).toBe(false)
    if (!previewReply.ok) expect(previewReply.error.code).toBe('NOT_FOUND')

    const restoreReply = await harness.invoke('launch:restore', { sessionId: 'no-such-session' })
    expect(restoreReply.ok).toBe(false)
    if (!restoreReply.ok) expect(restoreReply.error.code).toBe('NOT_FOUND')
  })

  it('classifies preview steps accurately and excludes disabled items', async () => {
    const wsId = await harness.createWorkspace('Preview WS')
    const missingExe = 'C:/Apps/Deleted.exe'
    const missingDir = 'C:/Missing/Folder'
    harness.missingExes.add(missingExe)
    harness.missingFolders.add(missingDir)

    const session = createSession(db, {
      workspaceId: wsId,
      name: 'Preview test',
      snapshot: {
        v: 1,
        items: [
          {
            itemId: 'app-ok',
            itemType: 'application',
            name: 'Notepad',
            sortOrder: 0,
            enabled: true,
            configuration: { exePath: 'C:/Windows/System32/notepad.exe', args: [], workingDir: '', delayMs: 0 }
          },
          {
            itemId: 'app-missing',
            itemType: 'application',
            name: 'Gone App',
            sortOrder: 1,
            enabled: true,
            configuration: { exePath: missingExe, args: [], workingDir: '', delayMs: 0 }
          },
          {
            itemId: 'folder-ok',
            itemType: 'folder',
            name: 'Portfolio',
            sortOrder: 2,
            enabled: true,
            configuration: { path: 'C:/Projects/Portfolio', description: '' }
          },
          {
            itemId: 'folder-missing',
            itemType: 'folder',
            name: 'Unplugged Drive',
            sortOrder: 3,
            enabled: true,
            configuration: { path: missingDir, description: '' }
          },
          {
            itemId: 'site-ok',
            itemType: 'website',
            name: 'GitHub',
            sortOrder: 4,
            enabled: true,
            configuration: { url: 'https://github.com', browser: 'default' }
          },
          {
            itemId: 'cmd-approved',
            itemType: 'command',
            name: 'Dev Server',
            sortOrder: 0,
            enabled: true,
            configuration: {
              shell: 'cmd',
              script: 'npm run dev',
              workingDirectory: 'C:/Projects/Portfolio',
              autoRun: true,
              keepRunning: true,
              timeoutMs: null
            }
          },
          {
            itemId: 'cmd-unapproved',
            itemType: 'command',
            name: 'Build Check',
            sortOrder: 1,
            enabled: true,
            configuration: {
              shell: 'powershell',
              script: 'npm test',
              workingDirectory: '',
              autoRun: false,
              keepRunning: false,
              timeoutMs: null
            }
          },
          {
            itemId: 'cmd-empty',
            itemType: 'command',
            name: 'Empty Cmd',
            sortOrder: 2,
            enabled: true,
            configuration: {
              shell: 'cmd',
              script: '   ',
              workingDirectory: '',
              autoRun: true,
              keepRunning: false,
              timeoutMs: null
            }
          },
          {
            itemId: 'disabled-app',
            itemType: 'application',
            name: 'Disabled App',
            sortOrder: 5,
            enabled: false,
            configuration: { exePath: 'C:/Windows/System32/notepad.exe', args: [], workingDir: '', delayMs: 0 }
          }
        ]
      }
    })

    const preview = await harness.ok<RestorePreview>('sessions:restorePreview', { id: session.id })
    expect(preview.session.id).toBe(session.id)
    expect(preview.steps).toEqual([
      { index: 0, kind: 'application', name: 'Notepad', willRun: true },
      { index: 1, kind: 'application', name: 'Gone App', willRun: false, problem: 'missing-exe' },
      { index: 2, kind: 'folder', name: 'Portfolio', willRun: true },
      { index: 3, kind: 'folder', name: 'Unplugged Drive', willRun: false, problem: 'missing-folder' },
      { index: 4, kind: 'website', name: 'GitHub', willRun: true },
      { index: 5, kind: 'command', name: 'Dev Server', willRun: true },
      {
        index: 6,
        kind: 'command',
        name: 'Build Check',
        willRun: false,
        problem: 'unapproved-command'
      },
      { index: 7, kind: 'command', name: 'Empty Cmd', willRun: false, problem: 'empty-command' }
    ])
  })

  it('acceptance: restores 2 apps (1 missing), 1 approved command, and 1 unapproved command without touching workspace_items', async () => {
    const wsId = await harness.createWorkspace('Dev')
    const validExe = 'C:/Windows/System32/notepad.exe'
    const deletedExe = 'C:/Apps/WillBeDeleted.exe'

    await harness.addItem(wsId, {
      itemType: 'application',
      name: 'Notepad',
      configuration: { exePath: validExe, args: [], workingDir: '', delayMs: 0 }
    })
    await harness.addItem(wsId, {
      itemType: 'application',
      name: 'Temp Tool',
      configuration: { exePath: deletedExe, args: [], workingDir: '', delayMs: 0 }
    })
    await harness.addItem(wsId, {
      itemType: 'command',
      name: 'Approved Echo',
      configuration: {
        shell: 'cmd',
        script: 'echo ok',
        workingDirectory: '',
        autoRun: true,
        keepRunning: false,
        timeoutMs: null
      }
    })
    const unapprovedId = await harness.addItem(wsId, {
      itemType: 'command',
      name: 'Ask First',
      configuration: {
        shell: 'cmd',
        script: 'echo ask',
        workingDirectory: '',
        autoRun: false,
        keepRunning: false,
        timeoutMs: null
      }
    })

    // Save the session while both exes exist.
    const saved = await harness.ok<Session>('sessions:create', {
      workspaceId: wsId,
      name: 'Dev — Snapshot'
    })

    // Now delete one exe on disk AND mutate the live workspace (disable unapproved command).
    harness.missingExes.add(deletedExe)
    await harness.ok('items:update', { id: unapprovedId, patch: { enabled: false } })
    const workspaceBefore = getWorkspace(db, wsId)
    const itemsBefore = listItemsByWorkspace(db, wsId)
    const sessionBefore = getSession(db, saved.id)

    // 1. Preview marks the deleted app as missing and the unapproved command as will-ask.
    const preview = await harness.ok<RestorePreview>('sessions:restorePreview', { id: saved.id })
    expect(preview.steps).toEqual([
      { index: 0, kind: 'application', name: 'Notepad', willRun: true },
      { index: 1, kind: 'application', name: 'Temp Tool', willRun: false, problem: 'missing-exe' },
      { index: 2, kind: 'command', name: 'Approved Echo', willRun: true },
      { index: 3, kind: 'command', name: 'Ask First', willRun: false, problem: 'unapproved-command' }
    ])

    // 2. Restore runs on the snapshot; unapproved command prompts.
    const resultPromise = harness.nextResult(0)
    const { launchId } = await harness.ok<{ launchId: string }>('launch:restore', {
      sessionId: saved.id
    })

    const awaiting = await harness.waitForProgress(
      (event) => event.launchId === launchId && event.state === 'awaiting'
    )
    expect(awaiting.stepIndex).toBe(3)
    expect(awaiting.approval?.name).toBe('Ask First')
    expect(awaiting.approval?.script).toBe('echo ask')

    // Even answering always=true during Restore must NOT write back to workspace_items.
    await harness.ok('launch:respond', {
      launchId,
      stepIndex: awaiting.stepIndex,
      allow: true,
      always: true
    })

    const result = await resultPromise
    expect(result.status).toBe('partially-completed')
    expect(result.counts).toEqual({ opened: 3, failed: 1, skipped: 0, stillRunning: 0 })
    expect(result.steps.map((s) => ({ name: s.name, state: s.state }))).toEqual([
      { name: 'Notepad', state: 'opened' },
      { name: 'Temp Tool', state: 'failed' },
      { name: 'Approved Echo', state: 'opened' },
      { name: 'Ask First', state: 'opened' }
    ])
    expect(result.steps[1]?.error?.code).toBe('ENOENT')
    expect(harness.openedApps).toEqual([validExe])
    expect(harness.commandSpawn).toHaveBeenCalledTimes(2)

    // 3. Nothing was written back to workspaces, workspace_items, or sessions.
    expect(getWorkspace(db, wsId)).toEqual(workspaceBefore)
    expect(listItemsByWorkspace(db, wsId)).toEqual(itemsBefore)
    expect(getSession(db, saved.id)).toEqual(sessionBefore)
  })

  it('refuses to restore a session with no enabled items', async () => {
    const wsId = await harness.createWorkspace('Empty')
    const saved = await harness.ok<Session>('sessions:create', {
      workspaceId: wsId,
      name: 'Empty session'
    })

    const preview = await harness.ok<RestorePreview>('sessions:restorePreview', { id: saved.id })
    expect(preview.steps).toEqual([])

    const reply = await harness.invoke('launch:restore', { sessionId: saved.id })
    expect(reply.ok).toBe(false)
    if (!reply.ok) expect(reply.error.code).toBe('EMPTY_SESSION')
  })
})
