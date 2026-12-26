/**
 * The single-item steps of a Launch: an Application, a Folder and a Website.
 *
 * An Application step checks the executable exists, starts it detached (so it
 * outlives Aureon, ADR 0012), then watches it for a short settle window: a
 * spawn error or a non-zero exit inside the window is a failure; still
 * running after the window, or an exit with code 0, is `opened`.
 *
 * A Folder step checks the path is a folder and hands it to File Explorer
 * (shell.openPath). A Website step validates the URL again and hands it to
 * the default browser (shell.openExternal) or, when the item names Chrome or
 * Edge and that browser is installed, starts that browser with the URL.
 *
 * The spawn, shell and lookup calls are injected so tests can drive every
 * outcome with a fake.
 */

import { spawn } from 'node:child_process'
import {
  applicationConfigurationSchema,
  folderConfigurationSchema,
  websiteConfigurationSchema
} from '@shared/schemas'
import type { StepResult, WorkspaceItem } from '@shared/types'
import { findBrowserExecutable } from '../security/browsers'
import { statPathKind, type StatKind } from '../security/itemPaths'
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
  /** Classifies a folder path on disk without throwing. */
  statKind: StatKind
  /** Like Electron's shell.openPath: '' on success, else the error text. */
  openPath: (path: string) => Promise<string>
  /** Like Electron's shell.openExternal; rejects when the URL cannot open. */
  openExternal: (url: string) => Promise<void>
  /** The installed Chrome or Edge executable, or null when it is absent. */
  findBrowser: (browser: 'chrome' | 'edge') => Promise<string | null>
}

function realSpawn(
  command: string,
  args: string[],
  options: ApplicationSpawnOptions
): SpawnedChild {
  return spawn(command, args, options)
}

/**
 * Electron's shell is loaded only when the real step runs, so unit tests can
 * import this module without Electron.
 */
async function realOpenPath(path: string): Promise<string> {
  const { shell } = await import('electron')
  return shell.openPath(path)
}

async function realOpenExternal(url: string): Promise<void> {
  const { shell } = await import('electron')
  await shell.openExternal(url)
}

export const DEFAULT_STEP_DEPS: StepDeps = {
  spawn: realSpawn,
  resolveExecutable: (exePath) => resolveExecutable(exePath),
  settleMs: APPLICATION_SETTLE_MS,
  statKind: statPathKind,
  openPath: realOpenPath,
  openExternal: realOpenExternal,
  findBrowser: (browser) => findBrowserExecutable(browser)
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

/**
 * Opens one Folder item in File Explorer and reports what happened.
 * Never rejects: every problem becomes a failed StepResult.
 */
export async function launchFolder(
  item: WorkspaceItem,
  options: StepOptions = {}
): Promise<StepResult> {
  const stepIndex = options.stepIndex ?? 0
  const deps: StepDeps = { ...DEFAULT_STEP_DEPS, ...options.deps }

  const parsed = folderConfigurationSchema.safeParse(item.configuration)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return failed(
      item,
      stepIndex,
      'INVALID_CONFIGURATION',
      issue?.message ?? 'The folder settings are invalid.'
    )
  }
  const { path } = parsed.data

  let kind: 'file' | 'directory' | 'missing'
  try {
    kind = await deps.statKind(path)
  } catch {
    kind = 'missing'
  }
  if (kind === 'missing') {
    return failed(item, stepIndex, 'ENOENT', `Folder not found: ${path}`)
  }
  if (kind === 'file') {
    return failed(item, stepIndex, 'ENOTDIR', `Path is not a folder: ${path}`)
  }

  try {
    const message = await deps.openPath(path)
    if (message !== '') {
      return failed(item, stepIndex, 'OPEN_FAILED', message)
    }
  } catch (error) {
    return failed(item, stepIndex, errorCode(error), errorMessage(error))
  }

  return { ...baseResult(item, stepIndex), state: 'opened', message: 'Opened in File Explorer.' }
}

function browserLabel(browser: 'chrome' | 'edge'): string {
  return browser === 'chrome' ? 'Chrome' : 'Microsoft Edge'
}

/**
 * Opens one Website item. The URL is validated again here (http/https only)
 * because a Step never trusts stored JSON. A named browser is used only when
 * its executable is found; otherwise the URL goes to the default browser.
 * Never rejects: every problem becomes a failed StepResult.
 */
export async function launchWebsite(
  item: WorkspaceItem,
  options: StepOptions = {}
): Promise<StepResult> {
  const stepIndex = options.stepIndex ?? 0
  const deps: StepDeps = { ...DEFAULT_STEP_DEPS, ...options.deps }

  const parsed = websiteConfigurationSchema.safeParse(item.configuration)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return failed(
      item,
      stepIndex,
      'INVALID_CONFIGURATION',
      issue?.message ?? 'The website settings are invalid.'
    )
  }
  const { url, browser } = parsed.data

  if (browser !== 'default') {
    let browserExe: string | null = null
    try {
      browserExe = await deps.findBrowser(browser)
    } catch {
      browserExe = null
    }

    if (browserExe !== null) {
      const label = browserLabel(browser)
      let child: SpawnedChild
      try {
        child = deps.spawn(browserExe, [url], { detached: true, stdio: 'ignore' })
      } catch (error) {
        return failed(item, stepIndex, errorCode(error), errorMessage(error))
      }
      child.unref()
      return await settleApplication(child, item, stepIndex, deps.settleMs, {
        running: `Opened in ${label}.`,
        exited: `Opened in ${label}.`
      })
    }
  }

  try {
    await deps.openExternal(url)
  } catch (error) {
    return failed(item, stepIndex, 'OPEN_FAILED', errorMessage(error))
  }

  const message =
    browser === 'default'
      ? 'Opened in the default browser.'
      : `${browserLabel(browser)} was not found, so the default browser opened the page.`
  return { ...baseResult(item, stepIndex), state: 'opened', message }
}

interface SettleMessages {
  /** Message when the child is still running after the settle window. */
  running: string
  /** Message when the child exited with code 0 inside the window. */
  exited: string
}

const APPLICATION_SETTLE_MESSAGES: SettleMessages = {
  running: 'Started.',
  exited: 'Started and exited with code 0.'
}

function settleApplication(
  child: SpawnedChild,
  item: WorkspaceItem,
  stepIndex: number,
  settleMs: number,
  messages: SettleMessages = APPLICATION_SETTLE_MESSAGES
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
      finish(opened(item, stepIndex, child.pid, messages.running))
    }, settleMs)

    child.on('error', (error) => {
      finish(failed(item, stepIndex, error.code ?? 'SPAWN_FAILED', errorMessage(error)))
    })

    child.on('exit', (code) => {
      if (code === 0) {
        finish(opened(item, stepIndex, child.pid, messages.exited))
      } else {
        finish(failed(item, stepIndex, 'EXIT_CODE', `The application exited with code ${code ?? 'null'}.`))
      }
    })
  })
}
