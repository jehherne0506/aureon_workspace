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

import type { IpcChannel, IpcEnvelope, IpcRequests, IpcResponses } from '@shared/ipc-contract'
import { closeDatabase, openDatabase } from '../../src/main/db/database'
import { runMigrations } from '../../src/main/db/migrations'
import { registerAllHandlers } from '../../src/main/ipc'
import type { HandlerRegistrar } from '../../src/main/ipc/handle'
import {
  countSnapshotBreakdown,
  describeSnapshotItem,
  groupSessionsByWorkspace,
  suggestSessionName,
  suggestSessionNames
} from '../../src/renderer/src/services/sessionView'
import type { SessionSummary, SnapshotItem, Workspace } from '@shared/types'

type FakeListener = (event: unknown, raw: unknown) => Promise<IpcEnvelope<unknown>>

function createIpcHarness(db: DatabaseSync, dataDir: string): {
  invoke<K extends IpcChannel>(channel: K, input: IpcRequests[K]): Promise<IpcResponses[K]>
} {
  const listeners = new Map<string, FakeListener>()
  const registrar: HandlerRegistrar = {
    handle(channel, listener) {
      listeners.set(channel, listener as FakeListener)
    }
  }
  registerAllHandlers(registrar, { db, dataDir })
  return {
    async invoke<K extends IpcChannel>(channel: K, input: IpcRequests[K]): Promise<IpcResponses[K]> {
      const listener = listeners.get(channel)
      if (listener === undefined) throw new Error(`Missing handler for ${channel}`)
      const envelope = (await listener({}, input)) as IpcEnvelope<IpcResponses[K]>
      if (!envelope.ok) {
        throw new Error(`${envelope.error.code}: ${envelope.error.message}`)
      }
      return envelope.data
    }
  }
}

describe('session snapshot isolation across IPC', () => {
  let dataDir: string
  let db: DatabaseSync

  beforeEach(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'aureon-sessions-test-'))
    db = openDatabase(join(dataDir, 'context.db'))
    runMigrations(db)
  })

  afterEach(() => {
    closeDatabase(db)
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('freezes workspace items, approval flags, and note so later workspace edits never change a saved session', async () => {
    const ipc = createIpcHarness(db, dataDir)
    const workspace = await ipc.invoke('workspaces:create', {
      name: 'Development',
      description: 'Portfolio build'
    })

    const notepad = await ipc.invoke('items:create', {
      workspaceId: workspace.id,
      itemType: 'application',
      name: 'Notepad',
      configuration: {
        exePath: 'C:/Windows/System32/notepad.exe',
        args: ['C:/notes/todo.txt'],
        workingDir: 'C:/notes',
        delayMs: 250
      }
    })

    const devServer = await ipc.invoke('items:create', {
      workspaceId: workspace.id,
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

    const askCmd = await ipc.invoke('items:create', {
      workspaceId: workspace.id,
      itemType: 'command',
      name: 'Run migration',
      configuration: {
        shell: 'powershell',
        script: './migrate.ps1',
        workingDirectory: 'C:/proj',
        autoRun: false,
        keepRunning: false,
        timeoutMs: 5000
      }
    })

    await ipc.invoke('notes:save', {
      workspaceId: workspace.id,
      current_objective: 'Polish hero section',
      next_action: '- [x] Export icons\n- [ ] Check spacing',
      content: 'Left off on `HeroCard.vue`.'
    })

    const saved = await ipc.invoke('sessions:create', {
      workspaceId: workspace.id,
      name: 'Development — 27 Dec',
      description: 'Before refactoring layout'
    })

    // Now mutate everything in the live workspace:
    // 1. Delete Notepad completely
    await ipc.invoke('items:delete', { id: notepad.id })
    // 2. Edit the approved command's script (which clears autoRun on the workspace item)
    await ipc.invoke('items:update', {
      id: devServer.id,
      patch: {
        name: 'Preview server',
        configuration: {
          shell: 'cmd',
          script: 'npm run preview',
          workingDirectory: 'C:/proj',
          autoRun: true,
          keepRunning: true,
          timeoutMs: null
        }
      }
    })
    // 3. Disable the unapproved command
    await ipc.invoke('items:update', {
      id: askCmd.id,
      patch: { enabled: false }
    })
    // 4. Add a brand new item to the workspace
    await ipc.invoke('items:create', {
      workspaceId: workspace.id,
      itemType: 'website',
      name: 'GitHub',
      configuration: { url: 'https://github.com', browser: 'default' }
    })
    // 5. Overwrite the workspace Note
    await ipc.invoke('notes:save', {
      workspaceId: workspace.id,
      current_objective: 'Completely different goal',
      next_action: '',
      content: 'New body text'
    })

    // Verify the live workspace changed as expected...
    const liveWorkspace = await ipc.invoke('workspaces:get', { id: workspace.id })
    expect(liveWorkspace.items.map((item) => item.name)).toEqual([
      'Preview server',
      'Run migration',
      'GitHub'
    ])
    expect(liveWorkspace.items[0]?.configuration.autoRun).toBe(false)

    // ...while the saved Session remained frozen at the moment of save!
    const detail = await ipc.invoke('sessions:get', { id: saved.id })
    expect(detail.name).toBe('Development — 27 Dec')
    expect(detail.description).toBe('Before refactoring layout')
    expect(detail.items).toHaveLength(3)
    expect(detail.items.map((item) => item.name)).toEqual([
      'Notepad',
      'Dev server',
      'Run migration'
    ])
    expect(detail.items[0]).toMatchObject({
      itemId: notepad.id,
      itemType: 'application',
      enabled: true,
      configuration: {
        exePath: 'C:/Windows/System32/notepad.exe',
        args: ['C:/notes/todo.txt'],
        workingDir: 'C:/notes',
        delayMs: 250
      }
    })
    expect(detail.items[1]).toMatchObject({
      itemId: devServer.id,
      itemType: 'command',
      enabled: true,
      configuration: {
        shell: 'cmd',
        script: 'npm run dev',
        autoRun: true
      }
    })
    expect(detail.items[2]).toMatchObject({
      itemId: askCmd.id,
      itemType: 'command',
      enabled: true,
      configuration: {
        shell: 'powershell',
        script: './migrate.ps1',
        autoRun: false
      }
    })
    expect(detail.note).toEqual({
      currentObjective: 'Polish hero section',
      nextAction: '- [x] Export icons\n- [ ] Check spacing',
      content: 'Left off on `HeroCard.vue`.'
    })

    const summaries = await ipc.invoke('sessions:list', { workspaceId: workspace.id })
    expect(summaries).toHaveLength(1)
    expect(summaries[0]?.itemCount).toBe(3)
  })
})

describe('session naming suggestions', () => {
  it('formats the default suggested name as "<Workspace> — <d MMM>" and offers objective/time picks', () => {
    const fixedDate = new Date(2026, 11, 27, 14, 5) // 27 Dec 2026, 14:05 local
    expect(suggestSessionName('Development', fixedDate)).toBe('Development — 27 Dec')

    const suggestions = suggestSessionNames('Development', 'Portfolio hero redesign', fixedDate)
    expect(suggestions[0]).toBe('Development — 27 Dec')
    expect(suggestions).toContain('Development — Portfolio hero redesign')
    expect(suggestions).toContain('Development — 27 Dec, 14:05')
  })
})

describe('snapshot item capabilities and grouping', () => {
  it('describes capability lines accurately for applications, folders, websites, approved/unapproved commands, and disabled items', () => {
    const appItem: SnapshotItem = {
      itemId: '1',
      itemType: 'application',
      name: 'Notepad',
      sortOrder: 0,
      enabled: true,
      configuration: { exePath: 'C:/Windows/System32/notepad.exe', args: ['C:/a.txt'], delayMs: 500 }
    }
    const folderItem: SnapshotItem = {
      itemId: '2',
      itemType: 'folder',
      name: 'Portfolio',
      sortOrder: 1,
      enabled: true,
      configuration: { path: 'C:/proj/portfolio', description: 'Main repo' }
    }
    const websiteItem: SnapshotItem = {
      itemId: '3',
      itemType: 'website',
      name: 'GitHub',
      sortOrder: 2,
      enabled: true,
      configuration: { url: 'https://github.com', browser: 'edge' }
    }
    const approvedCmd: SnapshotItem = {
      itemId: '4',
      itemType: 'command',
      name: 'Dev server',
      sortOrder: 3,
      enabled: true,
      configuration: {
        shell: 'cmd',
        script: 'npm run dev',
        workingDirectory: 'C:/proj/portfolio',
        autoRun: true,
        keepRunning: true,
        timeoutMs: null
      }
    }
    const unapprovedCmd: SnapshotItem = {
      itemId: '5',
      itemType: 'command',
      name: 'Deploy preview',
      sortOrder: 4,
      enabled: true,
      configuration: {
        shell: 'powershell',
        script: './deploy.ps1',
        workingDirectory: 'C:/proj/portfolio',
        autoRun: false,
        keepRunning: false,
        timeoutMs: 10000
      }
    }
    const disabledItem: SnapshotItem = {
      itemId: '6',
      itemType: 'website',
      name: 'Staging',
      sortOrder: 5,
      enabled: false,
      configuration: { url: 'https://staging.example.com', browser: 'default' }
    }

    expect(describeSnapshotItem(appItem)).toMatchObject({
      typeLabel: 'Application',
      capability: 'Reopens',
      capabilityTone: 'ready',
      summary: 'C:/Windows/System32/notepad.exe C:/a.txt · 500 ms delay'
    })
    expect(describeSnapshotItem(folderItem)).toMatchObject({
      typeLabel: 'Folder',
      capability: 'Reopens',
      capabilityTone: 'ready',
      summary: 'C:/proj/portfolio — Main repo'
    })
    expect(describeSnapshotItem(websiteItem)).toMatchObject({
      typeLabel: 'Website',
      capability: 'Reopens',
      capabilityTone: 'ready',
      summary: 'https://github.com · edge'
    })
    expect(describeSnapshotItem(approvedCmd)).toMatchObject({
      typeLabel: 'Command',
      capability: 'Command — approved, will run',
      capabilityTone: 'ready'
    })
    expect(describeSnapshotItem(unapprovedCmd)).toMatchObject({
      typeLabel: 'Command',
      capability: 'Command — will ask',
      capabilityTone: 'ask'
    })
    expect(describeSnapshotItem(disabledItem)).toMatchObject({
      typeLabel: 'Website',
      capability: 'Disabled when saved — will not open',
      capabilityTone: 'disabled'
    })

    expect(
      countSnapshotBreakdown([
        appItem,
        folderItem,
        websiteItem,
        approvedCmd,
        unapprovedCmd,
        disabledItem
      ])
    ).toEqual({
      total: 6,
      enabled: 5,
      disabled: 1,
      reopens: 3,
      approvedCommands: 1,
      unapprovedCommands: 1,
      applications: 1,
      folders: 1,
      websites: 2,
      commands: 2
    })
  })

  it('groups sessions by workspace with pinned sessions first inside each group', () => {
    const workspaces: Workspace[] = [
      {
        id: 'ws-dev',
        name: 'Development',
        description: '',
        icon: 'code',
        accent: 'sky',
        favourite: true,
        sortOrder: 0,
        archivedAt: null,
        lastOpenedAt: null,
        createdAt: '2026-12-26T00:00:00.000Z',
        updatedAt: '2026-12-26T00:00:00.000Z'
      },
      {
        id: 'ws-sec',
        name: 'Cybersecurity',
        description: '',
        icon: 'shield',
        accent: 'emerald',
        favourite: false,
        sortOrder: 1,
        archivedAt: null,
        lastOpenedAt: null,
        createdAt: '2026-12-26T00:00:00.000Z',
        updatedAt: '2026-12-26T00:00:00.000Z'
      }
    ]

    const sessions: SessionSummary[] = [
      {
        id: 's-1',
        workspaceId: 'ws-dev',
        name: 'Morning',
        description: '',
        pinned: false,
        createdAt: '2026-12-27T01:00:00.000Z',
        itemCount: 2
      },
      {
        id: 's-2',
        workspaceId: 'ws-dev',
        name: 'Release prep',
        description: 'Pinned milestone',
        pinned: true,
        createdAt: '2026-12-26T10:00:00.000Z',
        itemCount: 4
      },
      {
        id: 's-3',
        workspaceId: 'ws-sec',
        name: 'Lab boxes',
        description: '',
        pinned: false,
        createdAt: '2026-12-27T05:00:00.000Z',
        itemCount: 3
      }
    ]

    const groups = groupSessionsByWorkspace(sessions, workspaces)
    expect(groups).toHaveLength(2)
    // Development has a pinned session, so its group comes first, and inside it s-2 (pinned) precedes s-1.
    expect(groups[0]?.workspaceId).toBe('ws-dev')
    expect(groups[0]?.workspaceName).toBe('Development')
    expect(groups[0]?.sessions.map((s) => s.id)).toEqual(['s-2', 's-1'])
    expect(groups[1]?.workspaceId).toBe('ws-sec')
    expect(groups[1]?.sessions.map((s) => s.id)).toEqual(['s-3'])
  })
})
