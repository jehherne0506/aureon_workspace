import type { DatabaseSync } from 'node:sqlite'

/** What every IPC area module needs: the open database and the data folder. */
export interface IpcDeps {
  db: DatabaseSync
  dataDir: string
}
