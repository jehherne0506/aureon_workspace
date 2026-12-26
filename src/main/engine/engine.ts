/**
 * The one Launch engine. Workspace Launch and Session Restore both go
 * through `runLaunch` (plan section 3).
 *
 * P3 runs Application items one after another in configured order. Folders,
 * websites, commands, parallel mode, cancel, retry and skip arrive in P5-P7.
 */

import type {
  LaunchCounts,
  LaunchProgressEvent,
  LaunchResult,
  LaunchStatus,
  StepResult,
  WorkspaceItem
} from '@shared/types'
import type { LaunchRecord } from './records'
import { launchApplication, type StepDeps } from './steps'

export interface RunLaunchInput {
  launchId: string
  /** The Workspace's items in display order. */
  items: WorkspaceItem[]
  /** Filled in as the Launch finishes, when the caller keeps one. */
  record?: LaunchRecord
  deps?: Partial<StepDeps>
  onProgress?: (event: LaunchProgressEvent) => void
}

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

async function runApplicationStep(
  item: WorkspaceItem,
  stepIndex: number,
  deps: Partial<StepDeps> | undefined
): Promise<StepResult> {
  try {
    return await launchApplication(item, { stepIndex, deps })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The application could not be started.'
    return {
      stepIndex,
      itemId: item.id,
      itemType: item.itemType,
      name: item.name,
      state: 'failed',
      message,
      error: { code: 'LAUNCH_ERROR', message }
    }
  }
}

/**
 * Runs one Launch over the enabled Application items, in configured order.
 * Never rejects: a step that fails is recorded and the next one runs.
 */
export async function runLaunch(input: RunLaunchInput): Promise<LaunchResult> {
  const startedAt = performance.now()
  const items = input.items.filter((item) => item.enabled && item.itemType === 'application')
  const steps: StepResult[] = []

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    if (item === undefined) continue

    input.onProgress?.({ launchId: input.launchId, stepIndex: index, state: 'running' })
    const result = await runApplicationStep(item, index, input.deps)
    steps.push(result)

    const progress: LaunchProgressEvent = {
      launchId: input.launchId,
      stepIndex: index,
      state: result.state
    }
    if (result.message !== undefined) progress.message = result.message
    input.onProgress?.(progress)
  }

  const result = buildLaunchResult(
    input.launchId,
    steps,
    Math.round(performance.now() - startedAt)
  )
  if (input.record !== undefined) {
    input.record.status = result.status
    input.record.steps = result.steps
  }
  return result
}
