import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import type {
  CommandConfiguration,
  LaunchProgressEvent,
  StepResult,
  WorkspaceItem
} from '@shared/types'
import { ApprovalBroker } from '../../src/main/engine/approval'
import {
  CANCELLED_BEFORE_START,
  CANCELLED_WHILE_AWAITING,
  buildLaunchResult,
  recordStep,
  resultFromRecord,
  retryStep,
  runLaunch,
  skipFailedStep,
  stopShortCommands,
  summarizeSteps
} from '../../src/main/engine/engine'
import { buildPlan } from '../../src/main/engine/plan'
import {
  CANCELLED_COMMAND_MESSAGE,
  OwnedProcesses,
  type CommandChild,
  type CommandRuntime,
  type CommandSpawn
} from '../../src/main/engine/processes'
import { LaunchRecords } from '../../src/main/engine/records'
import type {
  ApplicationSpawn,
  ApplicationSpawnOptions,
  SpawnedChild,
  StepDeps
} from '../../src/main/engine/steps'
import type { PathKind } from '../../src/main/security/itemPaths'

// ---------------------------------------------------------------------------
// Fakes: a child process, the step dependencies and the command runtime
// ---------------------------------------------------------------------------

class FakeChild extends EventEmitter {
  pid?: number
  constructor(pid = 777) {
    super()
    this.pid = pid
  }
  unref(): void {}
}

class FakeCommandChild extends EventEmitter {
  pid?: number
  constructor(pid = 4321) {
    super()
    this.pid = pid
  }
  unref(): void {}
}

interface StepEnv {
  deps: Partial<StepDeps>
  /** Applications spawned, in order. */
  spawned: string[]
  /** Folders handed to shell.openPath, in order. */
  openedFolders: string[]
  /** URLs handed to shell.openExternal, in order. */
  openedUrls: string[]
  /** Every side effect in the order it happened, with its time. */
  log: Array<{ kind: string; at: number }>
}

/** Fakes behind launchApplication / launchFolder / launchWebsite. */
function stepEnv(options: { settleMs?: number; onOpenPath?: (path: string) => void } = {}): StepEnv {
  const log: Array<{ kind: string; at: number }> = []
  const spawned: string[] = []
  const openedFolders: string[] = []
  const openedUrls: string[] = []

  const spawn: ApplicationSpawn = (command: string, _args, _options: ApplicationSpawnOptions) => {
    spawned.push(command)
    log.push({ kind: `app:${command}`, at: Date.now() })
    return new FakeChild() as unknown as SpawnedChild
  }

  const deps: Partial<StepDeps> = {
    spawn,
    resolveExecutable: async (exePath: string) =>
      exePath.includes('missing')
        ? ({ ok: false, code: 'ENOENT', message: `Executable not found: ${exePath}` } as const)
        : ({ ok: true, exePath, viaWhere: false } as const),
    settleMs: options.settleMs ?? 10,
    statKind: async (path: string): Promise<PathKind> =>
      path.includes('missing-folder') ? 'missing' : 'directory',
    openPath: async (path: string) => {
      openedFolders.push(path)
      log.push({ kind: `folder:${path}`, at: Date.now() })
      options.onOpenPath?.(path)
      return ''
    },
    openExternal: async (url: string) => {
      openedUrls.push(url)
      log.push({ kind: `site:${url}`, at: Date.now() })
    },
    findBrowser: async () => null
  }

  return { deps, spawned, openedFolders, openedUrls, log }
}

interface CommandEnv {
  runtime: Partial<CommandRuntime>
  spawn: ReturnType<typeof vi.fn<CommandSpawn>>
  killTree: ReturnType<typeof vi.fn<(pid: number) => Promise<void>>>
  registry: OwnedProcesses
  /** One child per spawn; the test decides when (if ever) it exits. */
  children: FakeCommandChild[]
}

/** Fakes behind startCommand, so no test starts a shell or kills a process. */
function commandEnv(options: { settleMs?: number; finishMs?: number } = {}): CommandEnv {
  const registry = new OwnedProcesses()
  const children: FakeCommandChild[] = []
  const spawn = vi.fn<CommandSpawn>(() => {
    const child = new FakeCommandChild(4000 + children.length)
    children.push(child)
    return child as unknown as CommandChild
  })
  const killTree = vi.fn<(pid: number) => Promise<void>>(async () => {})
  const runtime: Partial<CommandRuntime> = {
    spawn,
    killTree,
    registry,
    settleMs: options.settleMs ?? 10,
    finishMs: options.finishMs ?? 10
  }
  return { runtime, spawn, killTree, registry, children }
}

// ---------------------------------------------------------------------------
// Item builders
// ---------------------------------------------------------------------------

function makeItem(
  partial: Partial<WorkspaceItem> & Pick<WorkspaceItem, 'id' | 'itemType' | 'name' | 'configuration'>
): WorkspaceItem {
  return {
    workspaceId: 'ws-1',
    sortOrder: 0,
    enabled: true,
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z',
    ...partial
  }
}

function app(
  id: string,
  exePath: string,
  options: { sortOrder?: number; delayMs?: number; enabled?: boolean } = {}
): WorkspaceItem {
  return makeItem({
    id,
    itemType: 'application',
    name: `App ${id}`,
    configuration: { exePath, args: [], workingDir: '', delayMs: options.delayMs ?? 0 },
    sortOrder: options.sortOrder ?? 0,
    enabled: options.enabled ?? true
  })
}

function folder(
  id: string,
  path: string,
  options: { sortOrder?: number; enabled?: boolean } = {}
): WorkspaceItem {
  return makeItem({
    id,
    itemType: 'folder',
    name: `Folder ${id}`,
    configuration: { path, description: '' },
    sortOrder: options.sortOrder ?? 0,
    enabled: options.enabled ?? true
  })
}

function website(
  id: string,
  url: string,
  options: { sortOrder?: number; enabled?: boolean } = {}
): WorkspaceItem {
  return makeItem({
    id,
    itemType: 'website',
    name: `Site ${id}`,
    configuration: { url, browser: 'default' },
    sortOrder: options.sortOrder ?? 0,
    enabled: options.enabled ?? true
  })
}

function commandItem(
  id: string,
  configuration: Partial<CommandConfiguration> = {},
  options: { sortOrder?: number; enabled?: boolean } = {}
): WorkspaceItem {
  return makeItem({
    id,
    itemType: 'command',
    name: `Command ${id}`,
    configuration: {
      shell: 'cmd',
      script: 'npm run dev',
      workingDirectory: 'C:/proj',
      autoRun: false,
      keepRunning: true,
      timeoutMs: null,
      ...configuration
    },
    sortOrder: options.sortOrder ?? 0,
    enabled: options.enabled ?? true
  })
}

/** Spins until `check` is true, so a test can act while a Launch is running. */
async function until(check: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 600; attempt += 1) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 2))
  }
  throw new Error('The Launch never reached the expected state.')
}

// ---------------------------------------------------------------------------
// The result: counts and status
// ---------------------------------------------------------------------------

describe('summarizeSteps', () => {
  const step = (state: 'opened' | 'failed' | 'skipped' | 'stillRunning' | 'cancelled') => ({
    stepIndex: 0,
    itemId: 'i',
    itemType: 'application' as const,
    name: 'App',
    state
  })

  it('says completed only when nothing failed or was skipped', () => {
    expect(summarizeSteps([step('opened'), step('opened')])).toEqual({
      counts: { opened: 2, failed: 0, skipped: 0, stillRunning: 0 },
      status: 'completed'
    })
    expect(summarizeSteps([]).status).toBe('completed')
  })

  it('says failed when nothing opened', () => {
    const summary = summarizeSteps([step('failed')])
    expect(summary.status).toBe('failed')
    expect(summary.counts.failed).toBe(1)
  })

  it('says partially-completed when something opened and something failed', () => {
    expect(summarizeSteps([step('opened'), step('failed')]).status).toBe('partially-completed')
  })

  it('says cancelled when any step was cancelled', () => {
    expect(summarizeSteps([step('opened'), step('cancelled')]).status).toBe('cancelled')
  })

  it('never calls a part-done launch completed', () => {
    expect(summarizeSteps([step('opened'), step('skipped')]).status).toBe('partially-completed')
    expect(summarizeSteps([step('opened'), step('failed'), step('stillRunning')]).status).toBe(
      'partially-completed'
    )
  })

  it('builds a result with the duration', () => {
    const built = buildLaunchResult('launch-3', [], 12)
    expect(built.status).toBe('completed')
    expect(built.durationMs).toBe(12)
    expect(built.counts.opened).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Sequential and parallel
// ---------------------------------------------------------------------------

describe('runLaunch: sequential', () => {
  it('runs applications, folders and websites in configured order and reports every step', async () => {
    const env = stepEnv()
    const progress: LaunchProgressEvent[] = []
    const steps = buildPlan([
      website('w', 'https://github.com', { sortOrder: 2 }),
      app('a', 'C:/good/app.exe', { sortOrder: 0 }),
      folder('f', 'C:/Windows', { sortOrder: 1 }),
      app('off', 'C:/good/off.exe', { sortOrder: 3, enabled: false })
    ])

    const result = await runLaunch({
      launchId: 'launch-1',
      steps,
      deps: env.deps,
      onProgress: (event) => progress.push(event)
    })

    expect(env.log.map((entry) => entry.kind)).toEqual([
      'app:C:/good/app.exe',
      'folder:C:/Windows',
      'site:https://github.com'
    ])
    expect(result.steps.map((step) => [step.stepIndex, step.itemId, step.state])).toEqual([
      [0, 'a', 'opened'],
      [1, 'f', 'opened'],
      [2, 'w', 'opened']
    ])
    expect(result.counts).toEqual({ opened: 3, failed: 0, skipped: 0, stillRunning: 0 })
    expect(result.status).toBe('completed')
    expect(progress.map((event) => `${event.stepIndex}:${event.state}`)).toEqual([
      '0:running',
      '0:opened',
      '1:running',
      '1:opened',
      '2:running',
      '2:opened'
    ])
  })

  it('reports one missing exe among three as partially completed and keeps the error', async () => {
    const env = stepEnv()
    const steps = buildPlan([
      app('a', 'C:/good/app.exe', { sortOrder: 0 }),
      app('b', 'C:/missing/app.exe', { sortOrder: 1 }),
      folder('f', 'C:/Windows', { sortOrder: 2 })
    ])

    const result = await runLaunch({ launchId: 'launch-2', steps, deps: env.deps })

    expect(result.status).toBe('partially-completed')
    expect(result.counts).toEqual({ opened: 2, failed: 1, skipped: 0, stillRunning: 0 })
    expect(result.steps[1]).toMatchObject({
      stepIndex: 1,
      itemId: 'b',
      state: 'failed',
      error: { code: 'ENOENT', message: 'Executable not found: C:/missing/app.exe' }
    })
    // The failure did not stop the Launch: the folder still opened.
    expect(env.openedFolders).toEqual(['C:/Windows'])
  })

  it('runs a failed folder beside an opened application and continues', async () => {
    const env = stepEnv()
    const steps = buildPlan([
      folder('f', 'C:/missing-folder', { sortOrder: 0 }),
      website('w', 'https://github.com', { sortOrder: 1 })
    ])

    const result = await runLaunch({ launchId: 'launch-3', steps, deps: env.deps })

    expect(result.steps.map((step) => step.state)).toEqual(['failed', 'opened'])
    expect(result.steps[0]?.error?.code).toBe('ENOENT')
    expect(result.status).toBe('partially-completed')
    expect(env.openedUrls).toEqual(['https://github.com'])
  })

  it('waits out an application delayMs before it starts', async () => {
    const env = stepEnv()
    const order: string[] = []
    const steps = buildPlan([
      app('fast', 'C:/good/fast.exe', { sortOrder: 0 }),
      app('slow', 'C:/good/slow.exe', { sortOrder: 1, delayMs: 250 })
    ])

    const result = await runLaunch({
      launchId: 'launch-4',
      steps,
      deps: {
        ...env.deps,
        spawn: (command, args, options) => {
          order.push(`spawn:${command}`)
          return (env.deps.spawn as ApplicationSpawn)(command, args, options)
        }
      },
      sleep: async (ms) => {
        order.push(`sleep:${ms}`)
      }
    })

    expect(order).toEqual([
      'spawn:C:/good/fast.exe',
      'sleep:250',
      'spawn:C:/good/slow.exe'
    ])
    expect(result.status).toBe('completed')
  })

  it('runs Commands last even when they were configured first', async () => {
    const env = stepEnv()
    const commands = commandEnv()
    const steps = buildPlan([
      commandItem('c', { autoRun: true, keepRunning: true }, { sortOrder: 0 }),
      app('a', 'C:/good/app.exe', { sortOrder: 1 })
    ])

    const result = await runLaunch({
      launchId: 'launch-5',
      steps,
      deps: env.deps,
      command: commands.runtime
    })

    expect(result.steps.map((step) => step.itemId)).toEqual(['a', 'c'])
    expect(result.steps.map((step) => step.state)).toEqual(['opened', 'stillRunning'])
    expect(env.spawned).toEqual(['C:/good/app.exe'])
    expect(commands.spawn).toHaveBeenCalledTimes(1)
  })
})

describe('runLaunch: parallel', () => {
  it('starts the independent steps within a moment of each other and runs Commands after', async () => {
    const env = stepEnv({ settleMs: 40 })
    const commands = commandEnv()
    const steps = buildPlan([
      app('a', 'C:/good/app.exe', { sortOrder: 0 }),
      folder('f', 'C:/Windows', { sortOrder: 1 }),
      website('w', 'https://github.com', { sortOrder: 2 }),
      commandItem('c', { autoRun: true, keepRunning: true }, { sortOrder: 3 })
    ])

    const result = await runLaunch({
      launchId: 'par-1',
      steps,
      mode: 'parallel',
      deps: env.deps,
      command: commands.runtime
    })

    const independent = env.log.filter((entry) => entry.kind !== 'command')
    expect(independent).toHaveLength(3)
    const starts = independent.map((entry) => entry.at)
    // The three start together: the whole spread is far below the ~1 s the
    // acceptance check asks for, even though the application settles for 40 ms.
    expect(Math.max(...starts) - Math.min(...starts)).toBeLessThan(200)
    expect(result.steps.map((step) => step.itemId)).toEqual(['a', 'f', 'w', 'c'])
    expect(result.counts).toEqual({ opened: 3, failed: 0, skipped: 0, stillRunning: 1 })
    expect(result.status).toBe('completed')
    expect(commands.spawn).toHaveBeenCalledTimes(1)
  })

  it('keeps going when one parallel step fails', async () => {
    const env = stepEnv()
    const steps = buildPlan([
      app('a', 'C:/missing/app.exe', { sortOrder: 0 }),
      website('w', 'https://github.com', { sortOrder: 1 })
    ])

    const result = await runLaunch({ launchId: 'par-2', steps, mode: 'parallel', deps: env.deps })

    expect(result.steps.map((step) => step.state)).toEqual(['failed', 'opened'])
    expect(result.status).toBe('partially-completed')
    expect(env.openedUrls).toEqual(['https://github.com'])
  })
})

// ---------------------------------------------------------------------------
// Cancel
// ---------------------------------------------------------------------------

describe('launch:cancel semantics', () => {
  it('stops the steps that have not started and reports them cancelled', async () => {
    const controller = new AbortController()
    const env = stepEnv({
      onOpenPath: () => {
        controller.abort()
      }
    })
    const progress: LaunchProgressEvent[] = []
    const record = new LaunchRecords().start('cancel-1', 'ws-1')
    const steps = buildPlan([
      folder('f', 'C:/Windows', { sortOrder: 0 }),
      app('a', 'C:/good/app.exe', { sortOrder: 1 }),
      website('w', 'https://github.com', { sortOrder: 2 })
    ])

    const result = await runLaunch({
      launchId: 'cancel-1',
      steps,
      record,
      signal: controller.signal,
      deps: env.deps,
      onProgress: (event) => progress.push(event)
    })

    expect(result.steps.map((step) => step.state)).toEqual(['opened', 'cancelled', 'cancelled'])
    expect(result.steps[1]?.message).toBe(CANCELLED_BEFORE_START)
    expect(result.counts).toEqual({ opened: 1, failed: 0, skipped: 0, stillRunning: 0 })
    expect(result.status).toBe('cancelled')
    expect(env.spawned).toEqual([])
    expect(env.openedUrls).toEqual([])
    expect(progress.map((event) => `${event.stepIndex}:${event.state}`)).toEqual([
      '0:running',
      '0:opened',
      '1:cancelled',
      '2:cancelled'
    ])
    expect(record.status).toBe('cancelled')
    expect(record.steps.map((step) => step.state)).toEqual(['opened', 'cancelled', 'cancelled'])
  })

  it('leaves a long Command running and stops a short one still being waited for', async () => {
    const commands = commandEnv({ settleMs: 10, finishMs: 5000 })
    const controller = new AbortController()
    const steps = buildPlan([
      commandItem('long', { autoRun: true, keepRunning: true }, { sortOrder: 0 }),
      commandItem('short', { autoRun: true, keepRunning: false }, { sortOrder: 1 })
    ])

    const startedAt = Date.now()
    const running = runLaunch({
      launchId: 'cancel-2',
      steps,
      signal: controller.signal,
      command: commands.runtime
    })

    // The long Command has settled as stillRunning; the short one is waiting
    // out its finish window.
    await until(() => commands.children.length === 2)
    controller.abort()
    const result = await running
    const elapsed = Date.now() - startedAt

    expect(elapsed).toBeLessThan(1000)
    expect(result.steps.map((step) => step.state)).toEqual(['stillRunning', 'cancelled'])
    expect(result.steps[1]?.message).toBe(CANCELLED_COMMAND_MESSAGE)
    expect(result.counts).toEqual({ opened: 0, failed: 0, skipped: 0, stillRunning: 1 })
    expect(result.status).toBe('cancelled')

    // Only the short Command was killed; the long one is still owned.
    expect(commands.killTree).toHaveBeenCalledTimes(1)
    expect(commands.killTree).toHaveBeenCalledWith(4001)
    expect(commands.registry.has(4000)).toBe(true)
    expect(commands.registry.has(4001)).toBe(false)
  })

  it('settles a long Command at once when the Launch is cancelled during its settle window', async () => {
    const commands = commandEnv({ settleMs: 5000 })
    const controller = new AbortController()
    const steps = buildPlan([commandItem('long', { autoRun: true, keepRunning: true })])

    const startedAt = Date.now()
    const running = runLaunch({
      launchId: 'cancel-3',
      steps,
      signal: controller.signal,
      command: commands.runtime
    })

    await until(() => commands.children.length === 1)
    controller.abort()
    const result = await running

    expect(Date.now() - startedAt).toBeLessThan(1000)
    expect(result.steps[0]?.state).toBe('stillRunning')
    expect(result.status).toBe('completed')
    expect(commands.killTree).not.toHaveBeenCalled()
  })

  it('cancels a Command that is waiting for approval instead of skipping it', async () => {
    const broker = new ApprovalBroker()
    const commands = commandEnv()
    const controller = new AbortController()
    const steps = buildPlan([commandItem('ask', { autoRun: false })])

    const running = runLaunch({
      launchId: 'cancel-4',
      steps,
      signal: controller.signal,
      approval: broker,
      command: commands.runtime
    })

    await until(() => broker.size() === 1)
    // What launch:cancel does: abort first, then wake the waiting step.
    controller.abort()
    expect(broker.deny('cancel-4')).toBe(1)
    const result = await running

    expect(commands.spawn).not.toHaveBeenCalled()
    expect(result.steps[0]?.state).toBe('cancelled')
    expect(result.steps[0]?.message).toBe(CANCELLED_WHILE_AWAITING)
    expect(result.status).toBe('cancelled')
  })

  it('stops the short Commands that had already settled as still running', async () => {
    const commands = commandEnv({ settleMs: 10, finishMs: 10 })
    const records = new LaunchRecords()
    const record = records.start('cancel-5', 'ws-1')
    const steps = buildPlan([
      commandItem('long', { autoRun: true, keepRunning: true }, { sortOrder: 0 }),
      commandItem('short', { autoRun: true, keepRunning: false }, { sortOrder: 1 })
    ])

    const result = await runLaunch({
      launchId: 'cancel-5',
      steps,
      record,
      command: commands.runtime
    })
    expect(result.steps.map((step) => step.state)).toEqual(['stillRunning', 'stillRunning'])
    expect(commands.registry.list()).toHaveLength(2)

    const stopped = await stopShortCommands(record, commands.runtime)

    expect(stopped).toEqual([1])
    expect(commands.killTree).toHaveBeenCalledTimes(1)
    expect(commands.killTree).toHaveBeenCalledWith(4001)
    expect(commands.registry.has(4000)).toBe(true)
    expect(commands.registry.has(4001)).toBe(false)

    const after = resultFromRecord(record)
    expect(after.steps.map((step) => step.state)).toEqual(['stillRunning', 'cancelled'])
    expect(after.steps[1]?.message).toBe(CANCELLED_COMMAND_MESSAGE)
    expect(after.status).toBe('cancelled')
  })
})

// ---------------------------------------------------------------------------
// Retry and Skip
// ---------------------------------------------------------------------------

describe('launch:retry and launch:skip', () => {
  it('skips a failed step, clears its error and recomputes the counts', async () => {
    const env = stepEnv()
    const record = new LaunchRecords().start('skip-1', 'ws-1')
    const steps = buildPlan([
      app('a', 'C:/missing/app.exe', { sortOrder: 0 }),
      folder('f', 'C:/Windows', { sortOrder: 1 })
    ])

    await runLaunch({ launchId: 'skip-1', steps, record, deps: env.deps })
    expect(record.status).toBe('partially-completed')

    // Only a failed step can be skipped.
    expect(skipFailedStep(record, 1)).toBe(false)
    expect(skipFailedStep(record, 9)).toBe(false)

    expect(skipFailedStep(record, 0)).toBe(true)
    const after = resultFromRecord(record)
    expect(after.steps[0]?.state).toBe('skipped')
    expect(after.steps[0]?.error).toBeUndefined()
    expect(after.counts).toEqual({ opened: 1, failed: 0, skipped: 1, stillRunning: 0 })
    // One step opened, one was skipped: still not a complete Launch.
    expect(after.status).toBe('partially-completed')
  })

  it('retries one failed step and replaces its result instead of adding one', async () => {
    const env = stepEnv()
    let attempts = 0
    const deps: Partial<StepDeps> = {
      ...env.deps,
      resolveExecutable: async (exePath: string) => {
        attempts += 1
        return attempts === 1
          ? ({ ok: false, code: 'ENOENT', message: `Executable not found: ${exePath}` } as const)
          : ({ ok: true, exePath, viaWhere: false } as const)
      }
    }
    const record = new LaunchRecords().start('retry-1', 'ws-1')
    const steps = buildPlan([
      app('a', 'C:/good/app.exe', { sortOrder: 0 }),
      folder('f', 'C:/Windows', { sortOrder: 1 })
    ])

    const first = await runLaunch({ launchId: 'retry-1', steps, record, deps })
    expect(first.status).toBe('partially-completed')
    expect(first.steps[0]?.state).toBe('failed')

    const progress: LaunchProgressEvent[] = []
    const step = steps[0]
    if (step === undefined) throw new Error('The plan has no first step.')
    const retried = await retryStep({
      launchId: 'retry-1',
      step,
      record,
      deps,
      onProgress: (event) => progress.push(event)
    })

    expect(retried.status).toBe('completed')
    expect(retried.counts).toEqual({ opened: 2, failed: 0, skipped: 0, stillRunning: 0 })
    expect(retried.steps).toHaveLength(2)
    expect(retried.steps[0]?.state).toBe('opened')
    expect(retried.steps[0]?.error).toBeUndefined()
    expect(retried.durationMs).toBe(first.durationMs)
    expect(progress.map((event) => `${event.stepIndex}:${event.state}`)).toEqual([
      '0:running',
      '0:opened'
    ])
    expect(record.status).toBe('completed')
    expect(env.spawned).toEqual(['C:/good/app.exe'])
  })

  it('keeps the steps of a record in stepIndex order', () => {
    const record = new LaunchRecords().start('order-1', 'ws-1')
    const step = (stepIndex: number, state: StepResult['state']): StepResult => ({
      stepIndex,
      itemId: `i-${stepIndex}`,
      itemType: 'application',
      name: `App ${stepIndex}`,
      state
    })

    recordStep(record, step(2, 'opened'))
    recordStep(record, step(0, 'opened'))
    recordStep(record, step(1, 'failed'))
    recordStep(record, step(1, 'opened'))

    expect(record.steps.map((entry) => [entry.stepIndex, entry.state])).toEqual([
      [0, 'opened'],
      [1, 'opened'],
      [2, 'opened']
    ])
  })
})

// ---------------------------------------------------------------------------
// Commands in a Launch (P6)
// ---------------------------------------------------------------------------

describe('commands in a Launch', () => {
  it('announces an unapproved command with its exact text and skips it when denied', async () => {
    const broker = new ApprovalBroker()
    const commands = commandEnv()
    const progress: LaunchProgressEvent[] = []

    const running = runLaunch({
      launchId: 'cmd-launch-1',
      steps: buildPlan([commandItem('cmd-1')]),
      approval: broker,
      command: commands.runtime,
      onProgress: (event) => progress.push(event)
    })

    await until(() => broker.size() === 1)
    expect(progress).toEqual([
      {
        launchId: 'cmd-launch-1',
        stepIndex: 0,
        state: 'awaiting',
        itemId: 'cmd-1',
        approval: {
          itemId: 'cmd-1',
          name: 'Command cmd-1',
          shell: 'cmd',
          script: 'npm run dev',
          workingDirectory: 'C:/proj'
        }
      }
    ])

    expect(broker.respond('cmd-launch-1', 0, 'deny')).toBe(true)
    const result = await running

    expect(commands.spawn).not.toHaveBeenCalled()
    expect(result.steps[0]?.state).toBe('skipped')
    expect(result.steps[0]?.message).toBe('Not approved — the command was not run.')
    expect(result.counts).toEqual({ opened: 0, failed: 0, skipped: 1, stillRunning: 0 })
    expect(result.status).toBe('failed')
  })

  it('runs the command after "allow" and reports "always" through onApproved', async () => {
    const broker = new ApprovalBroker()
    const commands = commandEnv()
    const approved: WorkspaceItem[] = []
    const progress: LaunchProgressEvent[] = []
    const steps = buildPlan([commandItem('cmd-1')])

    const running = runLaunch({
      launchId: 'cmd-launch-2',
      steps,
      approval: broker,
      command: commands.runtime,
      onApproved: (item) => approved.push(item),
      onProgress: (event) => progress.push(event)
    })

    await until(() => broker.size() === 1)
    expect(broker.respond('cmd-launch-2', 0, 'always')).toBe(true)
    const result = await running

    expect(commands.spawn).toHaveBeenCalledTimes(1)
    expect(approved.map((item) => item.id)).toEqual(['cmd-1'])
    expect(result.steps[0]?.state).toBe('stillRunning')
    expect(result.steps[0]?.pid).toBe(4000)
    expect(result.counts).toEqual({ opened: 0, failed: 0, skipped: 0, stillRunning: 1 })
    expect(result.status).toBe('completed')
    expect(progress.map((event) => event.state)).toEqual(['awaiting', 'running', 'stillRunning'])
    expect(commands.registry.has(4000)).toBe(true)
  })

  it('does not ask for a command the user already allowed and does not call onApproved', async () => {
    const broker = new ApprovalBroker()
    const commands = commandEnv()
    const approved: WorkspaceItem[] = []
    const progress: LaunchProgressEvent[] = []
    const steps = buildPlan([
      commandItem('cmd-1', {
        shell: 'powershell',
        script: 'Get-Date',
        workingDirectory: '',
        autoRun: true,
        keepRunning: true
      })
    ])

    const result = await runLaunch({
      launchId: 'cmd-launch-3',
      steps,
      approval: broker,
      command: commands.runtime,
      onApproved: (item) => approved.push(item),
      onProgress: (event) => progress.push(event)
    })

    expect(progress.map((event) => event.state)).toEqual(['running', 'stillRunning'])
    expect(approved).toEqual([])
    expect(commands.spawn).toHaveBeenCalledWith(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'Get-Date'],
      expect.objectContaining({ detached: true, stdio: 'ignore' })
    )
    expect(result.status).toBe('completed')
  })

  it('skips an unapproved command when the Launch has no approval broker', async () => {
    const commands = commandEnv()
    const result = await runLaunch({
      launchId: 'cmd-launch-4',
      steps: buildPlan([commandItem('cmd-1')]),
      command: commands.runtime
    })
    expect(commands.spawn).not.toHaveBeenCalled()
    expect(result.steps[0]?.state).toBe('skipped')
  })

  it('answers a second respond for the same step with false', async () => {
    const broker = new ApprovalBroker()
    const commands = commandEnv()
    const running = runLaunch({
      launchId: 'cmd-launch-5',
      steps: buildPlan([commandItem('cmd-1')]),
      approval: broker,
      command: commands.runtime
    })
    await until(() => broker.size() === 1)
    expect(broker.respond('cmd-launch-5', 0, 'allow')).toBe(true)
    expect(broker.respond('cmd-launch-5', 0, 'allow')).toBe(false)
    expect(broker.respond('cmd-launch-5', 9, 'allow')).toBe(false)
    await running
  })
})

describe('LaunchRecords', () => {
  it('records launches in the registry with their mode', () => {
    const records = new LaunchRecords()
    const record = records.start('l1', 'ws-1', 'parallel')
    expect(records.get('l1')).toBe(record)
    expect(record.mode).toBe('parallel')
    expect(record.running).toBe(true)
    expect(records.list()).toHaveLength(1)
    expect(records.remove('l1')).toBe(true)
    expect(records.get('l1')).toBeNull()
  })
})
