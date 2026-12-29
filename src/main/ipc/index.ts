import type { IpcMain } from 'electron'
import { registerAppHandlers } from './app'
import type { IpcDeps } from './deps'
import { createHandle, type Handle, type HandlerRegistrar } from './handle'
import { registerItemHandlers } from './items'
import { registerLaunchHandlers, type LaunchHandlersApi } from './launch'
import { registerNoteHandlers } from './notes'
import { registerPrefHandlers } from './prefs'
import { registerSessionHandlers } from './sessions'
import { registerWorkspaceHandlers } from './workspaces'

export { createHandle, IpcFailure } from './handle'
export type { Handle, HandlerRegistrar } from './handle'
export type { IpcDeps } from './deps'
export type { LaunchHandlersApi } from './launch'

/** Just what Electron's ipcMain needs to satisfy for registration. */
export type Registrar = Pick<IpcMain, 'handle'> | HandlerRegistrar

/**
 * Registers every request/response channel of the contract on `registrar`
 * (Electron's ipcMain in the app; a fake in tests).
 */
export function registerAllHandlers(registrar: Registrar, deps: IpcDeps): LaunchHandlersApi {
  const handle: Handle = createHandle(registrar as HandlerRegistrar)
  registerWorkspaceHandlers(handle, deps)
  registerItemHandlers(handle, deps)
  registerNoteHandlers(handle, deps)
  registerSessionHandlers(handle, deps)
  registerPrefHandlers(handle, deps)
  const launchApi = registerLaunchHandlers(handle, deps)
  registerAppHandlers(handle, deps)
  return launchApi
}
