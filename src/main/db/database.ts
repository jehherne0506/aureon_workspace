import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * The open SQLite handle. `node:sqlite` ships inside Electron's Node 24, so
 * there is no native module to compile or rebuild.
 */
export type Db = DatabaseSync

/** How long a write waits for a lock another connection holds. */
const BUSY_TIMEOUT_MS = 5000

/**
 * Opens the database file and makes its folder when it is missing.
 *
 * WAL lets a read run while a write is in flight. Foreign keys are on so that
 * deleting a Workspace removes its items, note and Sessions.
 */
export function openDatabase(dbPath: string): DatabaseSync {
  mkdirSync(dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath, {
    timeout: BUSY_TIMEOUT_MS,
    enableForeignKeyConstraints: true
  })
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  return db
}

/** Closes the handle. Calling it twice is the caller's job to avoid. */
export function closeDatabase(db: DatabaseSync): void {
  db.close()
}
