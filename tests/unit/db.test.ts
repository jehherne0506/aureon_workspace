import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDatabase, openDatabase } from '../../src/main/db/database'
import {
  appliedVersions,
  MIGRATIONS,
  runMigrations,
  type Migration
} from '../../src/main/db/migrations'
import { createItem, listItemsByWorkspace } from '../../src/main/db/repositories/items'
import { createSession, listSessions } from '../../src/main/db/repositories/sessions'
import { createWorkspace, getWorkspace } from '../../src/main/db/repositories/workspaces'
import { upsertNote } from '../../src/main/db/repositories/notes'

let dataDir: string
let db: DatabaseSync
let dbPath: string

function freshDataDir(): string {
  return mkdtempSync(join(tmpdir(), 'aureon-db-'))
}

beforeEach(() => {
  dataDir = freshDataDir()
  dbPath = join(dataDir, 'context.db')
  db = openDatabase(dbPath)
})

afterEach(() => {
  try {
    closeDatabase(db)
  } catch {
    // Already closed by the test.
  }
  rmSync(dataDir, { recursive: true, force: true })
})

function tableNames(handle: DatabaseSync): string[] {
  const rows = handle
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    )
    .all()
  return rows.map((row) => String(row.name))
}

describe('database and migrations', () => {
  it('creates the six tables of v0.1 and records version 1', () => {
    const applied = runMigrations(db, { dataDir })

    expect(applied.map((m) => m.version)).toEqual([1])
    expect(tableNames(db)).toEqual([
      'preferences',
      'schema_migrations',
      'sessions',
      'workspace_items',
      'workspace_notes',
      'workspaces'
    ])
    expect(appliedVersions(db)).toEqual([1])
    expect(existsSync(join(dataDir, 'backups'))).toBe(false)
  })

  it('turns WAL and foreign keys on', () => {
    runMigrations(db, { dataDir })

    const journal = db.prepare('PRAGMA journal_mode').get()
    const keys = db.prepare('PRAGMA foreign_keys').get()
    expect(String(journal?.journal_mode)).toBe('wal')
    expect(Number(keys?.foreign_keys)).toBe(1)
  })

  it('does nothing when the database is already up to date', () => {
    runMigrations(db, { dataDir })

    const again = runMigrations(db, { dataDir })

    expect(again).toEqual([])
    expect(appliedVersions(db)).toEqual([1])
    expect(existsSync(join(dataDir, 'backups'))).toBe(false)
  })

  it('removes a Workspace together with its items, note and Sessions', () => {
    runMigrations(db, { dataDir })
    const workspace = createWorkspace(db, { name: 'Development' })
    createItem(db, {
      workspaceId: workspace.id,
      itemType: 'application',
      name: 'Notepad',
      configuration: { exePath: 'C:/Windows/System32/notepad.exe' }
    })
    upsertNote(db, workspace.id, { content: 'Where I left off' })
    createSession(db, { workspaceId: workspace.id, name: 'Morning' })

    const removed = db.prepare('DELETE FROM workspaces WHERE id = ?').run(workspace.id)

    expect(Number(removed.changes)).toBe(1)
    expect(getWorkspace(db, workspace.id)).toBeNull()
    expect(listItemsByWorkspace(db, workspace.id)).toEqual([])
    expect(listSessions(db)).toEqual([])
    expect(db.prepare('SELECT COUNT(*) AS n FROM workspace_notes').get()?.n).toBe(0)
  })

  it('inserts 12 items and 1 session in under 200 ms', () => {
    runMigrations(db, { dataDir })
    const workspace = createWorkspace(db, { name: 'Development' })
    const types = ['application', 'folder', 'website', 'command'] as const

    const started = performance.now()
    for (let index = 0; index < 12; index += 1) {
      const itemType = types[index % types.length] ?? 'application'
      createItem(db, {
        workspaceId: workspace.id,
        itemType,
        name: `Item ${index}`,
        configuration: { index }
      })
    }
    createSession(db, { workspaceId: workspace.id, name: 'Launch set' })
    const elapsed = performance.now() - started

    expect(elapsed).toBeLessThan(200)
    expect(listItemsByWorkspace(db, workspace.id)).toHaveLength(12)
    expect(listSessions(db)).toHaveLength(1)
  })

  it('backs up a populated database before a pending migration changes it', () => {
    runMigrations(db, { dataDir })
    const workspace = createWorkspace(db, { name: 'Keep me' })

    const next: Migration[] = [
      ...MIGRATIONS,
      {
        version: 2,
        name: 'add_tags',
        up: (handle) => {
          handle.exec('CREATE TABLE tags (id TEXT PRIMARY KEY)')
        }
      }
    ]
    const applied = runMigrations(db, { dataDir, migrations: next })

    expect(applied.map((m) => m.version)).toEqual([2])
    expect(appliedVersions(db)).toEqual([1, 2])
    expect(tableNames(db)).toContain('tags')

    const backupDir = join(dataDir, 'backups')
    const backups = readdirSync(backupDir)
    expect(backups).toHaveLength(1)
    expect(backups[0]).toMatch(/^context-\d{8}-\d{6}\.db$/)

    const copy = new DatabaseSync(join(backupDir, backups[0] ?? ''))
    try {
      expect(tableNames(copy)).not.toContain('tags')
      expect(tableNames(copy)).toContain('workspaces')
      const row = copy.prepare('SELECT name FROM workspaces WHERE id = ?').get(workspace.id)
      expect(row?.name).toBe('Keep me')
      expect(appliedVersions(copy)).toEqual([1])
    } finally {
      copy.close()
    }
  })

  it('rolls a failed migration back and records nothing', () => {
    runMigrations(db, { dataDir })
    const broken: Migration[] = [
      ...MIGRATIONS,
      {
        version: 2,
        name: 'broken',
        up: (handle) => {
          handle.exec('CREATE TABLE half_done (id TEXT PRIMARY KEY)')
          throw new Error('migration failed on purpose')
        }
      }
    ]

    expect(() => runMigrations(db, { dataDir, migrations: broken })).toThrow(
      'migration failed on purpose'
    )

    expect(appliedVersions(db)).toEqual([1])
    expect(tableNames(db)).not.toContain('half_done')
  })
})
