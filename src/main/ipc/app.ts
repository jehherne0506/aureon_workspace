import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { app, shell } from 'electron'
import { DB_FILE_NAME } from '@shared/constants'
import { IPC } from '@shared/ipc-contract'
import {
  appOpenMainSchema,
  appSetShortcutSchema,
  emptyInputSchema
} from '@shared/schemas'
import { backupDatabase } from '../db/migrations'
import type { IpcDeps } from './deps'
import { IpcFailure, type Handle } from './handle'

function readSqliteVersion(db: DatabaseSync): string {
  const row = db.prepare('SELECT sqlite_version() AS version').get()
  return typeof row?.version === 'string' ? row.version : ''
}

/** App-level channels: shortcut, quit, launcher controls (P12) and info/data/backup (P13). */
export function registerAppHandlers(handle: Handle, deps: IpcDeps): void {
  handle(IPC.app.info, emptyInputSchema, () => ({
    version: deps.appVersion ?? app.getVersion(),
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node ?? '',
    sqlite: readSqliteVersion(deps.db),
    dataDir: deps.dataDir,
    dbPath: join(deps.dataDir, DB_FILE_NAME),
    shortcutOk: deps.shortcuts?.isOk() ?? true
  }))

  handle(IPC.app.openDataFolder, emptyInputSchema, async () => {
    const open = deps.openPath ?? ((target: string) => shell.openPath(target))
    const message = await open(deps.dataDir)
    if (message !== '') {
      throw new IpcFailure('OPEN_FAILED', `Could not open data folder: ${message}`)
    }
    return null
  })

  handle(IPC.app.backup, emptyInputSchema, () => {
    const path = backupDatabase(deps.db, deps.dataDir)
    if (path === null) {
      throw new IpcFailure('BACKUP_UNAVAILABLE', 'Could not back up the database.')
    }
    return { path }
  })

  handle(IPC.app.setShortcut, appSetShortcutSchema, (input) => {
    if (deps.shortcuts === undefined) {
      throw new IpcFailure('UNAVAILABLE', 'Shortcut service is not available.')
    }
    return deps.shortcuts.setShortcut(input.accelerator)
  })

  handle(IPC.app.quit, emptyInputSchema, async () => {
    await deps.quitApp?.()
    return null
  })

  handle(IPC.app.hideLauncher, emptyInputSchema, () => {
    deps.hideLauncher?.()
    return null
  })

  handle(IPC.app.openMain, appOpenMainSchema, (input) => {
    deps.openMain?.(input.route)
    return null
  })
}
