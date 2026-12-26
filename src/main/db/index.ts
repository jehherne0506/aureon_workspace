import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { DB_FILE_NAME } from '@shared/constants'
import { closeDatabase, openDatabase } from './database'
import { runMigrations } from './migrations'

/** The database opened at startup, after its migrations have run. */
export interface AppDatabase {
  readonly db: DatabaseSync
  readonly dbPath: string
  readonly dataDir: string
  close(): void
}

/** Opens <dataDir>/context.db, brings the schema up to date and returns it. */
export function initDatabase(dataDir: string): AppDatabase {
  const dbPath = join(dataDir, DB_FILE_NAME)
  const db = openDatabase(dbPath)
  runMigrations(db, { dataDir })
  return {
    db,
    dbPath,
    dataDir,
    close: (): void => closeDatabase(db)
  }
}

export { openDatabase, closeDatabase } from './database'
export { MIGRATIONS, runMigrations, type Migration } from './migrations'
