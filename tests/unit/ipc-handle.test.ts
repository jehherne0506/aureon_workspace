import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { EventEmitter } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

// The item handlers import Electron's dialog for the file pickers; the
// channels under test never open a dialog.
vi.mock('electron', () => ({
  dialog: {
    showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] }))
  }
}))

import { IPC_CHANNELS, type IpcEnvelope } from '@shared/ipc-contract'
import type { LaunchProgressEvent, LaunchResult } from '@shared/types'
import { closeDatabase, openDatabase } from '../../src/main/db/database'
import { runMigrations } from '../../src/main/db/migrations'
import {
  OwnedProcesses,
  type CommandChild,
  type CommandSpawn
} from '../../src/main/engine/processes'
import type { IpcEventSink } from '../../src/main/ipc/deps'
import type { PathKind } from '../../src/main/security/itemPaths'
import {
  createHandle,
  IpcFailure,
  type HandlerRegistrar,
  type IpcListener
} from '../../src/main/ipc/handle'
import { registerAllHandlers } from '../../src/main/ipc'

type FakeListener = (event: unknown, raw: unknown) => Promise<IpcEnvelope<unknown>>

/** Spins until a progress event matching `predicate` has been collected. */
async function waitForProgress(
  progress: LaunchProgressEvent[],
  predicate: (event: LaunchProgressEvent) => boolean
): Promise<LaunchProgressEvent> {
  const started = Date.now()
  for (;;) {
    const found = progress.find(predicate)
    if (found !== undefined) return found
    if (Date.now() - started > 2000) throw new Error('The expected progress event never arrived.')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/** A fake cmd.exe/powershell.exe child: the test decides when it exits. */
class FakeCommandChild extends EventEmitter {
  pid?: number
  unrefed = false

  constructor(pid = 6001) {
    super()
    this.pid = pid
  }

  unref(): void {
    this.unrefed = true
  }
}

function fakeRegistrar(): {
  registrar: HandlerRegistrar
  listeners: Map<string, FakeListener>
  invoke(channel: string, input: unknown): Promise<IpcEnvelope<unknown>>
} {
  const listeners = new Map<string, FakeListener>()
  const registrar: HandlerRegistrar = {
    handle(channel, listener) {
      listeners.set(channel, listener as FakeListener)
    }
  }
  return {
    registrar,
    listeners,
    invoke(channel, input) {
      const listener = listeners.get(channel)
      if (listener === undefined) throw new Error(`No handler registered for ${channel}`)
      return listener(null, input)
    }
  }
}

function collectEvents(): {
  sink: IpcEventSink
  progress: LaunchProgressEvent[]
  results: LaunchResult[]
  waitForResult(): Promise<LaunchResult>
} {
  const progress: LaunchProgressEvent[] = []
  const results: LaunchResult[] = []
  const waiters: Array<(result: LaunchResult) => void> = []
  const sink: IpcEventSink = {
    launchProgress: (event) => {
      progress.push(event)
    },
    launchResult: (result) => {
      results.push(result)
      for (const waiter of waiters) waiter(result)
      waiters.length = 0
    }
  }
  return {
    sink,
    progress,
    results,
    waitForResult(): Promise<LaunchResult> {
      const last = results.at(-1)
      if (last !== undefined) return Promise.resolve(last)
      return new Promise((resolve) => {
        waiters.push(resolve)
      })
    }
  }
}

describe('handle helper', () => {
  it('turns bad input into an ok:false envelope instead of a throw', async () => {
    const fake = fakeRegistrar()
    const handle = createHandle(fake.registrar)
    handle('test:sum', z.object({ a: z.number(), b: z.number() }), (input) => input.a + input.b)

    // The listener itself must resolve (never reject) for invalid input.
    const listener: IpcListener | undefined = fake.listeners.get('test:sum')
    expect(listener).toBeDefined()
    const bad = await listener?.(null, { a: 'one' })

    expect(bad?.ok).toBe(false)
    if (bad !== undefined && !bad.ok) {
      expect(bad.error.code).toBe('VALIDATION_ERROR')
      expect(bad.error.message).toContain('test:sum')
      expect(Array.isArray(bad.error.details)).toBe(true)
    }

    // Missing input (undefined) is also a validation failure, not a crash.
    const missing = await fake.invoke('test:sum', undefined)
    expect(missing.ok).toBe(false)

    const good = await fake.invoke('test:sum', { a: 2, b: 3 })
    expect(good).toEqual({ ok: true, data: 5 })
  })

  it('returns the chosen failure code for IpcFailure and INTERNAL_ERROR otherwise', async () => {
    const fake = fakeRegistrar()
    const handle = createHandle(fake.registrar)
    handle('test:missing', z.object({}), () => {
      throw new IpcFailure('NOT_FOUND', 'Thing not found.')
    })
    handle('test:crash', z.object({}), () => {
      throw new Error('boom')
    })
    handle('test:async', z.object({}), async () => {
      throw new IpcFailure('NOT_IMPLEMENTED', 'Later.')
    })

    const missing = await fake.invoke('test:missing', {})
    expect(missing).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Thing not found.' }
    })

    const crash = await fake.invoke('test:crash', {})
    expect(crash).toEqual({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'boom' } })

    const asyncFailure = await fake.invoke('test:async', {})
    expect(asyncFailure.ok).toBe(false)
    if (!asyncFailure.ok) expect(asyncFailure.error.code).toBe('NOT_IMPLEMENTED')
  })
})

describe('registered handlers', () => {
  let dataDir: string
  let db: DatabaseSync
  let fake: ReturnType<typeof fakeRegistrar>
  let events: ReturnType<typeof collectEvents>
  let installedAppsScan: ReturnType<typeof vi.fn<() => Promise<{ name: string; exePath: string }[]>>>
  // Fakes behind items:testLaunch and items:validate, so no test opens a real
  // Explorer window, browser or executable.
  let openPathResult: string
  let openPathCalls: string[]
  let openExternalCalls: string[]
  let diskKinds: Record<string, PathKind>
  // Fakes behind commands:testLaunch, launch:start and commands:*, so no test
  // ever starts a real shell or kills a real process.
  let commandChild: FakeCommandChild
  let commandSpawn: ReturnType<typeof vi.fn<CommandSpawn>>
  let commandKill: ReturnType<typeof vi.fn<(pid: number) => Promise<void>>>
  let commandRegistry: OwnedProcesses
  let shortcutCalls: string[]
  let startupEnabled: boolean
  let quitCalls: number
  let hideLauncherCalls: number
  let openMainRoutes: Array<string | undefined>
  let appOpenPathCalls: string[]
  let appOpenPathResult: string

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'aureon-ipc-'))
    db = openDatabase(join(dataDir, 'context.db'))
    runMigrations(db, { dataDir })
    fake = fakeRegistrar()
    events = collectEvents()
    installedAppsScan = vi.fn(async () => [
      { name: 'Notepad', exePath: 'C:/Windows/System32/notepad.exe' }
    ])
    openPathResult = ''
    openPathCalls = []
    openExternalCalls = []
    diskKinds = {}
    commandChild = new FakeCommandChild()
    commandSpawn = vi.fn<CommandSpawn>(() => commandChild as unknown as CommandChild)
    commandKill = vi.fn(async (_pid: number) => {})
    commandRegistry = new OwnedProcesses()
    shortcutCalls = []
    startupEnabled = false
    quitCalls = 0
    hideLauncherCalls = 0
    openMainRoutes = []
    appOpenPathCalls = []
    appOpenPathResult = ''
    const statKind = async (path: string): Promise<PathKind> => diskKinds[path] ?? 'directory'
    registerAllHandlers(fake.registrar, {
      db,
      dataDir,
      events: events.sink,
      installedApps: installedAppsScan,
      stepDeps: {
        statKind,
        openPath: async (path) => {
          openPathCalls.push(path)
          return openPathResult
        },
        openExternal: async (url) => {
          openExternalCalls.push(url)
        },
        findBrowser: async () => null
      },
      commandRuntime: {
        spawn: commandSpawn,
        registry: commandRegistry,
        killTree: commandKill,
        settleMs: 15
      },
      itemPathDeps: {
        statKind,
        resolveExecutable: async (exePath) => ({ ok: true, exePath, viaWhere: false })
      },
      shortcuts: {
        init: () => ({ ok: true, conflict: false }),
        setShortcut: (accelerator) => {
          shortcutCalls.push(accelerator)
          return accelerator === 'Control+Alt+Taken'
            ? { ok: false, conflict: true }
            : { ok: true, conflict: false }
        },
        isOk: () => true,
        accelerator: () => 'Control+Alt+K',
        dispose: () => {}
      },
      startup: {
        isEnabled: () => startupEnabled,
        setEnabled: (enabled) => {
          startupEnabled = enabled
          return startupEnabled
        }
      },
      quitApp: () => {
        quitCalls += 1
      },
      hideLauncher: () => {
        hideLauncherCalls += 1
      },
      openMain: (route) => {
        openMainRoutes.push(route)
      },
      appVersion: '0.1.0',
      openPath: async (target) => {
        appOpenPathCalls.push(target)
        return appOpenPathResult
      }
    })
  })

  afterEach(() => {
    try {
      closeDatabase(db)
    } catch {
      // Already closed by the test.
    }
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('registers a handler for every channel in the contract', () => {
    const missing = IPC_CHANNELS.filter((channel) => !fake.listeners.has(channel))
    expect(missing).toEqual([])
    // No channel registered twice or outside the contract.
    expect(fake.listeners.size).toBe(IPC_CHANNELS.length)
  })

  it('runs the workspace channels for real', async () => {
    const invalid = await fake.invoke('workspaces:create', { name: '' })
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) expect(invalid.error.code).toBe('VALIDATION_ERROR')

    const created = await fake.invoke('workspaces:create', {
      name: 'Dev test',
      description: 'Daily work'
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const workspace = created.data as { id: string; name: string; favourite: boolean }

    const list = await fake.invoke('workspaces:list', {})
    expect(list.ok).toBe(true)
    if (list.ok) expect(list.data).toHaveLength(1)

    const detail = await fake.invoke('workspaces:get', { id: workspace.id })
    expect(detail.ok).toBe(true)
    if (detail.ok) {
      expect(detail.data).toMatchObject({ name: 'Dev test', items: [], note: null })
    }

    const favourited = await fake.invoke('workspaces:favourite', {
      id: workspace.id,
      favourite: true
    })
    expect(favourited.ok).toBe(true)
    if (favourited.ok) expect((favourited.data as { favourite: boolean }).favourite).toBe(true)

    const unknown = await fake.invoke('workspaces:get', { id: 'no-such-workspace' })
    expect(unknown.ok).toBe(false)
    if (!unknown.ok) expect(unknown.error.code).toBe('NOT_FOUND')

    const removed = await fake.invoke('workspaces:delete', { id: workspace.id })
    expect(removed).toEqual({ ok: true, data: null })
  })

  it('runs the item channels for real, filling defaults and validating configuration', async () => {
    const created = await fake.invoke('workspaces:create', { name: 'Dev test' })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const workspaceId = (created.data as { id: string }).id

    const badItem = await fake.invoke('items:create', {
      workspaceId,
      itemType: 'application',
      name: 'Bad app',
      configuration: { exePath: 'notepad.exe' }
    })
    expect(badItem.ok).toBe(false)
    if (!badItem.ok) expect(badItem.error.code).toBe('VALIDATION_ERROR')

    const item = await fake.invoke('items:create', {
      workspaceId,
      itemType: 'application',
      name: 'Notepad',
      configuration: { exePath: 'C:/Windows/System32/notepad.exe' }
    })
    expect(item.ok).toBe(true)
    if (!item.ok) return
    const saved = item.data as {
      id: string
      configuration: Record<string, unknown>
      sortOrder: number
    }
    expect(saved.configuration).toEqual({
      exePath: 'C:/Windows/System32/notepad.exe',
      args: [],
      workingDir: '',
      delayMs: 0
    })

    const second = await fake.invoke('items:create', {
      workspaceId,
      itemType: 'website',
      name: 'GitHub',
      configuration: { url: 'https://github.com' }
    })
    expect(second.ok).toBe(true)

    // An update validates the configuration against the stored item type.
    const badUpdate = await fake.invoke('items:update', {
      id: saved.id,
      patch: { configuration: { url: 'https://github.com' } }
    })
    expect(badUpdate.ok).toBe(false)
    if (!badUpdate.ok) expect(badUpdate.error.code).toBe('VALIDATION_ERROR')

    const goodUpdate = await fake.invoke('items:update', {
      id: saved.id,
      patch: { name: 'Notepad (edited)', enabled: false }
    })
    expect(goodUpdate.ok).toBe(true)
    if (goodUpdate.ok) {
      expect(goodUpdate.data).toMatchObject({ name: 'Notepad (edited)', enabled: false })
    }

    const validation = await fake.invoke('items:validate', {
      itemType: 'website',
      configuration: { url: 'javascript:alert(1)' }
    })
    expect(validation.ok).toBe(true)
    if (validation.ok) expect((validation.data as { valid: boolean }).valid).toBe(false)

    const detail = await fake.invoke('workspaces:get', { id: workspaceId })
    expect(detail.ok).toBe(true)
    if (detail.ok) {
      expect((detail.data as { items: unknown[] }).items).toHaveLength(2)
    }

    const duplicate = await fake.invoke('workspaces:duplicate', { id: workspaceId })
    expect(duplicate.ok).toBe(true)
    if (duplicate.ok) {
      const copyId = (duplicate.data as { id: string }).id
      const copyDetail = await fake.invoke('workspaces:get', { id: copyId })
      if (copyDetail.ok) expect((copyDetail.data as { items: unknown[] }).items).toHaveLength(2)
    }

    const reordered = await fake.invoke('items:reorder', { workspaceId, ids: [] })
    expect(reordered).toEqual({ ok: true, data: null })

    const removed = await fake.invoke('items:delete', { id: saved.id })
    expect(removed).toEqual({ ok: true, data: null })
  })

  it('runs the notes, sessions and preferences channels for real', async () => {
    const created = await fake.invoke('workspaces:create', { name: 'Dev test' })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const workspaceId = (created.data as { id: string }).id

    expect(await fake.invoke('notes:get', { workspaceId })).toEqual({ ok: true, data: null })
    const note = await fake.invoke('notes:save', {
      workspaceId,
      current_objective: 'Finish P2',
      next_action: 'Run the tests',
      content: '**bold**'
    })
    expect(note.ok).toBe(true)
    const got = await fake.invoke('notes:get', { workspaceId })
    if (got.ok) {
      expect(got.data).toMatchObject({
        currentObjective: 'Finish P2',
        nextAction: 'Run the tests',
        content: '**bold**'
      })
    }

    const session = await fake.invoke('sessions:create', {
      workspaceId,
      name: 'Dev test — 26 Dec'
    })
    expect(session.ok).toBe(true)
    if (session.ok) {
      const sessionId = (session.data as { id: string }).id
      const detail = await fake.invoke('sessions:get', { id: sessionId })
      expect(detail.ok).toBe(true)
      if (detail.ok) expect(detail.data).toMatchObject({ id: sessionId, items: [] })

      const renamed = await fake.invoke('sessions:rename', { id: sessionId, name: 'Renamed' })
      expect(renamed.ok).toBe(true)
      if (renamed.ok) expect((renamed.data as { name: string }).name).toBe('Renamed')

      const pinned = await fake.invoke('sessions:pin', { id: sessionId, pinned: true })
      expect(pinned.ok).toBe(true)
      if (pinned.ok) expect((pinned.data as { pinned: boolean }).pinned).toBe(true)

      const list = await fake.invoke('sessions:list', { workspaceId })
      expect(list.ok).toBe(true)
      if (list.ok) expect(list.data).toHaveLength(1)

      expect(await fake.invoke('sessions:delete', { id: sessionId })).toEqual({
        ok: true,
        data: null
      })
    }

    const defaults = await fake.invoke('prefs:getAll', {})
    expect(defaults.ok).toBe(true)
    if (defaults.ok) {
      expect(defaults.data).toMatchObject({
        theme: 'system',
        defaultLaunchMode: 'sequential',
        globalShortcut: 'Control+Alt+K',
        closeToTray: true
      })
    }

    const badPref = await fake.invoke('prefs:set', { key: 'theme', value: 'neon' })
    expect(badPref.ok).toBe(false)
    if (!badPref.ok) expect(badPref.error.code).toBe('VALIDATION_ERROR')

    expect(await fake.invoke('prefs:set', { key: 'theme', value: 'dark' })).toEqual({
      ok: true,
      data: null
    })
    const afterSet = await fake.invoke('prefs:getAll', {})
    if (afterSet.ok) expect(afterSet.data).toMatchObject({ theme: 'dark' })
  })

  it('runs the app channels (info, openDataFolder, backup, shortcut, launcher, quit)', async () => {
    const info = await fake.invoke('app:info', {})
    expect(info.ok).toBe(true)
    if (info.ok) {
      const data = info.data as {
        version: string
        node: string
        sqlite: string
        dataDir: string
        dbPath: string
        shortcutOk: boolean
      }
      expect(data.version).toBe('0.1.0')
      expect(data.node).toBe(process.versions.node)
      expect(data.sqlite).toMatch(/^\d+\.\d+\.\d+/)
      expect(data.dataDir).toBe(dataDir)
      expect(data.dbPath).toBe(join(dataDir, 'context.db'))
      expect(data.shortcutOk).toBe(true)
    }

    const opened = await fake.invoke('app:openDataFolder', {})
    expect(opened).toEqual({ ok: true, data: null })
    expect(appOpenPathCalls).toEqual([dataDir])

    appOpenPathResult = 'Could not open folder'
    const openFailed = await fake.invoke('app:openDataFolder', {})
    expect(openFailed.ok).toBe(false)
    if (!openFailed.ok) expect(openFailed.error.code).toBe('OPEN_FAILED')
    appOpenPathResult = ''

    const backup = await fake.invoke('app:backup', {})
    expect(backup.ok).toBe(true)
    if (backup.ok) {
      const { path } = backup.data as { path: string }
      expect(path).toContain(join(dataDir, 'backups'))
      expect(path).toMatch(/context-\d{8}-\d{6}(-\d+)?\.db$/)
      expect(existsSync(path)).toBe(true)
    }

    // P12 app channels are real.
    expect(await fake.invoke('app:setShortcut', { accelerator: 'Control+Alt+K' })).toEqual({
      ok: true,
      data: { ok: true, conflict: false }
    })
    expect(await fake.invoke('app:setShortcut', { accelerator: 'Control+Alt+Taken' })).toEqual({
      ok: true,
      data: { ok: false, conflict: true }
    })
    expect(shortcutCalls).toEqual(['Control+Alt+K', 'Control+Alt+Taken'])

    expect(await fake.invoke('app:hideLauncher', {})).toEqual({ ok: true, data: null })
    expect(hideLauncherCalls).toBe(1)

    expect(await fake.invoke('app:openMain', { route: '/sessions/s-1?restore=1' })).toEqual({
      ok: true,
      data: null
    })
    expect(openMainRoutes).toEqual(['/sessions/s-1?restore=1'])

    expect(await fake.invoke('app:quit', {})).toEqual({ ok: true, data: null })
    expect(quitCalls).toBe(1)

    // startWithWindows delegates to the startup service and reads back OS state.
    expect(await fake.invoke('prefs:set', { key: 'startWithWindows', value: true })).toEqual({
      ok: true,
      data: null
    })
    const prefsAfter = await fake.invoke('prefs:getAll', {})
    expect(prefsAfter.ok).toBe(true)
    if (prefsAfter.ok) expect(prefsAfter.data).toMatchObject({ startWithWindows: true })

    // The P7 launch controls and P11 restore channels are real: unknown ids return NOT_FOUND.
    for (const [channel, input] of [
      ['launch:cancel', { launchId: 'l-1' }],
      ['launch:retry', { launchId: 'l-1', stepIndex: 0 }],
      ['launch:skip', { launchId: 'l-1', stepIndex: 0 }],
      ['launch:restore', { sessionId: 's-1' }],
      ['sessions:restorePreview', { id: 's-1' }]
    ] as const) {
      const result = await fake.invoke(channel, input)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('NOT_FOUND')
    }
  })

  it('starts a Launch over the enabled application items and emits the result', async () => {
    const created = await fake.invoke('workspaces:create', { name: 'Dev test' })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const workspaceId = (created.data as { id: string }).id

    await fake.invoke('items:create', {
      workspaceId,
      itemType: 'application',
      name: 'Missing app',
      configuration: { exePath: 'C:/no/such/app.exe' }
    })

    const started = await fake.invoke('launch:start', { workspaceId })
    expect(started.ok).toBe(true)
    if (!started.ok) return
    const { launchId } = started.data as { launchId: string }
    expect(launchId).not.toBe('')

    const result = await events.waitForResult()
    expect(result.launchId).toBe(launchId)
    expect(result.status).toBe('failed')
    expect(result.counts).toEqual({ opened: 0, failed: 1, skipped: 0, stillRunning: 0 })
    expect(result.steps[0]?.state).toBe('failed')
    expect(result.steps[0]?.error?.code).toBe('ENOENT')
    expect(events.progress.map((event) => event.state)).toEqual(['running', 'failed'])

    // Launching records when the Workspace was last opened.
    const detail = await fake.invoke('workspaces:get', { id: workspaceId })
    expect(detail.ok).toBe(true)
    if (detail.ok) {
      expect((detail.data as { lastOpenedAt: string | null }).lastOpenedAt).not.toBeNull()
    }

    const unknown = await fake.invoke('launch:start', { workspaceId: 'no-such-workspace' })
    expect(unknown.ok).toBe(false)
    if (!unknown.ok) expect(unknown.error.code).toBe('NOT_FOUND')
  })

  it('lists installed applications once per session', async () => {
    const first = await fake.invoke('items:installedApps', {})
    const second = await fake.invoke('items:installedApps', {})

    expect(first).toEqual({
      ok: true,
      data: [{ name: 'Notepad', exePath: 'C:/Windows/System32/notepad.exe' }]
    })
    expect(second).toEqual(first)
    expect(installedAppsScan).toHaveBeenCalledTimes(1)
  })

  it('answers items:testLaunch with one step for applications, folders and websites', async () => {
    const created = await fake.invoke('workspaces:create', { name: 'Dev test' })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const workspaceId = (created.data as { id: string }).id

    const made = await fake.invoke('items:create', {
      workspaceId,
      itemType: 'application',
      name: 'Missing app',
      configuration: { exePath: 'C:/no/such/app.exe' }
    })
    expect(made.ok).toBe(true)
    if (!made.ok) return
    const itemId = (made.data as { id: string }).id

    const test = await fake.invoke('items:testLaunch', { id: itemId })
    expect(test.ok).toBe(true)
    if (test.ok) {
      expect(test.data).toMatchObject({
        stepIndex: 0,
        itemId,
        itemType: 'application',
        state: 'failed'
      })
      expect((test.data as { error?: { code: string } }).error?.code).toBe('ENOENT')
    }

    const missing = await fake.invoke('items:testLaunch', { id: 'no-such-item' })
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.error.code).toBe('NOT_FOUND')

    // A folder that exists is handed to shell.openPath.
    const folder = await fake.invoke('items:create', {
      workspaceId,
      itemType: 'folder',
      name: 'Docs',
      configuration: { path: 'C:/Windows' }
    })
    expect(folder.ok).toBe(true)
    if (!folder.ok) return
    const folderTest = await fake.invoke('items:testLaunch', {
      id: (folder.data as { id: string }).id
    })
    expect(folderTest.ok).toBe(true)
    if (folderTest.ok) {
      expect(folderTest.data).toMatchObject({ itemType: 'folder', state: 'opened' })
    }
    expect(openPathCalls).toEqual(['C:/Windows'])

    // A folder that is not on disk fails before anything is opened.
    diskKinds['C:/no/such/folder'] = 'missing'
    const missingFolder = await fake.invoke('items:create', {
      workspaceId,
      itemType: 'folder',
      name: 'Gone',
      configuration: { path: 'C:/no/such/folder' }
    })
    expect(missingFolder.ok).toBe(true)
    if (!missingFolder.ok) return
    const missingFolderTest = await fake.invoke('items:testLaunch', {
      id: (missingFolder.data as { id: string }).id
    })
    expect(missingFolderTest.ok).toBe(true)
    if (missingFolderTest.ok) {
      expect(missingFolderTest.data).toMatchObject({ state: 'failed' })
      expect((missingFolderTest.data as { error?: { code: string } }).error?.code).toBe('ENOENT')
    }
    expect(openPathCalls).toEqual(['C:/Windows'])

    // A website is handed to shell.openExternal with its validated URL.
    const site = await fake.invoke('items:create', {
      workspaceId,
      itemType: 'website',
      name: 'GitHub',
      configuration: { url: 'https://github.com' }
    })
    expect(site.ok).toBe(true)
    if (!site.ok) return
    const siteTest = await fake.invoke('items:testLaunch', {
      id: (site.data as { id: string }).id
    })
    expect(siteTest.ok).toBe(true)
    if (siteTest.ok) {
      expect(siteTest.data).toMatchObject({ itemType: 'website', state: 'opened' })
    }
    expect(openExternalCalls).toEqual(['https://github.com'])
  })

  it('answers items:validate with errors for bad shapes and warnings for missing paths', async () => {
    diskKinds['C:/no/such/folder'] = 'missing'

    const badUrl = await fake.invoke('items:validate', {
      itemType: 'website',
      configuration: { url: 'javascript:alert(1)' }
    })
    expect(badUrl.ok).toBe(true)
    if (badUrl.ok) {
      const data = badUrl.data as { valid: boolean; problems: unknown[] }
      expect(data.valid).toBe(false)
      expect(data.problems.length).toBeGreaterThan(0)
    }

    const badPath = await fake.invoke('items:validate', {
      itemType: 'folder',
      configuration: { path: 'relative/folder' }
    })
    expect(badPath.ok).toBe(true)
    if (badPath.ok) expect((badPath.data as { valid: boolean }).valid).toBe(false)

    const missingFolder = await fake.invoke('items:validate', {
      itemType: 'folder',
      configuration: { path: 'C:/no/such/folder' }
    })
    expect(missingFolder.ok).toBe(true)
    if (missingFolder.ok) {
      const data = missingFolder.data as {
        valid: boolean
        problems: Array<{ path: string; message: string; severity?: string }>
      }
      // A shape-valid folder that is not on disk may be saved: warning only.
      expect(data.valid).toBe(true)
      expect(data.problems).toEqual([
        {
          path: 'configuration.path',
          message: 'Folder not found: C:/no/such/folder',
          severity: 'warning'
        }
      ])
    }

    const presentFolder = await fake.invoke('items:validate', {
      itemType: 'folder',
      configuration: { path: 'C:/Windows' }
    })
    expect(presentFolder).toEqual({ ok: true, data: { valid: true, problems: [] } })
  })

  it('asks before an unapproved command runs, stores "Always allow", and asks again after a script edit', async () => {
    const created = await fake.invoke('workspaces:create', { name: 'Dev test' })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const workspaceId = (created.data as { id: string }).id

    const configuration = {
      shell: 'cmd',
      script: 'npm --version',
      workingDirectory: 'C:/Windows',
      autoRun: false,
      keepRunning: false,
      timeoutMs: null
    }
    const made = await fake.invoke('items:create', {
      workspaceId,
      itemType: 'command',
      name: 'Node version',
      configuration
    })
    expect(made.ok).toBe(true)
    if (!made.ok) return
    const item = made.data as { id: string; configuration: Record<string, unknown> }
    expect(item.configuration).toEqual(configuration)

    const autoRunOf = async (): Promise<unknown> => {
      const detail = await fake.invoke('workspaces:get', { id: workspaceId })
      if (!detail.ok) return undefined
      const items = (detail.data as { items: Array<{ configuration: Record<string, unknown> }> })
        .items
      return items[0]?.configuration.autoRun
    }

    // Without an answer the test launch is the question, not the run.
    const asked = await fake.invoke('items:testLaunch', { id: item.id })
    expect(asked.ok).toBe(true)
    if (asked.ok) expect(asked.data).toMatchObject({ itemType: 'command', state: 'awaiting' })
    expect(commandSpawn).not.toHaveBeenCalled()

    // "Run once": approved for this run only; the item stays unapproved.
    const once = fake.invoke('items:testLaunch', { id: item.id, approved: true })
    setTimeout(() => commandChild.emit('exit', 0, null), 0)
    const ran = await once
    expect(ran.ok).toBe(true)
    if (ran.ok) expect(ran.data).toMatchObject({ state: 'opened', pid: 6001 })
    expect(commandSpawn).toHaveBeenCalledTimes(1)
    expect(commandSpawn).toHaveBeenCalledWith('cmd.exe', ['/d', '/s', '/c', 'npm --version'], {
      cwd: 'C:/Windows',
      windowsHide: true,
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    expect(await autoRunOf()).toBe(false)

    // "Always allow": autoRun is stored, so the next test launch is silent.
    const allowed = await fake.invoke('items:update', {
      id: item.id,
      patch: { configuration: { ...configuration, autoRun: true } }
    })
    expect(allowed.ok).toBe(true)
    if (allowed.ok) expect((allowed.data as { configuration: Record<string, unknown> }).configuration.autoRun).toBe(true)

    const silent = fake.invoke('items:testLaunch', { id: item.id })
    setTimeout(() => commandChild.emit('exit', 0, null), 0)
    const silentResult = await silent
    expect(silentResult.ok).toBe(true)
    if (silentResult.ok) expect(silentResult.data).toMatchObject({ state: 'opened' })
    expect(commandSpawn).toHaveBeenCalledTimes(2)

    // Renaming keeps the approval; editing the script clears it even when the
    // form sends autoRun: true (ADR 0008).
    const renamed = await fake.invoke('items:update', { id: item.id, patch: { name: 'npm version' } })
    expect(renamed.ok).toBe(true)
    expect(await autoRunOf()).toBe(true)

    const edited = await fake.invoke('items:update', {
      id: item.id,
      patch: {
        configuration: { ...configuration, script: 'node --version', autoRun: true }
      }
    })
    expect(edited.ok).toBe(true)
    if (edited.ok) {
      const saved = edited.data as { configuration: { script: string; autoRun: boolean } }
      expect(saved.configuration.script).toBe('node --version')
      expect(saved.configuration.autoRun).toBe(false)
    }
    expect(await autoRunOf()).toBe(false)

    const askedAgain = await fake.invoke('items:testLaunch', { id: item.id })
    expect(askedAgain.ok).toBe(true)
    if (askedAgain.ok) expect(askedAgain.data).toMatchObject({ state: 'awaiting' })
    expect(commandSpawn).toHaveBeenCalledTimes(2)
  })

  it('announces an unapproved command in a Launch, runs it on launch:respond, and lists and stops the owned process', async () => {
    const created = await fake.invoke('workspaces:create', { name: 'Dev test' })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const workspaceId = (created.data as { id: string }).id

    await fake.invoke('items:create', {
      workspaceId,
      itemType: 'command',
      name: 'Ping',
      configuration: {
        shell: 'cmd',
        script: 'ping -n 60 127.0.0.1',
        workingDirectory: '',
        autoRun: false,
        keepRunning: true,
        timeoutMs: null
      }
    })

    const started = await fake.invoke('launch:start', { workspaceId })
    expect(started.ok).toBe(true)
    if (!started.ok) return
    const { launchId } = started.data as { launchId: string }

    const awaiting = await waitForProgress(events.progress, (event) => event.state === 'awaiting')
    expect(awaiting).toMatchObject({
      launchId,
      stepIndex: 0,
      approval: {
        name: 'Ping',
        shell: 'cmd',
        script: 'ping -n 60 127.0.0.1',
        workingDirectory: ''
      }
    })
    expect(commandSpawn).not.toHaveBeenCalled()

    const answered = await fake.invoke('launch:respond', {
      launchId,
      stepIndex: 0,
      allow: true,
      always: true
    })
    expect(answered).toEqual({ ok: true, data: null })

    const result = await events.waitForResult()
    expect(result.steps[0]).toMatchObject({ itemType: 'command', state: 'stillRunning', pid: 6001 })
    expect(result.counts).toEqual({ opened: 0, failed: 0, skipped: 0, stillRunning: 1 })
    expect(commandSpawn).toHaveBeenCalledWith(
      'cmd.exe',
      ['/d', '/s', '/c', 'ping -n 60 127.0.0.1'],
      { cwd: undefined, windowsHide: true, detached: true, stdio: 'ignore' }
    )

    // "Always allow" stored the approval on the item.
    const detail = await fake.invoke('workspaces:get', { id: workspaceId })
    expect(detail.ok).toBe(true)
    if (detail.ok) {
      const items = (detail.data as { items: Array<{ configuration: { autoRun: boolean } }> }).items
      expect(items[0]?.configuration.autoRun).toBe(true)
    }

    // A second answer for the same step has nothing waiting.
    const again = await fake.invoke('launch:respond', { launchId, stepIndex: 0, allow: true })
    expect(again.ok).toBe(false)
    if (!again.ok) expect(again.error.code).toBe('NOT_FOUND')

    // The owned process is listed, and Stop kills exactly that tree.
    const running = await fake.invoke('commands:running', {})
    expect(running.ok).toBe(true)
    if (running.ok) {
      expect(running.data).toMatchObject([
        { pid: 6001, name: 'Ping', cwd: '', keepRunning: true }
      ])
    }

    const stopped = await fake.invoke('commands:stop', { pid: 6001 })
    expect(stopped).toEqual({ ok: true, data: null })
    expect(commandKill).toHaveBeenCalledWith(6001)
    const afterStop = await fake.invoke('commands:running', {})
    if (afterStop.ok) expect(afterStop.data).toEqual([])

    // A pid Aureon did not start is refused and never killed.
    const foreign = await fake.invoke('commands:stop', { pid: 4242 })
    expect(foreign.ok).toBe(false)
    if (!foreign.ok) expect(foreign.error.code).toBe('NOT_FOUND')
    expect(commandKill).toHaveBeenCalledTimes(1)
  })

  it('skips a denied command in a Launch and reports it as skipped, not completed', async () => {
    const created = await fake.invoke('workspaces:create', { name: 'Dev test' })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const workspaceId = (created.data as { id: string }).id

    await fake.invoke('items:create', {
      workspaceId,
      itemType: 'command',
      name: 'Deny me',
      configuration: {
        shell: 'powershell',
        script: 'Write-Output hi',
        workingDirectory: '',
        autoRun: false,
        keepRunning: false,
        timeoutMs: null
      }
    })

    const started = await fake.invoke('launch:start', { workspaceId })
    expect(started.ok).toBe(true)
    if (!started.ok) return
    const { launchId } = started.data as { launchId: string }

    await waitForProgress(events.progress, (event) => event.state === 'awaiting')
    await fake.invoke('launch:respond', { launchId, stepIndex: 0, allow: false })

    const result = await events.waitForResult()
    expect(commandSpawn).not.toHaveBeenCalled()
    expect(result.steps[0]?.state).toBe('skipped')
    expect(result.counts).toEqual({ opened: 0, failed: 0, skipped: 1, stillRunning: 0 })
    expect(result.status).toBe('failed')
    expect(events.progress.map((event) => event.state)).toEqual(['awaiting', 'skipped'])
  })
})
