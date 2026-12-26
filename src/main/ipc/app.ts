import { IPC } from '@shared/ipc-contract'
import { appSetShortcutSchema, emptyInputSchema } from '@shared/schemas'
import type { IpcDeps } from './deps'
import { IpcFailure, type Handle } from './handle'

/** App-level channels: info, data folder, backup, shortcut, quit (P12-P13). */
export function registerAppHandlers(handle: Handle, _deps: IpcDeps): void {
  handle(IPC.app.info, emptyInputSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'app:info arrives in P13 with Settings.')
  })

  handle(IPC.app.openDataFolder, emptyInputSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'app:openDataFolder arrives in P13 with Settings.')
  })

  handle(IPC.app.backup, emptyInputSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'app:backup arrives in P13 with Settings.')
  })

  handle(IPC.app.setShortcut, appSetShortcutSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'app:setShortcut arrives in P12 with the tray and shortcut.')
  })

  handle(IPC.app.quit, emptyInputSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'app:quit arrives in P12 with the tray.')
  })
}
