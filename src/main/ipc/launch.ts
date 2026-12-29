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
import type { LaunchMode, WorkspaceItem } from '@shared/types'
import { getItem, listItemsByWorkspace, updateItem } from '../db/repositories/items'
import { getPreference } from '../db/repositories/preferences'
import { getSession } from '../db/repositories/sessions'
import { getWorkspace, touchLastOpened } from '../db/repositories/workspaces'
import { ApprovalBroker, type ApprovalDecision } from '../engine/approval'
import {
  resultFromRecord,
  retryStep,
  runLaunch,
  skipFailedStep,
  stopShortCommands
} from '../engine/engine'
import { buildPlan, resolveLaunchMode, type PlanStep } from '../engine/plan'
import { buildRestorePlan } from '../engine/restore'
import {
  DEFAULT_COMMAND_RUNTIME,
  stopOwnedProcess,
  type CommandRuntime
} from '../engine/processes'
import { LaunchRecords, type LaunchRecord } from '../engine/records'
import { eventSink, type IpcDeps } from './deps'
import { IpcFailure, type Handle } from './handle'

/**
 * Launch and command channels.
 *
 * A Launch runs in the background and reports through the launch:progress
 * and launch:result events. `launch:start` plans the enabled items
 * (engine/plan.ts) and runs them with the P7 engine, sequential or parallel:
 * the mode is the argument when the renderer chose one, else the stored
 * `defaultLaunchMode` preference. Capabilities this part does not have say so
 * with NOT_IMPLEMENTED until their part lands (Session Restore is P11).
 *
 * Every Launch started in this session is tracked by launchId so the Launch
 * can be cancelled while it runs and retried or skipped once it has finished:
 *   launch:cancel  stops scheduling, kills the short Commands of this Launch,
 *                  leaves the long ones running and reports them stillRunning
 *   launch:retry   runs one failed step again
 *   launch:skip    marks one failed step as skipped
 * Nothing about a Launch is written to the database (ADR 0007).
 *
 * `commands:running` lists the Owned processes (what Aureon started itself);
 * `commands:stop` kills one of those trees and refuses any other pid.
 */
export function registerLaunchHandlers(handle: Handle, deps: IpcDeps): void {
  const records = new LaunchRecords()
  const events = eventSink(deps)
  const approvals = new ApprovalBroker()
  const commandRuntime: CommandRuntime = { ...DEFAULT_COMMAND_RUNTIME, ...deps.commandRuntime }

  /** A Launch of this session: its plan, its record and how to cancel it. */
  interface TrackedLaunch {
    launchId: string
    record: LaunchRecord
    steps: PlanStep[]
    abort: AbortController
    /** False for Session Restore so "Always allow" never edits workspace_items. */
    persistApproval: boolean
  }

  const launches = new Map<string, TrackedLaunch>()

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
    const steps = buildPlan(items)
    if (steps.length === 0) {
      throw new IpcFailure(
        'EMPTY_WORKSPACE',
        items.length === 0
          ? 'This workspace has no items to launch.'
          : 'This workspace has no enabled items to launch.'
      )
    }

    const preferred = getPreference(deps.db, 'defaultLaunchMode', 'sequential')
    const mode: LaunchMode = resolveLaunchMode(input.mode, preferred)
    touchLastOpened(deps.db, workspace.id)

    const launchId = randomUUID()
    const record = records.start(launchId, workspace.id, mode)
    const abort = new AbortController()
    launches.set(launchId, { launchId, record, steps, abort, persistApproval: true })

    // The reply carries the id at once; the outcome arrives on launch:result.
    void runLaunch({
      launchId,
      steps,
      mode,
      record,
      signal: abort.signal,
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

  handle(IPC.launch.restore, launchRestoreSchema, async (input) => {
    const session = getSession(deps.db, input.sessionId)
    if (session === null) {
      throw new IpcFailure('NOT_FOUND', 'Session not found.')
    }

    const steps = buildRestorePlan(session)
    if (steps.length === 0) {
      throw new IpcFailure(
        'EMPTY_SESSION',
        session.snapshot.items.length === 0
          ? 'This session has no items to restore.'
          : 'This session has no enabled items to restore.'
      )
    }

    const preferred = getPreference(deps.db, 'defaultLaunchMode', 'sequential')
    const mode: LaunchMode = resolveLaunchMode(undefined, preferred)

    const launchId = randomUUID()
    const record = records.start(launchId, session.workspaceId, mode)
    const abort = new AbortController()
    launches.set(launchId, { launchId, record, steps, abort, persistApproval: false })

    // Restore runs strictly on the saved snapshot and writes nothing back
    // to the Workspace or the Session (GLOSSARY, ADR 0008, ADR 0013).
    void runLaunch({
      launchId,
      steps,
      mode,
      record,
      signal: abort.signal,
      deps: deps.stepDeps,
      command: commandRuntime,
      approval: approvals,
      onProgress: (event) => events.launchProgress(event)
    })
      .then((result) => events.launchResult(result))
      .catch((error: unknown) => {
        console.error('[aureon] restore failed unexpectedly:', error)
      })

    return { launchId }
  })

  handle(IPC.launch.cancel, launchCancelSchema, async (input) => {
    const entry = launches.get(input.launchId)
    if (entry === undefined || !entry.record.running) {
      throw new IpcFailure('NOT_FOUND', 'That Launch is not running.')
    }

    // Short Commands that had already settled as still running are stopped
    // first, then the abort wakes whatever step is still being waited for: a
    // Command being waited for settles at once, a long one is left running,
    // and the steps that never started are reported cancelled.
    await stopShortCommands(entry.record, commandRuntime)
    entry.abort.abort()
    approvals.deny(entry.launchId)
    return null
  })

  handle(IPC.launch.retry, launchRetrySchema, (input) => {
    const entry = launches.get(input.launchId)
    if (entry === undefined) {
      throw new IpcFailure('NOT_FOUND', 'Launch not found.')
    }
    if (entry.record.running) {
      throw new IpcFailure(
        'LAUNCH_RUNNING',
        'Wait for the Launch to finish before retrying a step.'
      )
    }
    const step = entry.steps.find((candidate) => candidate.index === input.stepIndex)
    if (step === undefined) {
      throw new IpcFailure('NOT_FOUND', 'This Launch has no such step.')
    }
    const current = entry.record.steps.find((entryStep) => entryStep.stepIndex === input.stepIndex)
    if (current === undefined || current.state !== 'failed') {
      throw new IpcFailure('INVALID_STATE', 'Only a failed step can be retried.')
    }

    // A fresh signal: a Launch that was cancelled earlier can still have one
    // of its failed steps retried, and this retry can itself be cancelled.
    const abort = new AbortController()
    entry.abort = abort
    entry.record.running = true

    void retryStep({
      launchId: entry.launchId,
      step,
      record: entry.record,
      signal: abort.signal,
      deps: deps.stepDeps,
      command: commandRuntime,
      approval: approvals,
      onApproved: entry.persistApproval ? approveAlways : undefined,
      onProgress: (event) => events.launchProgress(event)
    })
      .then((result) => {
        entry.record.running = false
        events.launchResult(result)
      })
      .catch((error: unknown) => {
        entry.record.running = false
        console.error('[aureon] launch retry failed unexpectedly:', error)
      })

    return null
  })

  handle(IPC.launch.skip, launchSkipSchema, (input) => {
    const entry = launches.get(input.launchId)
    if (entry === undefined) {
      throw new IpcFailure('NOT_FOUND', 'Launch not found.')
    }
    if (entry.record.running) {
      throw new IpcFailure('LAUNCH_RUNNING', 'Wait for the Launch to finish before skipping a step.')
    }
    if (!skipFailedStep(entry.record, input.stepIndex)) {
      throw new IpcFailure('INVALID_STATE', 'Only a failed step can be skipped.')
    }
    events.launchResult(resultFromRecord(entry.record))
    return null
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
