/**
 * Command steps: starting a shell, owning the process, stopping it.
 *
 * A Command runs through an explicit shell (ADR 0003):
 *   cmd         cmd.exe /d /s /c "<script>"
 *   powershell  powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "<script>"
 * The script is the only free text and it is shown to the user before it runs
 * (ADR 0008); nothing here builds a script out of other data.
 *
 * Whether the process outlives Aureon is fixed at spawn time (ADR 0012):
 * `keepRunning` spawns detached and unrefs the child; any other Command dies
 * with the app. Every process Aureon starts is an Owned process: it is
 * recorded in the registry so `commands:running` can list it and
 * `commands:stop` may stop it. Nothing outside the registry is ever stopped.
 *
 * Output: a Command meant to finish (`keepRunning` false) has its stdout and
 * stderr captured so the step message can show them (`npm --version` ->
 * 10.9.2). A long-running Command writes nowhere (`stdio: 'ignore'`): a pipe
 * would die with the app and could take the child it is meant to outlive.
 */

import { spawn } from 'node:child_process'
import { commandConfigurationSchema } from '@shared/schemas'
import type { CommandConfiguration, OwnedProcess, StepResult, WorkspaceItem } from '@shared/types'

/** How long a Command that keeps running (keepRunning true) may run before the step says "still running". */
export const COMMAND_SETTLE_MS = 1500

/**
 * How long a Command meant to finish (keepRunning false) is waited for.
 * Measured on this machine: `cmd.exe /d /s /c "npm --version"` prints 10.9.2
 * after ~1.9 s, so a 1.5 s window would report it "still running" by mistake.
 */
export const COMMAND_FINISH_MS = 10_000

/** The most output kept in one step message. */
const OUTPUT_LIMIT = 300

/** Step message of a long Command that is left to run on its own. */
export const STILL_RUNNING_MESSAGE = 'Still running — it keeps running after Aureon exits.'

/** Step message of a short Command that was stopped because the Launch was cancelled. */
export const CANCELLED_COMMAND_MESSAGE = 'Stopped when the Launch was cancelled.'

export interface CommandChild {
  readonly pid?: number
  readonly stdout?: NodeJS.EventEmitter | null
  readonly stderr?: NodeJS.EventEmitter | null
  unref(): void
  on(event: 'error', listener: (error: NodeJS.ErrnoException) => void): unknown
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown
}

export interface CommandSpawnOptions {
  cwd?: string
  windowsHide: true
  detached: boolean
  stdio: 'ignore' | ['ignore', 'pipe', 'pipe']
}

export type CommandSpawn = (
  command: string,
  args: string[],
  options: CommandSpawnOptions
) => CommandChild

/** Stops one process tree: taskkill /PID <pid> /T /F. */
export type KillTree = (pid: number) => Promise<void>

/**
 * The Owned processes: the ones Aureon started itself and may therefore stop.
 * A process leaves the registry the moment it exits.
 */
export class OwnedProcesses {
  private readonly byPid = new Map<number, OwnedProcess>()

  add(process: OwnedProcess): void {
    this.byPid.set(process.pid, process)
  }

  get(pid: number): OwnedProcess | null {
    return this.byPid.get(pid) ?? null
  }

  has(pid: number): boolean {
    return this.byPid.has(pid)
  }

  /**
   * Drops a process. When `expected` is given, only that exact record is
   * dropped, so a late exit event of an old process can never remove a newer
   * one that happened to get the same pid.
   */
  remove(pid: number, expected?: OwnedProcess): boolean {
    const current = this.byPid.get(pid)
    if (current === undefined) return false
    if (expected !== undefined && current !== expected) return false
    return this.byPid.delete(pid)
  }

  /** Running owned processes, oldest first. */
  list(): OwnedProcess[] {
    return [...this.byPid.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt))
  }
}

export interface CommandRuntime {
  spawn: CommandSpawn
  killTree: KillTree
  /** Waited for a keepRunning command before the step reports stillRunning. */
  settleMs: number
  /** Waited for a command meant to finish (keepRunning false). */
  finishMs: number
  registry: OwnedProcesses
}

function realSpawn(command: string, args: string[], options: CommandSpawnOptions): CommandChild {
  return spawn(command, args, options) as unknown as CommandChild
}

/** taskkill /PID <pid> /T /F is the only tool that takes down a whole tree (ADR 0012). */
export const realKillTree: KillTree = (pid) =>
  new Promise<void>((resolve) => {
    try {
      const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore'
      })
      killer.on('error', () => resolve())
      killer.on('exit', () => resolve())
    } catch {
      resolve()
    }
  })

/** The registry of the running app, shared by the Launch engine and commands:*. */
export const ownedProcesses = new OwnedProcesses()

export const DEFAULT_COMMAND_RUNTIME: CommandRuntime = {
  spawn: realSpawn,
  killTree: realKillTree,
  settleMs: COMMAND_SETTLE_MS,
  finishMs: COMMAND_FINISH_MS,
  registry: ownedProcesses
}

/** The shell and its arguments for one Command (ADR 0003). */
export function shellCommand(configuration: CommandConfiguration): {
  command: string
  args: string[]
} {
  if (configuration.shell === 'powershell') {
    return {
      command: 'powershell.exe',
      args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', configuration.script]
    }
  }
  return { command: 'cmd.exe', args: ['/d', '/s', '/c', configuration.script] }
}

export interface CommandOptions {
  /** Position of this step inside a Launch; 0 for a solo test launch. */
  stepIndex?: number
  /** Overrides of the real spawn, taskkill, settle window and registry. */
  runtime?: Partial<CommandRuntime>
  /**
   * Aborted when the user cancels the Launch (P7). A Command that is still
   * being waited for settles at once: a long one (keepRunning true) is left
   * alone and reported stillRunning, a short one is killed with its tree and
   * reported cancelled. A Launch with no signal never reports cancelled.
   */
  signal?: AbortSignal
}

function errorCode(error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return 'SPAWN_FAILED'
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message !== '') return error.message
  return 'The command could not be started.'
}

function withOutput(message: string, output: string): string {
  const text = output.replace(/\s+/g, ' ').trim()
  return text === '' ? message : `${message} ${text}`
}

/**
 * Starts one Command item through its shell and reports what happened.
 *
 *   exits 0 inside the window       -> opened (message carries the output)
 *   exits non-zero inside the window -> failed (EXIT_CODE)
 *   spawn error                     -> failed (the error's code, e.g. ENOENT)
 *   still running after the window  -> stillRunning, listed as an Owned process
 *   outlives its timeoutMs          -> killed with its tree, failed (TIMED_OUT)
 *
 * With a timeoutMs the step waits for the finish or the timeout. Without one
 * it waits COMMAND_SETTLE_MS for a keepRunning command and COMMAND_FINISH_MS
 * for one meant to finish, then reports stillRunning; the process stays owned
 * either way.
 * Never rejects: every problem becomes a failed StepResult.
 */
export async function startCommand(
  item: WorkspaceItem,
  options: CommandOptions = {}
): Promise<StepResult> {
  const stepIndex = options.stepIndex ?? 0
  const runtime: CommandRuntime = { ...DEFAULT_COMMAND_RUNTIME, ...options.runtime }

  const fail = (code: string, message: string): StepResult => ({
    stepIndex,
    itemId: item.id,
    itemType: 'command',
    name: item.name,
    state: 'failed',
    message,
    error: { code, message }
  })

  const parsed = commandConfigurationSchema.safeParse(item.configuration)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return fail('INVALID_CONFIGURATION', issue?.message ?? 'The command settings are invalid.')
  }
  const configuration = parsed.data

  const { command, args } = shellCommand(configuration)
  const cwd = configuration.workingDirectory === '' ? undefined : configuration.workingDirectory
  const stdio: CommandSpawnOptions['stdio'] = configuration.keepRunning
    ? 'ignore'
    : ['ignore', 'pipe', 'pipe']

  let child: CommandChild
  try {
    child = runtime.spawn(command, args, {
      cwd,
      windowsHide: true,
      detached: configuration.keepRunning,
      stdio
    })
  } catch (error) {
    return fail(errorCode(error), errorMessage(error))
  }

  // Detached + unref: the process survives Aureon exiting (ADR 0012).
  if (configuration.keepRunning) child.unref()

  const pid = child.pid
  const owned: OwnedProcess | null =
    pid === undefined
      ? null
      : {
          pid,
          itemId: item.id,
          name: item.name,
          cwd: cwd ?? '',
          startedAt: new Date().toISOString(),
          keepRunning: configuration.keepRunning
        }
  if (owned !== null) runtime.registry.add(owned)
  const dropFromRegistry = (): void => {
    if (owned !== null) runtime.registry.remove(owned.pid, owned)
  }

  let output = ''
  const capture = (chunk: unknown): void => {
    output = `${output}${String(chunk)}`.slice(-OUTPUT_LIMIT)
  }
  child.stdout?.on('data', capture)
  child.stderr?.on('data', capture)

  return await new Promise<StepResult>((resolve) => {
    let settled = false
    let settleTimer: ReturnType<typeof setTimeout> | null = null
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null

    const result = (state: StepResult['state'], message: string): StepResult => {
      const step: StepResult = {
        stepIndex,
        itemId: item.id,
        itemType: 'command',
        name: item.name,
        state,
        message
      }
      if (pid !== undefined) step.pid = pid
      return step
    }

    const detachAbort = (): void => {
      options.signal?.removeEventListener('abort', onAbort)
    }

    const finish = (step: StepResult): void => {
      if (settled) return
      settled = true
      detachAbort()
      if (settleTimer !== null) clearTimeout(settleTimer)
      if (timeoutTimer !== null) clearTimeout(timeoutTimer)
      resolve(step)
    }

    /**
     * The Launch was cancelled while this Command was being waited for
     * (P7). A long Command (keepRunning true) is left to run and reported
     * stillRunning; a short one is killed with its tree and reported
     * cancelled. The step settles at once either way, so a cancel never
     * waits out the finish window.
     */
    function onAbort(): void {
      if (settled) return
      settled = true
      detachAbort()
      if (settleTimer !== null) clearTimeout(settleTimer)
      if (timeoutTimer !== null) clearTimeout(timeoutTimer)
      if (configuration.keepRunning) {
        resolve(result('stillRunning', STILL_RUNNING_MESSAGE))
        return
      }
      dropFromRegistry()
      const done = (): void => resolve(result('cancelled', CANCELLED_COMMAND_MESSAGE))
      if (pid === undefined) done()
      else void runtime.killTree(pid).catch(() => {}).then(done)
    }

    child.on('error', (error) => {
      dropFromRegistry()
      finish(fail(error.code ?? 'SPAWN_FAILED', errorMessage(error)))
    })

    child.on('exit', (code) => {
      dropFromRegistry()
      if (code === 0) {
        finish(result('opened', withOutput('Finished with exit code 0.', output)))
      } else {
        finish(fail('EXIT_CODE', withOutput(`Exited with code ${code ?? 'null'}.`, output)))
      }
    })

    if (configuration.timeoutMs !== null) {
      const limit = configuration.timeoutMs
      timeoutTimer = setTimeout(() => {
        // The timeout is the outcome of this step: claim it before the kill so
        // the exit event that follows cannot report an exit code instead.
        if (settled) return
        settled = true
        detachAbort()
        dropFromRegistry()
        const message = `Timed out after ${limit} ms.`
        const done = (): void => resolve(fail('TIMED_OUT', message))
        if (pid === undefined) done()
        else void runtime.killTree(pid).catch(() => {}).then(done)
      }, limit)
    } else {
      const windowMs = configuration.keepRunning ? runtime.settleMs : runtime.finishMs
      settleTimer = setTimeout(() => {
        const message = configuration.keepRunning
          ? STILL_RUNNING_MESSAGE
          : 'Still running — it stops when Aureon exits.'
        finish(result('stillRunning', message))
      }, windowMs)
    }

    // Wired last so a signal that is already aborted still finds the timers
    // and listeners above in place.
    if (options.signal !== undefined) {
      if (options.signal.aborted) {
        onAbort()
      } else {
        options.signal.addEventListener('abort', onAbort, { once: true })
      }
    }
  })
}

/**
 * Stops one Owned process tree. Returns false when the pid is not in the
 * registry (a foreign process or one that already exited); in that case
 * nothing is killed.
 */
export async function stopOwnedProcess(
  pid: number,
  runtime: Partial<CommandRuntime> = {}
): Promise<boolean> {
  const merged: CommandRuntime = { ...DEFAULT_COMMAND_RUNTIME, ...runtime }
  if (!merged.registry.has(pid)) return false
  try {
    await merged.killTree(pid)
  } catch {
    // taskkill failing means the process is already gone.
  }
  merged.registry.remove(pid)
  return true
}
