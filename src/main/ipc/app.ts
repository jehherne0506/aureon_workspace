import { IPC } from '@shared/ipc-contract'
import {
  appOpenMainSchema,
  appSetShortcutSchema,
  emptyInputSchema
} from '@shared/schemas'
import type { IpcDeps } from './deps'
import { IpcFailure, type Handle } from './handle'

/** App-level channels: shortcut, quit, launcher controls (P12) and info/data/backup (P13). */
export function registerAppHandlers(handle: Handle, deps: IpcDeps): void {
  handle(IPC.app.info, emptyInputSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'app:info arrives in P13 with Settings.')
  })

  handle(IPC.app.openDataFolder, emptyInputSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'app:openDataFolder arrives in P13 with Settings.')
  })

  handle(IPC.app.backup, emptyInputSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'app:backup arrives in P13 with Settings.')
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
