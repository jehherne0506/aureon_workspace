/**
 * One Launch step: starting an Application item.
 *
 * The step checks the executable exists, starts it detached (so it outlives
 * Aureon, ADR 0012), then watches it for a short settle window: a spawn
 * error or a non-zero exit inside the window is a failure; still running
 * after the window, or an exit with code 0, is `opened`.
 *
 * The spawn calls are injected so tests can drive every outcome with a fake.
 */

import { spawn } from 'node:child_process'
import { applicationConfigurationSchema } from '@shared/schemas'
import type { StepResult, WorkspaceItem } from '@shared/types'
import { resolveExecutable, type ExecutableResolution } from '../security/paths'

/** How long a started application must stay up to count as opened. */
export const APPLICATION_SETTLE_MS = 1500

export interface SpawnedChild {
  readonly pid?: number
  unref(): void
  on(event: 'error', listener: (error: NodeJS.ErrnoException) => void): unknown
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown
}

export interface ApplicationSpawnOptions {
  cwd?: string
  detached: true
  stdio: 'ignore'
}

export type ApplicationSpawn = (
  command: string,
  args: string[],
  options: ApplicationSpawnOptions
) => SpawnedChild

export interface StepDeps {
  spawn: ApplicationSpawn
  resolveExecutable: (exePath: string) => Promise<ExecutableResolution>
  settleMs: number
}

function realSpawn(
  command: string,
  args: string[],
  options: ApplicationSpawnOptions
): SpawnedChild {
  return spawn(command, args, options)
}

export const DEFAULT_STEP_DEPS: StepDeps = {
  spawn: realSpawn,
  resolveExecutable: (exePath) => resolveExecutable(exePath),
  settleMs: APPLICATION_SETTLE_MS
}

export interface StepOptions {
  /** Position of this step inside the Launch; 0 for a solo test launch. */
  stepIndex?: number
  /** Overrides of the real spawn, path check and settle window. */
  deps?: Partial<StepDeps>
}

function baseResult(
  item: WorkspaceItem,
  stepIndex: number
): Pick<StepResult, 'stepIndex' | 'itemId' | 'itemType' | 'name'> {
  return { stepIndex, itemId: item.id, itemType: item.itemType, name: item.name }
}

function failed(item: WorkspaceItem, stepIndex: number, code: string, message: string): StepResult {
  return {
    ...baseResult(item, stepIndex),
    state: 'failed',
    message,
    error: { code, message }
  }
}

function opened(item: WorkspaceItem, stepIndex: number, pid: number | undefined, message: string): StepResult {
  const result: StepResult = { ...baseResult(item, stepIndex), state: 'opened', message }
  if (pid !== undefined) result.pid = pid
  return result
}

function errorCode(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return 'SPAWN_FAILED'
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message !== '') return error.message
  return 'The application could not be started.'
}

/**
 * Starts one Application item and reports what happened.
 * Never rejects: every problem becomes a failed StepResult.
 */
export async function launchApplication(
  item: WorkspaceItem,
  options: StepOptions = {}
): Promise<StepResult> {
  const stepIndex = options.stepIndex ?? 0
  const deps: StepDeps = { ...DEFAULT_STEP_DEPS, ...options.deps }

  const parsed = applicationConfigurationSchema.safeParse(item.configuration)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return failed(
      item,
      stepIndex,
      'INVALID_CONFIGURATION',
      issue?.message ?? 'The application settings are invalid.'
    )
  }
  const configuration = parsed.data

  const resolution = await deps.resolveExecutable(configuration.exePath)
  if (!resolution.ok) {
    return failed(item, stepIndex, resolution.code, resolution.message)
  }

  const cwd = configuration.workingDir === '' ? undefined : configuration.workingDir
  let child: SpawnedChild
  try {
    child = deps.spawn(resolution.exePath, [...configuration.args], {
      cwd,
      detached: true,
      stdio: 'ignore'
    })
  } catch (error) {
    return failed(item, stepIndex, errorCode(error), errorMessage(error))
  }
  child.unref()

  return await settleApplication(child, item, stepIndex, deps.settleMs)
}

function settleApplication(
  child: SpawnedChild,
  item: WorkspaceItem,
  stepIndex: number,
  settleMs: number
): Promise<StepResult> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (result: StepResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    const timer = setTimeout(() => {
      finish(opened(item, stepIndex, child.pid, 'Started.'))
    }, settleMs)

    child.on('error', (error) => {
      finish(failed(item, stepIndex, error.code ?? 'SPAWN_FAILED', errorMessage(error)))
    })

    child.on('exit', (code) => {
      if (code === 0) {
        finish(opened(item, stepIndex, child.pid, 'Started and exited with code 0.'))
      } else {
        finish(failed(item, stepIndex, 'EXIT_CODE', `The application exited with code ${code ?? 'null'}.`))
      }
    })
  })
}
