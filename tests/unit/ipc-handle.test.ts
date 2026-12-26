import { mkdtempSync, rmSync } from 'node:fs'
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
      itemPathDeps: {
        statKind,
        resolveExecutable: async (exePath) => ({ ok: true, exePath, viaWhere: false })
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

  it('answers channels whose part has not landed with NOT_IMPLEMENTED', async () => {
    for (const [channel, input] of [
      ['launch:restore', { sessionId: 's-1' }],
      ['launch:cancel', { launchId: 'l-1' }],
      ['sessions:restorePreview', { id: 's-1' }],
      ['app:info', {}],
      ['commands:running', {}]
    ] as const) {
      const result = await fake.invoke(channel, input)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('NOT_IMPLEMENTED')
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
})
