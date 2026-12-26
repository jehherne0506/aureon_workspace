import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { up as init } from './migrations/001_init'

/** One ordered step that changes the database schema. */
export interface Migration {
  readonly version: number
  readonly name: string
  up(db: DatabaseSync): void
}

/** Every migration Aureon knows, oldest first. Add new ones at the end. */
export const MIGRATIONS: readonly Migration[] = [
  { version: 1, name: 'init', up: init }
]

export interface RunMigrationsOptions {
  /** Folder that holds context.db and backups/. Defaults to the database file's folder. */
  dataDir?: string
  /** Tests pass their own list to simulate a pending migration. */
  migrations?: readonly Migration[]
  /** Injected clock for tests; defaults to the current UTC time. */
  now?: () => string
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** Local-time stamp for backup names: yyyyMMdd-HHmmss. */
export function backupStamp(date: Date): string {
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `${day}-${time}`
}

/** The file behind the open `main` connection, or null for an in-memory DB. */
function databaseFile(db: DatabaseSync): string | null {
  const rows = db.prepare('PRAGMA database_list').all()
  for (const row of rows) {
    if (row.name === 'main' && typeof row.file === 'string' && row.file !== '') {
      return row.file
    }
  }
  return null
}

/**
 * Copies the database to <dataDir>/backups/context-<stamp>.db before pending
 * migrations change it. The WAL is folded into the main file first so the
 * copy holds every committed row.
 */
function backupDatabase(db: DatabaseSync, dataDir?: string): string | null {
  const file = databaseFile(db)
  if (file === null) return null
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  const folder = join(dataDir ?? dirname(file), 'backups')
  mkdirSync(folder, { recursive: true })
  const stamp = backupStamp(new Date())
  let target = join(folder, `context-${stamp}.db`)
  let suffix = 1
  while (existsSync(target)) {
    target = join(folder, `context-${stamp}-${suffix}.db`)
    suffix += 1
  }
  copyFileSync(file, target)
  return target
}

/**
 * Brings the database up to the newest migration and returns the ones it
 * applied. Re-running it with nothing pending does no work. A database that
 * already holds data is backed up before it is changed.
 */
export function runMigrations(
  db: DatabaseSync,
  options: RunMigrationsOptions = {}
): Migration[] {
  const now = options.now ?? ((): string => new Date().toISOString())
  const migrations = options.migrations ?? MIGRATIONS

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `)

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all()
  const applied = new Set<number>(appliedRows.map((row) => Number(row.version)))
  const pending = migrations
    .filter((migration) => !applied.has(migration.version))
    .sort((a, b) => a.version - b.version)

  if (pending.length === 0) return []

  // A database with no applied migration is brand new; nothing to back up.
  if (applied.size > 0) backupDatabase(db, options.dataDir)

  const done: Migration[] = []
  for (const migration of pending) {
    db.exec('BEGIN IMMEDIATE')
    try {
      migration.up(db)
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        migration.version,
        now()
      )
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    done.push(migration)
  }
  return done
}

/** Versions already recorded in schema_migrations, ascending. */
export function appliedVersions(db: DatabaseSync): number[] {
  const rows = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all()
  return rows.map((row) => Number(row.version))
}
