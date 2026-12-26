import { randomUUID } from 'node:crypto'
import { IPC } from '@shared/ipc-contract'
import {
  commandConfigurationSchema,
  commandsStopSchema,
  emptyInputSchema,
  launchCancelSchema,
  launchRespondSchema,
  launchRestoreSchema,
  launchRetrySchema,
  launchSkipSchema,
  launchStartSchema
} from '@shared/schemas'
import type { WorkspaceItem } from '@shared/types'
import { getItem, listItemsByWorkspace, updateItem } from '../db/repositories/items'
import { getWorkspace, touchLastOpened } from '../db/repositories/workspaces'
import { ApprovalBroker, type ApprovalDecision } from '../engine/approval'
import { runLaunch } from '../engine/engine'
import {
  DEFAULT_COMMAND_RUNTIME,
  stopOwnedProcess,
  type CommandRuntime
} from '../engine/processes'
import { LaunchRecords } from '../engine/records'
import { eventSink, type IpcDeps } from './deps'
import { IpcFailure, type Handle } from './handle'

/**
 * Launch and command channels.
 *
 * A Launch runs in the background and reports through the launch:progress
 * and launch:result events. P6 steps enabled Application items and Command
 * items in configured order; an unapproved Command is announced with state
 * 'awaiting' and waits for launch:respond (ADR 0008).
 *
 * commands:running lists the Owned processes (what Aureon started itself);
 * commands:stop kills one of those trees and refuses any other pid.
 *
 * Restore, cancel, retry and skip answer NOT_IMPLEMENTED until P7-P11 land.
 */
export function registerLaunchHandlers(handle: Handle, deps: IpcDeps): void {
  const records = new LaunchRecords()
  const events = eventSink(deps)
  const approvals = new ApprovalBroker()
  const commandRuntime: CommandRuntime = { ...DEFAULT_COMMAND_RUNTIME, ...deps.commandRuntime }

  /**
   * "Always allow" on the approval dialog: the item's stored configuration
   * gets autoRun = true, but only while its script is still the approved one
   * (ADR 0008: a changed command is a new command).
   */
  const approveAlways = (item: WorkspaceItem): void => {
    const current = getItem(deps.db, item.id)
    if (current === null) return
    const stored = commandConfigurationSchema.safeParse(current.configuration)
    const approved = commandConfigurationSchema.safeParse(item.configuration)
    if (!stored.success || !approved.success) return
    if (stored.data.script !== approved.data.script) return
    updateItem(deps.db, item.id, { configuration: { ...stored.data, autoRun: true } })
  }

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
    // P6 always runs sequentially; the mode argument and cancel arrive in P7.
    void runLaunch({
      launchId,
      items,
      record,
      deps: deps.stepDeps,
      command: commandRuntime,
      approval: approvals,
      onApproved: approveAlways,
      onProgress: (event) => events.launchProgress(event)
    })
      .then((result) => events.launchResult(result))
      .catch((error: unknown) => {
        console.error('[aureon] launch failed unexpectedly:', error)
      })

    return { launchId }
  })

  handle(IPC.launch.restore, launchRestoreSchema, () => {
    throw new IpcFailure('NOT_IMPLEMENTED', 'launch:restore arrives in P11 with session restore.')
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

  handle(IPC.launch.respond, launchRespondSchema, (input) => {
    const decision: ApprovalDecision = !input.allow
      ? 'deny'
      : input.always === true
        ? 'always'
        : 'allow'
    if (!approvals.respond(input.launchId, input.stepIndex, decision)) {
      throw new IpcFailure('NOT_FOUND', 'No command is waiting for approval in this launch.')
    }
    return null
  })

  handle(IPC.commands.running, emptyInputSchema, () => commandRuntime.registry.list())

  handle(IPC.commands.stop, commandsStopSchema, async (input) => {
    const stopped = await stopOwnedProcess(input.pid, commandRuntime)
    if (!stopped) {
      throw new IpcFailure(
        'NOT_FOUND',
        'That process is not one Aureon started, or it has already exited.'
      )
    }
    return null
  })
}
