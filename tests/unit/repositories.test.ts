import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { initDatabase, type AppDatabase } from '../../src/main/db'
import {
  createItem,
  getItem,
  listItemsByWorkspace,
  removeItem,
  reorderItems,
  setItemEnabled,
  updateItem
} from '../../src/main/db/repositories/items'
import { getNote, upsertNote } from '../../src/main/db/repositories/notes'
import {
  getAllPreferences,
  getPreference,
  setPreference
} from '../../src/main/db/repositories/preferences'
import {
  createSession,
  getSession,
  listSessions,
  removeSession,
  renameSession,
  setSessionPinned
} from '../../src/main/db/repositories/sessions'
import {
  createWorkspace,
  duplicateWorkspace,
  getWorkspace,
  listWorkspaces,
  removeWorkspace,
  reorderWorkspaces,
  setArchived,
  setFavourite,
  touchLastOpened,
  updateWorkspace
} from '../../src/main/db/repositories/workspaces'

let dataDir: string
let appDatabase: AppDatabase
let db: DatabaseSync

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'aureon-repo-'))
  appDatabase = initDatabase(dataDir)
  db = appDatabase.db
})

afterEach(() => {
  appDatabase.close()
  rmSync(dataDir, { recursive: true, force: true })
})

describe('workspaces repository', () => {
  it('creates, reads and updates a Workspace with defaults', () => {
    const created = createWorkspace(db, { name: 'Development', description: 'Build things' })

    expect(created.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(created).toMatchObject({
      name: 'Development',
      description: 'Build things',
      icon: 'folder',
      accent: 'slate',
      favourite: false,
      archivedAt: null,
      lastOpenedAt: null
    })
    expect(created.createdAt).toBe(created.updatedAt)
    expect(getWorkspace(db, created.id)).toEqual(created)

    const updated = updateWorkspace(db, created.id, { name: 'Dev', accent: 'emerald' })
    expect(updated).toMatchObject({ name: 'Dev', accent: 'emerald', description: 'Build things' })
    expect(updated?.updatedAt).not.toBe(created.updatedAt)
    expect(updated?.createdAt).toBe(created.createdAt)
  })

  it('returns null for an unknown Workspace', () => {
    expect(getWorkspace(db, 'missing')).toBeNull()
    expect(updateWorkspace(db, 'missing', { name: 'x' })).toBeNull()
    expect(setFavourite(db, 'missing', true)).toBeNull()
  })

  it('hides archived Workspaces unless they are asked for', () => {
    const first = createWorkspace(db, { name: 'Development' })
    createWorkspace(db, { name: 'University' })

    const archived = setArchived(db, first.id, true)
    expect(archived?.archivedAt).not.toBeNull()
    expect(listWorkspaces(db).map((w) => w.name)).toEqual(['University'])
    expect(listWorkspaces(db, { includeArchived: true })).toHaveLength(2)

    setArchived(db, first.id, false)
    expect(listWorkspaces(db)).toHaveLength(2)
  })

  it('duplicates a Workspace with its items as new rows', () => {
    const source = createWorkspace(db, { name: 'Cybersecurity' })
    const item = createItem(db, {
      workspaceId: source.id,
      itemType: 'website',
      name: 'TryHackMe',
      configuration: { url: 'https://tryhackme.com', browser: 'default' }
    })
    createItem(db, {
      workspaceId: source.id,
      itemType: 'folder',
      name: 'Notes',
      configuration: { path: 'C:/Users/USER/Notes' }
    })

    const copy = duplicateWorkspace(db, source.id)

    expect(copy).not.toBeNull()
    expect(copy?.id).not.toBe(source.id)
    expect(copy?.name).toBe('Cybersecurity (copy)')
    const copiedItems = listItemsByWorkspace(db, copy?.id ?? '')
    expect(copiedItems).toHaveLength(2)
    expect(copiedItems.map((i) => i.id)).not.toContain(item.id)
    expect(copiedItems.map((i) => i.name)).toEqual(['TryHackMe', 'Notes'])
    expect(copiedItems[0]?.configuration).toEqual({
      url: 'https://tryhackme.com',
      browser: 'default'
    })
    expect(listWorkspaces(db)).toHaveLength(2)
  })

  it('reorders Workspaces and ignores unknown ids', () => {
    const a = createWorkspace(db, { name: 'A' })
    const b = createWorkspace(db, { name: 'B' })
    const c = createWorkspace(db, { name: 'C' })

    reorderWorkspaces(db, [c.id, 'not-a-workspace', a.id, b.id])

    expect(listWorkspaces(db).map((w) => w.name)).toEqual(['C', 'A', 'B'])
    expect(listWorkspaces(db).map((w) => w.sortOrder)).toEqual([0, 1, 2])
  })

  it('marks a favourite and records the last opened time', () => {
    const workspace = createWorkspace(db, { name: 'Development' })

    const favourited = setFavourite(db, workspace.id, true)
    expect(favourited?.favourite).toBe(true)
    expect(setFavourite(db, workspace.id, false)?.favourite).toBe(false)

    const touched = touchLastOpened(db, workspace.id)
    expect(touched?.lastOpenedAt).not.toBeNull()
  })

  it('removes a Workspace and its items', () => {
    const workspace = createWorkspace(db, { name: 'Development' })
    createItem(db, {
      workspaceId: workspace.id,
      itemType: 'folder',
      name: 'Docs',
      configuration: { path: 'C:/Users/USER/Documents' }
    })

    expect(removeWorkspace(db, workspace.id)).toBe(true)
    expect(removeWorkspace(db, workspace.id)).toBe(false)
    expect(getWorkspace(db, workspace.id)).toBeNull()
  })
})

describe('items repository', () => {
  it('creates, updates and removes an item', () => {
    const workspace = createWorkspace(db, { name: 'Development' })

    const item = createItem(db, {
      workspaceId: workspace.id,
      itemType: 'application',
      name: 'VS Code',
      configuration: { exePath: 'C:/Program Files/Code.exe', args: [], delayMs: 0 }
    })
    expect(item.enabled).toBe(true)
    expect(item.sortOrder).toBe(0)
    expect(getItem(db, item.id)).toEqual(item)

    const updated = updateItem(db, item.id, {
      name: 'Code',
      configuration: { exePath: 'C:/Program Files/Code.exe', args: ['C:/proj'] },
      enabled: false
    })
    expect(updated).toMatchObject({ name: 'Code', enabled: false })
    expect(updated?.configuration).toEqual({ exePath: 'C:/Program Files/Code.exe', args: ['C:/proj'] })
    expect(setItemEnabled(db, item.id, true)?.enabled).toBe(true)

    expect(removeItem(db, item.id)).toBe(true)
    expect(getItem(db, item.id)).toBeNull()
  })

  it('rejects an item type outside the four kinds', () => {
    const workspace = createWorkspace(db, { name: 'Development' })
    const statement = db.prepare(
      `INSERT INTO workspace_items
        (id, workspace_id, item_type, name, configuration_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )

    expect(() =>
      statement.run('bad', workspace.id, 'shortcut', 'Nope', '{}', 'now', 'now')
    ).toThrow()
  })

  it('reorders only the items of the given Workspace', () => {
    const first = createWorkspace(db, { name: 'First' })
    const second = createWorkspace(db, { name: 'Second' })
    const a = createItem(db, {
      workspaceId: first.id,
      itemType: 'folder',
      name: 'A',
      configuration: {}
    })
    const b = createItem(db, {
      workspaceId: first.id,
      itemType: 'folder',
      name: 'B',
      configuration: {}
    })
    const other = createItem(db, {
      workspaceId: second.id,
      itemType: 'folder',
      name: 'Other',
      configuration: {}
    })

    reorderItems(db, first.id, [b.id, other.id, a.id])

    expect(listItemsByWorkspace(db, first.id).map((i) => i.name)).toEqual(['B', 'A'])
    expect(getItem(db, other.id)?.sortOrder).toBe(0)
  })
})

describe('notes repository', () => {
  it('returns null before the first save and upserts afterwards', () => {
    const workspace = createWorkspace(db, { name: 'Development' })
    expect(getNote(db, workspace.id)).toBeNull()

    const first = upsertNote(db, workspace.id, {
      currentObjective: 'Finish the launch engine',
      nextAction: 'Write the plan builder',
      content: '**Where I left off**'
    })
    expect(first.workspaceId).toBe(workspace.id)
    expect(getNote(db, workspace.id)).toEqual(first)

    const second = upsertNote(db, workspace.id, { nextAction: 'Run the tests' })
    expect(second.currentObjective).toBe('Finish the launch engine')
    expect(second.content).toBe('**Where I left off**')
    expect(second.nextAction).toBe('Run the tests')
    expect(db.prepare('SELECT COUNT(*) AS n FROM workspace_notes').get()?.n).toBe(1)
  })
})

describe('sessions repository', () => {
  it('freezes the items and the Note when a Session is saved', () => {
    const workspace = createWorkspace(db, { name: 'Development' })
    const item = createItem(db, {
      workspaceId: workspace.id,
      itemType: 'application',
      name: 'Notepad',
      configuration: { exePath: 'C:/Windows/System32/notepad.exe' }
    })
    upsertNote(db, workspace.id, { nextAction: 'Write the README' })

    const session = createSession(db, { workspaceId: workspace.id, name: 'Morning' })
    expect(session.snapshot).toEqual({
      v: 1,
      items: [
        {
          itemId: item.id,
          itemType: 'application',
          name: 'Notepad',
          sortOrder: 0,
          enabled: true,
          configuration: { exePath: 'C:/Windows/System32/notepad.exe' }
        }
      ]
    })
    expect(session.note).toEqual({
      currentObjective: '',
      nextAction: 'Write the README',
      content: ''
    })

    // Change the Workspace after the save: the Session must not move.
    removeItem(db, item.id)
    createItem(db, {
      workspaceId: workspace.id,
      itemType: 'folder',
      name: 'Docs',
      configuration: { path: 'C:/Users/USER/Documents' }
    })
    upsertNote(db, workspace.id, { nextAction: 'Something else' })

    const stored = getSession(db, session.id)
    expect(stored?.snapshot.items).toHaveLength(1)
    expect(stored?.snapshot.items[0]?.name).toBe('Notepad')
    expect(stored?.note.nextAction).toBe('Write the README')
  })

  it('lists Sessions pinned first and filters by workspace and query', () => {
    const development = createWorkspace(db, { name: 'Development' })
    const study = createWorkspace(db, { name: 'University' })
    const first = createSession(db, {
      workspaceId: development.id,
      name: 'Portfolio copy',
      description: 'Home page edits'
    })
    const second = createSession(db, { workspaceId: development.id, name: 'API work' })
    createSession(db, { workspaceId: study.id, name: 'Assignment 3' })

    expect(listSessions(db)).toHaveLength(3)
    expect(new Set(listSessions(db).map((s) => s.name))).toEqual(
      new Set(['Portfolio copy', 'API work', 'Assignment 3'])
    )
    expect(listSessions(db, { workspaceId: development.id })).toHaveLength(2)

    setSessionPinned(db, second.id, true)
    const all = listSessions(db)
    expect(all).toHaveLength(3)
    expect(all[0]?.id).toBe(second.id)
    expect(all.map((s) => s.itemCount)).toEqual([0, 0, 0])
    expect(first.id).not.toBe(second.id)

    expect(listSessions(db, { workspaceId: study.id }).map((s) => s.name)).toEqual([
      'Assignment 3'
    ])
    expect(listSessions(db, { query: 'portfolio' }).map((s) => s.name)).toEqual([
      'Portfolio copy'
    ])
    expect(listSessions(db, { query: 'EDITS' }).map((s) => s.name)).toEqual(['Portfolio copy'])
    expect(listSessions(db, { query: '100%' })).toEqual([])
  })

  it('renames, pins and removes a Session', () => {
    const workspace = createWorkspace(db, { name: 'Development' })
    createItem(db, {
      workspaceId: workspace.id,
      itemType: 'folder',
      name: 'Docs',
      configuration: { path: 'C:/Users/USER/Documents' }
    })
    const session = createSession(db, { workspaceId: workspace.id, name: 'Morning' })

    expect(listSessions(db)[0]?.itemCount).toBe(1)
    expect(renameSession(db, session.id, 'Late morning')?.name).toBe('Late morning')
    expect(setSessionPinned(db, session.id, true)?.pinned).toBe(true)
    expect(renameSession(db, 'missing', 'x')).toBeNull()
    expect(removeSession(db, session.id)).toBe(true)
    expect(removeSession(db, session.id)).toBe(false)
    expect(getSession(db, session.id)).toBeNull()
  })

  it('stores three empty Note fields when the Workspace has no Note', () => {
    const workspace = createWorkspace(db, { name: 'Development' })
    const session = createSession(db, { workspaceId: workspace.id, name: 'Empty note' })

    expect(session.note).toEqual({ currentObjective: '', nextAction: '', content: '' })
    expect(session.snapshot).toEqual({ v: 1, items: [] })
    expect(session.pinned).toBe(false)
  })
})

describe('preferences repository', () => {
  it('returns fallbacks, stores JSON values and reads them all back', () => {
    expect(getPreference(db, 'theme', 'system')).toBe('system')
    expect(getAllPreferences(db)).toEqual({})

    setPreference(db, 'theme', 'dark')
    setPreference(db, 'sidebarCollapsed', true)
    setPreference(db, 'globalShortcut', 'Control+Alt+K')

    expect(getPreference(db, 'theme', 'system')).toBe('dark')
    expect(getPreference(db, 'sidebarCollapsed', false)).toBe(true)
    expect(getAllPreferences(db)).toEqual({
      theme: 'dark',
      sidebarCollapsed: true,
      globalShortcut: 'Control+Alt+K'
    })

    setPreference(db, 'theme', 'light')
    expect(getPreference(db, 'theme', 'system')).toBe('light')
    expect(db.prepare('SELECT COUNT(*) AS n FROM preferences').get()?.n).toBe(3)
  })
})
