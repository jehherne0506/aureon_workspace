/**
 * The one Launch engine. Workspace Launch and Session Restore both go
 * through `runLaunch` (plan section 3).
 *
 * P6 runs two kinds of step, one after another in configured order: an
 * Application (steps.ts) and a Command (processes.ts). A Command that is not
 * approved yet (autoRun false) is announced with state 'awaiting' and the
 * exact text the shell would receive; the Launch waits for the answer on the
 * ApprovalBroker and skips the Command when the user says no (ADR 0008).
 * Folders, websites, parallel mode, cancel, retry and skip arrive in P7.
 */

import { commandConfigurationSchema } from '@shared/schemas'
import type {
  CommandApprovalRequest,
  LaunchCounts,
  LaunchProgressEvent,
  LaunchResult,
  LaunchStatus,
  StepResult,
  WorkspaceItem
} from '@shared/types'
import type { ApprovalBroker, ApprovalDecision } from './approval'
import { startCommand, type CommandRuntime } from './processes'
import type { LaunchRecord } from './records'
import { launchApplication, type StepDeps } from './steps'

/** The item kinds this engine steps. Folders and websites join in P7. */
const STEPPED_TYPES: ReadonlySet<WorkspaceItem['itemType']> = new Set(['application', 'command'])

export interface RunLaunchInput {
  launchId: string
  /** The Workspace's items in display order. */
  items: WorkspaceItem[]
  /** Filled in as the Launch finishes, when the caller keeps one. */
  record?: LaunchRecord
  deps?: Partial<StepDeps>
  /** Overrides of the command spawn, taskkill, settle window and registry. */
  command?: Partial<CommandRuntime>
  /** Where unapproved Commands wait for an answer; without one they are skipped. */
  approval?: ApprovalBroker
  /** Called when the user allowed a Command with "Always allow". */
  onApproved?: (item: WorkspaceItem) => void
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

function failure(
  item: WorkspaceItem,
  stepIndex: number,
  code: string,
  message: string
): StepResult {
  return {
    stepIndex,
    itemId: item.id,
    itemType: item.itemType,
    name: item.name,
    state: 'failed',
    message,
    error: { code, message }
  }
}

async function runApplicationStep(
  item: WorkspaceItem,
  stepIndex: number,
  input: RunLaunchInput
): Promise<StepResult> {
  input.onProgress?.({ launchId: input.launchId, stepIndex, state: 'running', itemId: item.id })
  try {
    return await launchApplication(item, { stepIndex, deps: input.deps })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The application could not be started.'
    return failure(item, stepIndex, 'LAUNCH_ERROR', message)
  }
}

/**
 * One Command step. An unapproved Command is announced and the Launch waits
 * for the user; "Always allow" persists the approval on the item.
 */
async function runCommandStep(
  item: WorkspaceItem,
  stepIndex: number,
  input: RunLaunchInput
): Promise<StepResult> {
  const parsed = commandConfigurationSchema.safeParse(item.configuration)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return failure(
      item,
      stepIndex,
      'INVALID_CONFIGURATION',
      issue?.message ?? 'The command settings are invalid.'
    )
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
    input.onProgress?.({
      launchId: input.launchId,
      stepIndex,
      state: 'awaiting',
      itemId: item.id,
      approval
    })

    let decision: ApprovalDecision = 'deny'
    if (input.approval !== undefined) {
      decision = await input.approval.request(input.launchId, stepIndex)
    }
    if (decision === 'deny') {
      return {
        stepIndex,
        itemId: item.id,
        itemType: 'command',
        name: item.name,
        state: 'skipped',
        message: 'Not approved — the command was not run.'
      }
    }
    if (decision === 'always') input.onApproved?.(item)
  }

  input.onProgress?.({ launchId: input.launchId, stepIndex, state: 'running', itemId: item.id })
  return await startCommand(item, { stepIndex, runtime: input.command })
}

/**
 * Runs one Launch over the enabled Application and Command items, in
 * configured order. Never rejects: a step that fails is recorded and the
 * next one runs.
 */
export async function runLaunch(input: RunLaunchInput): Promise<LaunchResult> {
  const startedAt = performance.now()
  const items = input.items.filter((item) => item.enabled && STEPPED_TYPES.has(item.itemType))
  const steps: StepResult[] = []

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    if (item === undefined) continue

    const result =
      item.itemType === 'command'
        ? await runCommandStep(item, index, input)
        : await runApplicationStep(item, index, input)
    steps.push(result)

    const progress: LaunchProgressEvent = {
      launchId: input.launchId,
      stepIndex: index,
      state: result.state,
      itemId: item.id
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
