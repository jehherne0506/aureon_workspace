import { IPC } from '@shared/ipc-contract'
import {
  commandsStopSchema,
  emptyInputSchema,
  launchCancelSchema,
  launchRespondSchema,
  launchRestoreSchema,
  launchRetrySchema,
  launchSkipSchema,
  launchStartSchema
} from '@shared/schemas'
import type { IpcDeps } from './deps'
import { IpcFailure, type Handle } from './handle'

/** The Launch engine lands in P3 (applications) and P7 (full engine). */
export function registerLaunchHandlers(handle: Handle, _deps: IpcDeps): void {
  handle(IPC.launch.start, launchStartSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'launch:start arrives in P3 with the launch engine.')
  })

  handle(IPC.launch.restore, launchRestoreSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'launch:restore arrives in P7 with the launch engine.')
  })

  handle(IPC.launch.cancel, launchCancelSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'launch:cancel arrives in P7 with the launch engine.')
  })

  handle(IPC.launch.retry, launchRetrySchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'launch:retry arrives in P7 with the launch engine.')
  })

  handle(IPC.launch.skip, launchSkipSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'launch:skip arrives in P7 with the launch engine.')
  })

  handle(IPC.launch.respond, launchRespondSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'launch:respond arrives in P6 with command approval.')
  })

  handle(IPC.commands.running, emptyInputSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'commands:running arrives in P6 with owned processes.')
  })

  handle(IPC.commands.stop, commandsStopSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'commands:stop arrives in P6 with owned processes.')
  })
}
