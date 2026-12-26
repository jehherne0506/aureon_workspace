import { randomUUID } from 'node:crypto'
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
import { listItemsByWorkspace } from '../db/repositories/items'
import { getWorkspace, touchLastOpened } from '../db/repositories/workspaces'
import { runLaunch } from '../engine/engine'
import { LaunchRecords } from '../engine/records'
import { eventSink, type IpcDeps } from './deps'
import { IpcFailure, type Handle } from './handle'

/**
 * Launch channels. P3 starts a Launch over the Workspace's enabled
 * Application items; the Launch runs in the background and reports through
 * the launch:progress and launch:result events.
 *
 * Restore, cancel, retry, skip and command channels answer NOT_IMPLEMENTED
 * until P6-P11 land.
 */
export function registerLaunchHandlers(handle: Handle, deps: IpcDeps): void {
  const records = new LaunchRecords()
  const events = eventSink(deps)

  handle(IPC.launch.start, launchStartSchema, async (input) => {
    const workspace = getWorkspace(deps.db, input.workspaceId)
    if (workspace === null) {
      throw new IpcFailure('NOT_FOUND', 'Workspace not found.')
    }

    const items = listItemsByWorkspace(deps.db, workspace.id)
    touchLastOpened(deps.db, workspace.id)

    const launchId = randomUUID()
    const record = records.start(launchId, workspace.id)

    // The reply carries the id at once; the outcome arrives on launch:result.
    // P3 always runs sequentially; the mode argument arrives in P7.
    void runLaunch({
      launchId,
      items,
      record,
      onProgress: (event) => events.launchProgress(event)
    })
      .then((result) => events.launchResult(result))
      .catch((error: unknown) => {
        console.error('[aureon] launch failed unexpectedly:', error)
      })

    return { launchId }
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
