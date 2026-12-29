/**
 * The Launch panel's view logic, kept out of Vue so it can be unit tested.
 *
 * A Launch is two things: the list of steps the plan holds (known before the
 * first step starts, built from the workspace's items with the same order
 * rule as the engine) and the events the main process sends while it runs
 * (`launch:progress` per step, `launch:result` at the end).
 *
 * The functions here turn those events into a list of `LaunchStepView` rows
 * and the words the panel shows. They never touch the bridge or Vue state.
 */

import { orderPlan, type PlanCandidate } from '@shared/plan'
import type {
  CommandApprovalRequest,
  ItemType,
  LaunchMode,
  LaunchProgressEvent,
  LaunchResult,
  LaunchStatus,
  StepError,
  StepState
} from '@shared/types'

/** One row of the Launch panel: a step and where it is right now. */
export interface LaunchStepView {
  index: number
  name: string
  /** null for a step the plan did not know about (should not happen). */
  itemType: ItemType | null
  state: StepState
  message: string
  error: StepError | null
  /** Set while the step waits for the command approval dialog. */
  approval: CommandApprovalRequest | null
  /** The process the step started, once the result names it. */
  pid: number | null
}

function emptyStep(index: number, name: string, itemType: ItemType | null): LaunchStepView {
  return {
    index,
    name,
    itemType,
    state: 'pending',
    message: '',
    error: null,
    approval: null,
    pid: null
  }
}

/**
 * The steps a Launch or Restore of these items will run, all pending: the
 * enabled items in plan order (Commands last), the same order `buildPlan`
 * gives the engine.
 */
export function draftSteps(
  items: readonly (PlanCandidate & { name: string })[]
): LaunchStepView[] {
  return orderPlan(items).map((item, index) => emptyStep(index, item.name, item.itemType))
}

/** Applies one `launch:progress` event to the step list. */
export function applyProgress(
  steps: readonly LaunchStepView[],
  event: LaunchProgressEvent
): LaunchStepView[] {
  const at = steps.findIndex((step) => step.index === event.stepIndex)
  const base = at === -1 ? emptyStep(event.stepIndex, `Step ${event.stepIndex + 1}`, null) : steps[at]
  if (base === undefined) return [...steps]

  const next: LaunchStepView = {
    ...base,
    state: event.state,
    message: event.message ?? '',
    // The approval request belongs to the 'awaiting' state only.
    approval: event.state === 'awaiting' ? (event.approval ?? null) : null
  }

  if (at === -1) return [...steps, next].sort((a, b) => a.index - b.index)
  return steps.map((step, position) => (position === at ? next : step))
}

/**
 * Applies the final `launch:result`: every step takes the state, message,
 * error and pid the engine reported. A step the result does not mention
 * (it should not happen) keeps the row it had.
 */
export function applyResult(
  steps: readonly LaunchStepView[],
  result: LaunchResult
): LaunchStepView[] {
  const known = new Map<number, LaunchStepView>()
  for (const step of steps) known.set(step.index, step)

  const fromResult = result.steps.map((step): LaunchStepView => {
    const existing = known.get(step.stepIndex)
    return {
      index: step.stepIndex,
      name: step.name,
      itemType: step.itemType,
      state: step.state,
      message: step.message ?? '',
      error: step.error ?? null,
      approval: null,
      pid: step.pid ?? existing?.pid ?? null
    }
  })

  const mentioned = new Set(result.steps.map((step) => step.stepIndex))
  const leftovers = steps.filter((step) => !mentioned.has(step.index))
  return [...fromResult, ...leftovers].sort((a, b) => a.index - b.index)
}

/** The word next to a step's name: "opened", "still running", … */
export function stepStateLabel(state: StepState): string {
  switch (state) {
    case 'pending':
      return 'pending'
    case 'running':
      return 'running'
    case 'awaiting':
      return 'awaiting approval'
    case 'opened':
      return 'opened'
    case 'failed':
      return 'failed'
    case 'skipped':
      return 'skipped'
    case 'cancelled':
      return 'cancelled'
    case 'stillRunning':
      return 'still running'
  }
}

/** The icon key (AppIcon name) that goes with a step state. */
export function stateIcon(state: StepState): string {
  switch (state) {
    case 'pending':
      return 'clock'
    case 'running':
      return 'play'
    case 'awaiting':
      return 'clock'
    case 'opened':
      return 'check'
    case 'failed':
      return 'warning'
    case 'skipped':
      return 'chevron-right'
    case 'cancelled':
      return 'x-mark'
    case 'stillRunning':
      return 'terminal'
  }
}

/** "2.4 s" — the Launch duration in seconds. */
export function durationLabel(durationMs: number): string {
  const seconds = Math.max(0, durationMs) / 1000
  return `${seconds.toFixed(1)} s`
}

/**
 * The summary line: "3 opened, 1 failed, 1 still running, in 2.4 s".
 * "N skipped" is added when a step was left out.
 */
export function summaryText(result: LaunchResult): string {
  const { opened, failed, skipped, stillRunning } = result.counts
  const parts = [`${opened} opened`, `${failed} failed`]
  if (skipped > 0) parts.push(`${skipped} skipped`)
  parts.push(`${stillRunning} still running`)
  return `${parts.join(', ')}, in ${durationLabel(result.durationMs)}`
}

/**
 * The status word: Completed / Partially completed / Failed / Cancelled.
 *
 * A Launch is only called Completed when every step either opened or is
 * still running: a part-done Launch (a failed, skipped or cancelled step,
 * or one that never finished) is never labelled Completed, whatever the
 * stored status says.
 */
export function launchStatusLabel(result: LaunchResult): string {
  const everyStepDone = result.steps.every(
    (step) => step.state === 'opened' || step.state === 'stillRunning'
  )
  if (result.status === 'completed') return everyStepDone ? 'Completed' : 'Partially completed'
  if (result.status === 'cancelled') return 'Cancelled'
  if (result.status === 'failed') return 'Failed'
  return 'Partially completed'
}

/** Whether the stored status may show the Completed word. */
export function isFullyCompleted(status: LaunchStatus, label: string): boolean {
  return status === 'completed' && label === 'Completed'
}

/** How many steps have a final state (for the "N of M steps" line). */
export function finishedStepCount(steps: readonly LaunchStepView[]): number {
  return steps.filter(
    (step) =>
      step.state === 'opened' ||
      step.state === 'failed' ||
      step.state === 'skipped' ||
      step.state === 'cancelled' ||
      step.state === 'stillRunning'
  ).length
}

/** The mode the Launch panel should start in: only an explicit pref counts. */
export function preferredLaunchMode(value: unknown): LaunchMode {
  return value === 'parallel' ? 'parallel' : 'sequential'
}
