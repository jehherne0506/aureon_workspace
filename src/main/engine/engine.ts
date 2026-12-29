/**
 * The one Launch engine. Workspace Launch and Session Restore both go
 * through `runLaunch` (plan section 3).
 *
 * A Launch runs the steps `buildPlan` produced: Applications, Folders,
 * Websites and Commands. Two modes (plan 4.4):
 *
 *   sequential  one step after another, in plan order
 *   parallel    every step that is not a Command starts together; the
 *               Commands then run one after another
 *
 * A step never stops the Launch: a failure is recorded and the next step
 * runs. Every step reports through `launch:progress` and ends in one of the
 * states pending, running, awaiting, opened, failed, skipped, cancelled or
 * stillRunning. A Command that is not approved yet (autoRun false) is
 * announced with state 'awaiting' and the exact text the shell would receive;
 * the Launch waits for the answer on the ApprovalBroker and skips the Command
 * when the user says no (ADR 0008).
 *
 * Cancel (`launch:cancel`) aborts the signal: no further step starts and the
 * ones that did not run are reported `cancelled`. A Command that is being
 * waited for settles at once (see `startCommand`): a long one is left running
 * and reported stillRunning, a short one is killed. `stopShortCommands` does
 * the same for a short Command that had already settled as stillRunning.
 *
 * Retry and Skip (launch:retry, launch:skip) work on a Launch that has
 * finished: `retryStep` runs one failed step again, `skipFailedStep` marks it
 * skipped, and both recompute counts and status from every step.
 */

import { applicationConfigurationSchema, commandConfigurationSchema } from '@shared/schemas'
import type {
  CommandApprovalRequest,
  LaunchCounts,
  LaunchMode,
  LaunchProgressEvent,
  LaunchResult,
  LaunchStatus,
  StepResult,
  StepState,
  WorkspaceItem
} from '@shared/types'
import type { ApprovalBroker, ApprovalDecision } from './approval'
import type { PlanStep } from './plan'
import {
  CANCELLED_COMMAND_MESSAGE,
  DEFAULT_COMMAND_RUNTIME,
  startCommand,
  type CommandRuntime
} from './processes'
import type { LaunchRecord } from './records'
import {
  launchApplication,
  launchFolder,
  launchWebsite,
  type StepDeps
} from './steps'

/** Sequential unless the user asked for parallel (see resolveLaunchMode). */
export const DEFAULT_LAUNCH_MODE: LaunchMode = 'sequential'

/** Step message of a step that never started because the Launch was cancelled. */
export const CANCELLED_BEFORE_START = 'Cancelled before it started.'

/** Step message of a Command that was waiting for approval when the Launch was cancelled. */
export const CANCELLED_WHILE_AWAITING = 'Cancelled while waiting for approval.'

/** Step message of a failed step the user chose to leave out. */
export const SKIPPED_AFTER_FAILURE = 'Skipped — the step was left out of this Launch.'

function realSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ---------------------------------------------------------------------------
// The result: counts and status word
// ---------------------------------------------------------------------------

/** Counts the steps by state and picks the status word of the Launch result. */
export function summarizeSteps(steps: StepResult[]): {
  counts: LaunchCounts
  status: LaunchStatus
} {
  const counts: LaunchCounts = { opened: 0, failed: 0, skipped: 0, stillRunning: 0 }
  let cancelled = 0

  for (const step of steps) {
    switch (step.state) {
      case 'opened':
        counts.opened += 1
        break
      case 'failed':
        counts.failed += 1
        break
      case 'skipped':
        counts.skipped += 1
        break
      case 'stillRunning':
        counts.stillRunning += 1
        break
      case 'cancelled':
        cancelled += 1
        break
      default:
        break
    }
  }

  let status: LaunchStatus
  if (cancelled > 0) {
    status = 'cancelled'
  } else if (counts.failed === 0 && counts.skipped === 0) {
    status = 'completed'
  } else if (counts.opened === 0) {
    status = 'failed'
  } else {
    status = 'partially-completed'
  }

  return { counts, status }
}

export function buildLaunchResult(
  launchId: string,
  steps: StepResult[],
  durationMs: number
): LaunchResult {
  const summary = summarizeSteps(steps)
  return {
    launchId,
    status: summary.status,
    steps,
    counts: summary.counts,
    durationMs
  }
}

/** The current result of a recorded Launch (after a Retry or a Skip). */
export function resultFromRecord(record: LaunchRecord): LaunchResult {
  const summary = summarizeSteps(record.steps)
  return {
    launchId: record.launchId,
    status: summary.status,
    steps: record.steps,
    counts: summary.counts,
    durationMs: record.durationMs
  }
}

/**
 * Stores one step result in the record, replacing an earlier result for the
 * same stepIndex (a Retry) and keeping the list in step order.
 */
export function recordStep(record: LaunchRecord, result: StepResult): void {
  const at = record.steps.findIndex((step) => step.stepIndex === result.stepIndex)
  if (at === -1) {
    record.steps.push(result)
    record.steps.sort((a, b) => a.stepIndex - b.stepIndex)
  } else {
    record.steps[at] = result
  }
}

// ---------------------------------------------------------------------------
// One step
// ---------------------------------------------------------------------------

export interface StepContext {
  launchId: string
  /** Overrides of the real spawn, shell and path checks behind steps.ts. */
  deps?: Partial<StepDeps>
  /** Overrides of the command spawn, taskkill, settle window and registry. */
  command?: Partial<CommandRuntime>
  /** Where an unapproved Command waits for an answer; without one it is skipped. */
  approval?: ApprovalBroker
  /** Called when the user allowed a Command with "Always allow". */
  onApproved?: (item: WorkspaceItem) => void
  /** False during Session Restore so the approval dialog hides "Always allow". */
  canAlwaysAllow?: boolean
  onProgress?: (event: LaunchProgressEvent) => void
  /** Aborted by launch:cancel. */
  signal?: AbortSignal
  /** Waits out an Application's delayMs; injectable so tests never sleep. */
  sleep: (ms: number) => Promise<void>
}

function baseStep(
  item: WorkspaceItem,
  stepIndex: number
): Pick<StepResult, 'stepIndex' | 'itemId' | 'itemType' | 'name'> {
  return { stepIndex, itemId: item.id, itemType: item.itemType, name: item.name }
}

function failure(item: WorkspaceItem, stepIndex: number, code: string, message: string): StepResult {
  return {
    ...baseStep(item, stepIndex),
    state: 'failed',
    message,
    error: { code, message }
  }
}

function cancelledStep(step: PlanStep, message: string): StepResult {
  return {
    ...baseStep(step.item, step.index),
    state: 'cancelled',
    message
  }
}

/** The delayMs of an Application item; 0 when the settings are not an application's. */
function applicationDelay(item: WorkspaceItem): number {
  const parsed = applicationConfigurationSchema.safeParse(item.configuration)
  return parsed.success ? parsed.data.delayMs : 0
}

function progressOf(
  launchId: string,
  step: PlanStep,
  state: StepState,
  extra: { message?: string; approval?: CommandApprovalRequest } = {}
): LaunchProgressEvent {
  const event: LaunchProgressEvent = {
    launchId,
    stepIndex: step.index,
    state,
    itemId: step.item.id
  }
  if (extra.message !== undefined) event.message = extra.message
  if (extra.approval !== undefined) event.approval = extra.approval
  return event
}

/**
 * One Command step: the approval gate (ADR 0008), then the shell.
 * An unapproved Command is announced and the Launch waits for the user;
 * "Always allow" (or "Run once") persists the approval on the item.
 */
async function runCommandStep(
  step: PlanStep,
  ctx: StepContext,
  emit: (state: StepState, extra?: { message?: string; approval?: CommandApprovalRequest }) => void
): Promise<StepResult> {
  const item = step.item
  const parsed = commandConfigurationSchema.safeParse(item.configuration)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const result = failure(
      item,
      step.index,
      'INVALID_CONFIGURATION',
      issue?.message ?? 'The command settings are invalid.'
    )
    emit('failed', { message: result.message ?? '' })
    return result
  }
  const configuration = parsed.data

  if (!configuration.autoRun) {
    const approval: CommandApprovalRequest = {
      itemId: item.id,
      name: item.name,
      shell: configuration.shell,
      script: configuration.script,
      workingDirectory: configuration.workingDirectory
    }
    if (ctx.canAlwaysAllow === false) approval.canAlwaysAllow = false
    emit('awaiting', { approval })

    let decision: ApprovalDecision = 'deny'
    if (ctx.approval !== undefined) {
      decision = await ctx.approval.request(ctx.launchId, step.index)
    }
    if (ctx.signal?.aborted === true) {
      // Cancelled while the dialog was up: the user neither allowed nor
      // refused this Command, so it is cancelled rather than skipped.
      const result = cancelledStep(step, CANCELLED_WHILE_AWAITING)
      emit('cancelled', { message: CANCELLED_WHILE_AWAITING })
      return result
    }
    if (decision === 'deny') {
      const message = 'Not approved — the command was not run.'
      emit('skipped', { message })
      return { ...baseStep(item, step.index), state: 'skipped', message }
    }
    if (decision === 'always') ctx.onApproved?.(item)
  }

  emit('running')
  const result = await startCommand(item, {
    stepIndex: step.index,
    runtime: ctx.command,
    signal: ctx.signal
  })
  emit(result.state, { message: result.message })
  return result
}

/**
 * Runs exactly one plan step and reports its progress. Never rejects: every
 * problem becomes a failed StepResult.
 */
export async function runStep(step: PlanStep, ctx: StepContext): Promise<StepResult> {
  const item = step.item
  const emit = (
    state: StepState,
    extra: { message?: string; approval?: CommandApprovalRequest } = {}
  ): void => {
    ctx.onProgress?.(progressOf(ctx.launchId, step, state, extra))
  }

  // An Application may ask to wait before it starts (delayMs, 0-10000).
  if (step.kind === 'application') {
    const delayMs = applicationDelay(item)
    if (delayMs > 0) await ctx.sleep(delayMs)
  }

  if (ctx.signal?.aborted === true) {
    const result = cancelledStep(step, CANCELLED_BEFORE_START)
    emit('cancelled', { message: CANCELLED_BEFORE_START })
    return result
  }

  if (step.kind === 'command') {
    return await runCommandStep(step, ctx, emit)
  }

  emit('running')
  let result: StepResult
  try {
    switch (step.kind) {
      case 'application':
        result = await launchApplication(item, { stepIndex: step.index, deps: ctx.deps })
        break
      case 'folder':
        result = await launchFolder(item, { stepIndex: step.index, deps: ctx.deps })
        break
      case 'website':
        result = await launchWebsite(item, { stepIndex: step.index, deps: ctx.deps })
        break
      default:
        result = failure(
          item,
          step.index,
          'UNKNOWN_ITEM_TYPE',
          'Aureon cannot launch an item of this kind.'
        )
    }
  } catch (error) {
    const message =
      error instanceof Error && error.message !== ''
        ? error.message
        : 'The item could not be opened.'
    result = failure(item, step.index, 'LAUNCH_ERROR', message)
  }

  emit(result.state, { message: result.message })
  return result
}

// ---------------------------------------------------------------------------
// Running a whole Launch
// ---------------------------------------------------------------------------

export interface RunLaunchInput {
  launchId: string
  /** The steps to run, in plan order, from buildPlan. */
  steps: PlanStep[]
  /** Defaults to sequential. */
  mode?: LaunchMode
  /** Filled in as the Launch runs, when the caller keeps one. */
  record?: LaunchRecord
  deps?: Partial<StepDeps>
  command?: Partial<CommandRuntime>
  approval?: ApprovalBroker
  onApproved?: (item: WorkspaceItem) => void
  canAlwaysAllow?: boolean
  onProgress?: (event: LaunchProgressEvent) => void
  /** Aborted by launch:cancel. */
  signal?: AbortSignal
  sleep?: (ms: number) => Promise<void>
}

/** The context of one Launch's steps. */
function contextOf(input: {
  launchId: string
  deps?: Partial<StepDeps>
  command?: Partial<CommandRuntime>
  approval?: ApprovalBroker
  onApproved?: (item: WorkspaceItem) => void
  canAlwaysAllow?: boolean
  onProgress?: (event: LaunchProgressEvent) => void
  signal?: AbortSignal
  sleep?: (ms: number) => Promise<void>
}): StepContext {
  const ctx: StepContext = { launchId: input.launchId, sleep: input.sleep ?? realSleep }
  if (input.deps !== undefined) ctx.deps = input.deps
  if (input.command !== undefined) ctx.command = input.command
  if (input.approval !== undefined) ctx.approval = input.approval
  if (input.onApproved !== undefined) ctx.onApproved = input.onApproved
  if (input.canAlwaysAllow !== undefined) ctx.canAlwaysAllow = input.canAlwaysAllow
  if (input.onProgress !== undefined) ctx.onProgress = input.onProgress
  if (input.signal !== undefined) ctx.signal = input.signal
  return ctx
}

/** Marks a step that never ran because the Launch was cancelled. */
function cancelStep(step: PlanStep, ctx: StepContext, record?: LaunchRecord): StepResult {
  const result = cancelledStep(step, CANCELLED_BEFORE_START)
  ctx.onProgress?.(progressOf(ctx.launchId, step, 'cancelled', { message: CANCELLED_BEFORE_START }))
  if (record !== undefined) recordStep(record, result)
  return result
}

/** One step after another, in plan order. */
async function runSequential(
  steps: PlanStep[],
  ctx: StepContext,
  record?: LaunchRecord
): Promise<StepResult[]> {
  const results: StepResult[] = new Array<StepResult>(steps.length)

  for (const step of steps) {
    if (ctx.signal?.aborted === true) {
      results[step.index] = cancelStep(step, ctx, record)
      continue
    }
    const result = await runStep(step, ctx)
    results[step.index] = result
    if (record !== undefined) recordStep(record, result)
  }

  return results
}

/**
 * Every step that is not a Command starts together; the Commands then run
 * one after another in plan order (they may be long-running).
 */
async function runParallel(
  steps: PlanStep[],
  ctx: StepContext,
  record?: LaunchRecord
): Promise<StepResult[]> {
  const results: StepResult[] = new Array<StepResult>(steps.length)
  const keep = (step: PlanStep, result: StepResult): void => {
    results[step.index] = result
    if (record !== undefined) recordStep(record, result)
  }

  const independent = steps.filter((step) => step.kind !== 'command')
  const commands = steps.filter((step) => step.kind === 'command')

  await Promise.all(
    independent.map(async (step) => {
      if (ctx.signal?.aborted === true) {
        keep(step, cancelStep(step, ctx, record))
        return
      }
      keep(step, await runStep(step, ctx))
    })
  )

  for (const step of commands) {
    if (ctx.signal?.aborted === true) {
      keep(step, cancelStep(step, ctx, record))
      continue
    }
    keep(step, await runStep(step, ctx))
  }

  return results
}

/**
 * Runs one Launch over the plan's steps in the requested mode. Iterates the
 * items and never rejects: a step that fails is recorded and the next one
 * runs. Cancelling (the signal) stops the steps that have not started.
 */
export async function runLaunch(input: RunLaunchInput): Promise<LaunchResult> {
  const startedAt = performance.now()
  const mode: LaunchMode = input.mode ?? DEFAULT_LAUNCH_MODE
  const ctx = contextOf(input)
  const record = input.record

  if (record !== undefined) {
    record.mode = mode
    record.running = true
  }

  const results =
    mode === 'parallel'
      ? await runParallel(input.steps, ctx, record)
      : await runSequential(input.steps, ctx, record)

  const result = buildLaunchResult(
    input.launchId,
    results,
    Math.round(performance.now() - startedAt)
  )

  if (record !== undefined) {
    record.status = result.status
    record.steps = results
    record.durationMs = result.durationMs
    record.running = false
  }

  return result
}

// ---------------------------------------------------------------------------
// Cancel, Retry, Skip
// ---------------------------------------------------------------------------

/**
 * Stops the short Commands (keepRunning false) this Launch started that are
 * still in the registry: each one is killed with its tree and its step
 * becomes `cancelled`. A long Command (keepRunning true) is left alone and
 * stays `stillRunning` — the user cancels a Launch, not their dev server
 * (plan 8.5). Returns the step indices it stopped.
 */
export async function stopShortCommands(
  record: LaunchRecord,
  command: Partial<CommandRuntime> = {}
): Promise<number[]> {
  const runtime: CommandRuntime = { ...DEFAULT_COMMAND_RUNTIME, ...command }
  const stopped: number[] = []

  for (const step of record.steps) {
    if (step.state !== 'stillRunning' || step.pid === undefined) continue
    const owned = runtime.registry.get(step.pid)
    if (owned === null || owned.keepRunning) continue
    try {
      await runtime.killTree(step.pid)
    } catch {
      // taskkill failing means the process is already gone.
    }
    runtime.registry.remove(step.pid, owned)
    step.state = 'cancelled'
    step.message = CANCELLED_COMMAND_MESSAGE
    stopped.push(step.stepIndex)
  }

  return stopped
}

/**
 * Marks one failed step as skipped (`launch:skip`). Returns false when the
 * step did not fail, so only a failed step can be skipped.
 */
export function skipFailedStep(record: LaunchRecord, stepIndex: number): boolean {
  const step = record.steps.find((entry) => entry.stepIndex === stepIndex)
  if (step === undefined || step.state !== 'failed') return false
  step.state = 'skipped'
  step.message = SKIPPED_AFTER_FAILURE
  delete step.error
  return true
}

export interface RetryStepInput {
  launchId: string
  /** The plan step to run again. */
  step: PlanStep
  /** The finished Launch whose step is being retried. */
  record: LaunchRecord
  deps?: Partial<StepDeps>
  command?: Partial<CommandRuntime>
  approval?: ApprovalBroker
  onApproved?: (item: WorkspaceItem) => void
  canAlwaysAllow?: boolean
  onProgress?: (event: LaunchProgressEvent) => void
  signal?: AbortSignal
  sleep?: (ms: number) => Promise<void>
}

/**
 * Runs one failed step again (`launch:retry`), replaces its result and
 * returns the Launch result with the counts and status recomputed from every
 * step. The Launch's original duration is kept.
 */
export async function retryStep(input: RetryStepInput): Promise<LaunchResult> {
  const ctx = contextOf(input)
  const result = await runStep(input.step, ctx)
  recordStep(input.record, result)
  const rebuilt = resultFromRecord(input.record)
  input.record.status = rebuilt.status
  return rebuilt
}
