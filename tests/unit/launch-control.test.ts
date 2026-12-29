/**
 * P7 unit (through the real IPC handlers): the Launch engine's controls —
 * sequential and parallel plans, the default mode preference, launch:cancel,
 * launch:retry and launch:skip.
 *
 * Everything runs against a temporary database and fake step dependencies, so
 * no test opens a window, a browser or a shell.
 */
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The item handlers import Electron's dialog for the file pickers; the
// channels under test never open a dialog.
vi.mock('electron', () => ({
  dialog: {
    showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] }))
  }
}))

import type { IpcEnvelope } from '@shared/ipc-contract'
import type { LaunchProgressEvent, LaunchResult } from '@shared/types'
import { closeDatabase, openDatabase } from '../../src/main/db/database'
import { runMigrations } from '../../src/main/db/migrations'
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

class FakeCommandChild extends EventEmitter {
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
  setExecutableAvailable(available: boolean): void
  commandSpawn: ReturnType<typeof vi.fn<CommandSpawn>>
  commandKill: ReturnType<typeof vi.fn<(pid: number) => Promise<void>>>
  commandRegistry: OwnedProcesses
  openedFolders: string[]
  openedUrls: string[]
}

describe('launch controls through the IPC handlers', () => {
  let dataDir: string
  let db: DatabaseSync
  let harness: Harness

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'aureon-launch-'))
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

  it('refuses to launch an empty workspace or one with only disabled items', async () => {
    const emptyId = await harness.createWorkspace('Empty WS')
    const emptyReply = await harness.invoke('launch:start', { workspaceId: emptyId })
    expect(emptyReply.ok).toBe(false)
    if (!emptyReply.ok) expect(emptyReply.error.code).toBe('EMPTY_WORKSPACE')

    const emptyDetail = await harness.ok<{ lastOpenedAt: string | null }>('workspaces:get', {
      id: emptyId
    })
    expect(emptyDetail.lastOpenedAt).toBeNull()
    expect(harness.results).toHaveLength(0)

    const disabledId = await harness.createWorkspace('Disabled WS')
    const itemId = await harness.addItem(disabledId, {
      itemType: 'folder',
      name: 'Docs',
      configuration: { path: 'C:/Windows' }
    })
    await harness.ok('items:update', { id: itemId, patch: { enabled: false } })
    const disabledReply = await harness.invoke('launch:start', { workspaceId: disabledId })
    expect(disabledReply.ok).toBe(false)
    if (!disabledReply.ok) {
      expect(disabledReply.error.code).toBe('EMPTY_WORKSPACE')
      expect(disabledReply.error.message).toContain('no enabled items')
    }
    expect(harness.results).toHaveLength(0)
  })

  it('launches applications, folders and websites in configured order and reports every step', async () => {
    const workspaceId = await harness.createWorkspace('Dev test')
    // Only the application's executable is missing.
    harness.setExecutableAvailable(false)
    await harness.addItem(workspaceId, {
      itemType: 'website',
      name: 'GitHub',
      configuration: { url: 'https://github.com' }
    })
    await harness.addItem(workspaceId, {
      itemType: 'application',
      name: 'Missing app',
      configuration: { exePath: 'C:/no/such/app.exe' }
    })
    await harness.addItem(workspaceId, {
      itemType: 'folder',
      name: 'Docs',
      configuration: { path: 'C:/Windows' }
    })

    const { launchId } = await harness.ok<{ launchId: string }>('launch:start', { workspaceId })
    const result = await harness.nextResult(0)

    expect(result.launchId).toBe(launchId)
    expect(result.steps.map((step) => [step.itemType, step.state])).toEqual([
      ['website', 'opened'],
      ['application', 'failed'],
      ['folder', 'opened']
    ])
    expect(result.steps[1]?.error?.code).toBe('ENOENT')
    expect(result.counts).toEqual({ opened: 2, failed: 1, skipped: 0, stillRunning: 0 })
    expect(result.status).toBe('partially-completed')
    expect(harness.openedUrls).toEqual(['https://github.com'])
    expect(harness.openedFolders).toEqual(['C:/Windows'])
    expect(harness.progress.map((event) => `${event.stepIndex}:${event.state}`)).toEqual([
      '0:running',
      '0:opened',
      '1:running',
      '1:failed',
      '2:running',
      '2:opened'
    ])
  })

  it('uses the stored defaultLaunchMode when the renderer passes no mode', async () => {
    const workspaceId = await harness.createWorkspace('Par test')
    await harness.addItem(workspaceId, {
      itemType: 'application',
      name: 'App',
      configuration: { exePath: 'C:/Program Files/App/app.exe' }
    })
    await harness.addItem(workspaceId, {
      itemType: 'folder',
      name: 'Docs',
      configuration: { path: 'C:/Windows' }
    })
    await harness.ok('prefs:set', { key: 'defaultLaunchMode', value: 'parallel' })

    await harness.ok('launch:start', { workspaceId })
    const result = await harness.nextResult(0)

    expect(result.status).toBe('completed')
    // In parallel both steps started before either one reported its outcome;
    // sequential would have reported 0:opened before 1:running.
    const states = harness.progress.map((event) => `${event.stepIndex}:${event.state}`)
    expect(states.slice(0, 2)).toEqual(['0:running', '1:running'])
    expect(states).toContain('0:opened')
    expect(states).toContain('1:opened')
  })

  it('cancels a running Launch: stops the remaining steps, keeps a long command, kills a short one', async () => {
    const workspaceId = await harness.createWorkspace('Cancel test')
    await harness.addItem(workspaceId, {
      itemType: 'folder',
      name: 'Docs',
      configuration: { path: 'C:/Windows' }
    })
    // Commands are planned last: the long one settles as stillRunning, then
    // the short one waits out its finish window until the cancel.
    await harness.addItem(workspaceId, {
      itemType: 'command',
      name: 'Dev server',
      configuration: {
        shell: 'cmd',
        script: 'npm run dev',
        workingDirectory: 'C:/proj',
        autoRun: true,
        keepRunning: true,
        timeoutMs: null
      }
    })
    await harness.addItem(workspaceId, {
      itemType: 'command',
      name: 'Build once',
      configuration: {
        shell: 'cmd',
        script: 'npm run build',
        workingDirectory: 'C:/proj',
        autoRun: true,
        keepRunning: false,
        timeoutMs: null
      }
    })

    const { launchId } = await harness.ok<{ launchId: string }>('launch:start', { workspaceId })
    // Wait until the short command is being waited for.
    await harness.waitForProgress(
      (event) => event.stepIndex === 2 && event.state === 'running'
    )
    // Give the spawn a turn to register the owned process.
    await new Promise((resolve) => setTimeout(resolve, 30))

    await harness.ok('launch:cancel', { launchId })
    const result = await harness.nextResult(0)

    expect(result.steps.map((step) => step.state)).toEqual(['opened', 'stillRunning', 'cancelled'])
    expect(result.counts).toEqual({ opened: 1, failed: 0, skipped: 0, stillRunning: 1 })
    expect(result.status).toBe('cancelled')

    // The short command was killed, the long one is still owned.
    expect(harness.commandKill).toHaveBeenCalledTimes(1)
    expect(harness.commandKill).toHaveBeenCalledWith(4001)
    expect(harness.commandRegistry.has(4000)).toBe(true)
    expect(harness.commandRegistry.has(4001)).toBe(false)

    // A finished Launch cannot be cancelled again.
    const again = await harness.invoke('launch:cancel', { launchId })
    expect(again.ok).toBe(false)
    if (!again.ok) expect(again.error.code).toBe('NOT_FOUND')

    const unknown = await harness.invoke('launch:cancel', { launchId: 'no-such-launch' })
    expect(unknown.ok).toBe(false)
    if (!unknown.ok) expect(unknown.error.code).toBe('NOT_FOUND')
  })

  it('cancels a Command that is waiting for approval', async () => {
    const workspaceId = await harness.createWorkspace('Approval cancel')
    await harness.addItem(workspaceId, {
      itemType: 'command',
      name: 'Ask me',
      configuration: {
        shell: 'powershell',
        script: 'Write-Output hi',
        workingDirectory: '',
        autoRun: false,
        keepRunning: true,
        timeoutMs: null
      }
    })

    const { launchId } = await harness.ok<{ launchId: string }>('launch:start', { workspaceId })
    await harness.waitForProgress((event) => event.state === 'awaiting')

    await harness.ok('launch:cancel', { launchId })
    const result = await harness.nextResult(0)

    expect(harness.commandSpawn).not.toHaveBeenCalled()
    expect(result.steps[0]?.state).toBe('cancelled')
    expect(result.status).toBe('cancelled')
  })

  it('retries one failed step and skips another, recomputing the result both times', async () => {
    const workspaceId = await harness.createWorkspace('Retry test')
    harness.setExecutableAvailable(false)
    await harness.addItem(workspaceId, {
      itemType: 'application',
      name: 'Flaky app',
      configuration: { exePath: 'C:/Program Files/Flaky/app.exe' }
    })
    await harness.addItem(workspaceId, {
      itemType: 'folder',
      name: 'Docs',
      configuration: { path: 'C:/Windows' }
    })

    const { launchId } = await harness.ok<{ launchId: string }>('launch:start', { workspaceId })
    const first = await harness.nextResult(0)
    expect(first.status).toBe('partially-completed')
    expect(first.steps.map((step) => step.state)).toEqual(['failed', 'opened'])

    // The path is there now: the retry opens the application.
    harness.setExecutableAvailable(true)
    await harness.ok('launch:retry', { launchId, stepIndex: 0 })
    const retried = await harness.nextResult(1)
    expect(retried.status).toBe('completed')
    expect(retried.counts).toEqual({ opened: 2, failed: 0, skipped: 0, stillRunning: 0 })
    expect(retried.steps.map((step) => step.state)).toEqual(['opened', 'opened'])

    // An opened step is neither failed nor fail-able: retry and skip refuse it.
    const retryOpened = await harness.invoke('launch:retry', { launchId, stepIndex: 0 })
    expect(retryOpened.ok).toBe(false)
    if (!retryOpened.ok) expect(retryOpened.error.code).toBe('INVALID_STATE')

    const skipOpened = await harness.invoke('launch:skip', { launchId, stepIndex: 0 })
    expect(skipOpened.ok).toBe(false)
    if (!skipOpened.ok) expect(skipOpened.error.code).toBe('INVALID_STATE')

    const retryUnknown = await harness.invoke('launch:retry', { launchId, stepIndex: 7 })
    expect(retryUnknown.ok).toBe(false)
    if (!retryUnknown.ok) expect(retryUnknown.error.code).toBe('NOT_FOUND')

    const retryNoLaunch = await harness.invoke('launch:retry', { launchId: 'nope', stepIndex: 0 })
    expect(retryNoLaunch.ok).toBe(false)
    if (!retryNoLaunch.ok) expect(retryNoLaunch.error.code).toBe('NOT_FOUND')

    // A failed step the user skips leaves a Launch that is not called complete.
    const second = await harness.createWorkspace('Skip test')
    harness.setExecutableAvailable(false)
    await harness.addItem(second, {
      itemType: 'application',
      name: 'Gone app',
      configuration: { exePath: 'C:/Program Files/Gone/app.exe' }
    })
    await harness.addItem(second, {
      itemType: 'folder',
      name: 'Docs',
      configuration: { path: 'C:/Windows' }
    })
    const skipLaunch = await harness.ok<{ launchId: string }>('launch:start', {
      workspaceId: second
    })
    const beforeSkip = await harness.nextResult(2)
    expect(beforeSkip.steps[0]?.state).toBe('failed')

    await harness.ok('launch:skip', { launchId: skipLaunch.launchId, stepIndex: 0 })
    const afterSkip = await harness.nextResult(3)
    expect(afterSkip.steps[0]?.state).toBe('skipped')
    expect(afterSkip.steps[0]?.error).toBeUndefined()
    expect(afterSkip.counts).toEqual({ opened: 1, failed: 0, skipped: 1, stillRunning: 0 })
    expect(afterSkip.status).toBe('partially-completed')
  })
})

/** The real handlers over a temp database and fake step dependencies. */
function buildHarness(db: DatabaseSync, dataDir: string): Harness {
  const listeners = new Map<string, FakeListener>()
  const registrar: HandlerRegistrar = {
    handle(channel, listener) {
      listeners.set(channel, listener as FakeListener)
    }
  }
  const invoke = (channel: string, input: unknown): Promise<IpcEnvelope<unknown>> => {
    const listener = listeners.get(channel)
    if (listener === undefined) throw new Error(`No handler registered for ${channel}`)
    return listener(null, input)
  }
  const ok = async <T>(channel: string, input: unknown): Promise<T> => {
    const envelope = await invoke(channel, input)
    if (!envelope.ok) throw new Error(`${channel} failed: ${envelope.error.message}`)
    return envelope.data as T
  }

  const progress: LaunchProgressEvent[] = []
  const results: LaunchResult[] = []
  const sink: IpcEventSink = {
    launchProgress: (event) => progress.push(event),
    launchResult: (result) => results.push(result)
  }

  let executableAvailable = true
  const openedFolders: string[] = []
  const openedUrls: string[] = []
  const commandRegistry = new OwnedProcesses()
  const children: FakeCommandChild[] = []
  const commandSpawn = vi.fn<CommandSpawn>(() => {
    const child = new FakeCommandChild(4000 + children.length)
    children.push(child)
    return child as unknown as CommandChild
  })
  const commandKill = vi.fn<(pid: number) => Promise<void>>(async () => {})
  const statKind = async (_path: string): Promise<PathKind> => 'directory'
  // Applications: a fake child that stays up, so no test starts a real program.
  const appSpawn = vi.fn<ApplicationSpawn>(
    () => new FakeCommandChild(5000) as unknown as SpawnedChild
  )

  registerAllHandlers(registrar, {
    db,
    dataDir,
    events: sink,
    stepDeps: {
      // A long enough settle window that two steps can be told apart.
      settleMs: 40,
      spawn: appSpawn,
      statKind,
      openPath: async (path) => {
        openedFolders.push(path)
        return ''
      },
      openExternal: async (url) => {
        openedUrls.push(url)
      },
      findBrowser: async () => null,
      resolveExecutable: async (exePath) =>
        executableAvailable
          ? ({ ok: true, exePath, viaWhere: false } as const)
          : ({ ok: false, code: 'ENOENT', message: `Executable not found: ${exePath}` } as const)
    },
    commandRuntime: {
      spawn: commandSpawn,
      killTree: commandKill,
      registry: commandRegistry,
      settleMs: 20,
      finishMs: 5000
    }
  })

  return {
    invoke,
    ok,
    progress,
    results,
    async nextResult(after: number): Promise<LaunchResult> {
      const deadline = Date.now() + 4000
      for (;;) {
        const result = results[after]
        if (result !== undefined) return result
        if (Date.now() > deadline) throw new Error('No launch:result event arrived.')
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
    },
    async waitForProgress(
      predicate: (event: LaunchProgressEvent) => boolean
    ): Promise<LaunchProgressEvent> {
      const deadline = Date.now() + 4000
      for (;;) {
        const found = progress.find(predicate)
        if (found !== undefined) return found
        if (Date.now() > deadline) throw new Error('The expected progress event never arrived.')
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
    },
    createWorkspace: async (name) => {
      const workspace = await ok<{ id: string }>('workspaces:create', { name })
      return workspace.id
    },
    addItem: async (workspaceId, input) => {
      const item = await ok<{ id: string }>('items:create', { workspaceId, ...input })
      return item.id
    },
    setExecutableAvailable: (available) => {
      executableAvailable = available
    },
    commandSpawn,
    commandKill,
    commandRegistry,
    openedFolders,
    openedUrls
  }
}
