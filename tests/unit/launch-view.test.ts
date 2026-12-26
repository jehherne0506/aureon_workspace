/**
 * P8 unit: the Launch panel's view logic and the launch store.
 *
 * launchView.ts turns the plan (the workspace's items) and the main process's
 * launch:progress / launch:result events into the rows the panel shows, plus
 * the summary line and the status word. The store keeps one Launch on screen
 * and calls the bridge for Cancel, Retry, Skip and Stop.
 *
 * The store test also pins the event order: the main process can send the
 * first launch:progress event BEFORE launch:start answers with the launchId,
 * and that event must not be lost.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { AureonApi } from '@shared/ipc-contract'
import type {
  ItemType,
  LaunchProgressEvent,
  LaunchResult,
  StepResult,
  WorkspaceItem
} from '@shared/types'

// The node tsconfig has no DOM library. The renderer's api.ts reads
// `window.aureon`; the store test below puts a fake bridge there.
declare global {
  var window: { aureon?: AureonApi }
}
import {
  applyProgress,
  applyResult,
  draftSteps,
  durationLabel,
  finishedStepCount,
  launchStatusLabel,
  preferredLaunchMode,
  stateIcon,
  stepStateLabel,
  summaryText,
  type LaunchStepView
} from '../../src/renderer/src/services/launchView'
import { useLaunchStore } from '../../src/renderer/src/stores/launch'

function item(
  name: string,
  itemType: ItemType,
  sortOrder: number,
  options: { id?: string; enabled?: boolean } = {}
): WorkspaceItem {
  return {
    id: options.id ?? `id-${name}`,
    workspaceId: 'ws-1',
    itemType,
    name,
    configuration: {},
    sortOrder,
    enabled: options.enabled ?? true,
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z'
  }
}

function stepResult(partial: Partial<StepResult> & { stepIndex: number; name: string }): StepResult {
  return {
    itemId: `id-${partial.name}`,
    itemType: 'application',
    state: 'opened',
    ...partial
  } as StepResult
}

function result(partial: Partial<LaunchResult> = {}): LaunchResult {
  const steps = partial.steps ?? [stepResult({ stepIndex: 0, name: 'Notepad' })]
  const counts = { opened: 0, failed: 0, skipped: 0, stillRunning: 0 }
  for (const step of steps) {
    if (step.state === 'opened') counts.opened += 1
    if (step.state === 'failed') counts.failed += 1
    if (step.state === 'skipped') counts.skipped += 1
    if (step.state === 'stillRunning') counts.stillRunning += 1
  }
  return {
    launchId: 'launch-1',
    status: 'completed',
    steps,
    counts,
    durationMs: 2400,
    ...partial
  }
}

// ---------------------------------------------------------------------------
// launchView
// ---------------------------------------------------------------------------

describe('draftSteps', () => {
  it('lists the enabled items in plan order with Commands last, all pending', () => {
    const steps = draftSteps([
      item('Run dev', 'command', 0),
      item('Portfolio', 'folder', 2),
      item('Off', 'application', 1, { enabled: false }),
      item('Notepad', 'application', 1),
      item('GitHub', 'website', 3)
    ])

    expect(steps.map((step) => [step.name, step.itemType, step.state])).toEqual([
      ['Notepad', 'application', 'pending'],
      ['Portfolio', 'folder', 'pending'],
      ['GitHub', 'website', 'pending'],
      ['Run dev', 'command', 'pending']
    ])
    expect(steps.map((step) => step.index)).toEqual([0, 1, 2, 3])
    expect(steps.every((step) => step.message === '' && step.error === null)).toBe(true)
  })
})

describe('applyProgress', () => {
  const steps = draftSteps([item('Notepad', 'application', 0), item('Run dev', 'command', 1)])

  it('changes the state and message of the step the event names', () => {
    const running = applyProgress(steps, {
      launchId: 'launch-1',
      stepIndex: 0,
      state: 'running',
      itemId: 'id-Notepad'
    })
    expect(running[0]?.state).toBe('running')
    expect(running[1]?.state).toBe('pending')

    const opened = applyProgress(running, {
      launchId: 'launch-1',
      stepIndex: 0,
      state: 'opened',
      message: 'Opened.',
      itemId: 'id-Notepad'
    })
    expect(opened[0]?.state).toBe('opened')
    expect(opened[0]?.message).toBe('Opened.')
  })

  it('keeps the approval request only while the step is awaiting', () => {
    const approval = {
      itemId: 'id-Run dev',
      name: 'Run dev',
      shell: 'cmd' as const,
      script: 'npm run dev',
      workingDirectory: 'C:/proj'
    }
    const awaiting = applyProgress(steps, {
      launchId: 'launch-1',
      stepIndex: 1,
      state: 'awaiting',
      itemId: 'id-Run dev',
      approval
    })
    expect(awaiting[1]?.state).toBe('awaiting')
    expect(awaiting[1]?.approval).toEqual(approval)

    const running = applyProgress(awaiting, {
      launchId: 'launch-1',
      stepIndex: 1,
      state: 'running',
      itemId: 'id-Run dev'
    })
    expect(running[1]?.state).toBe('running')
    expect(running[1]?.approval).toBeNull()
  })

  it('adds a placeholder row for a step the draft did not know', () => {
    const next = applyProgress(steps, {
      launchId: 'launch-1',
      stepIndex: 5,
      state: 'failed',
      message: 'boom',
      itemId: 'id-unknown'
    })
    expect(next).toHaveLength(3)
    expect(next[2]).toMatchObject({ index: 5, name: 'Step 6', state: 'failed', message: 'boom' })
  })
})

describe('applyResult', () => {
  it('takes the state, message, error and pid the engine reported, in step order', () => {
    const draft = draftSteps([
      item('Notepad', 'application', 0),
      item('Missing', 'application', 1)
    ])
    const finished = applyResult(draft, result({
      status: 'partially-completed',
      steps: [
        {
          stepIndex: 0,
          itemId: 'id-Notepad',
          itemType: 'application',
          name: 'Notepad',
          state: 'opened',
          message: 'Opened.',
          pid: 4321
        },
        {
          stepIndex: 1,
          itemId: 'id-Missing',
          itemType: 'application',
          name: 'Missing',
          state: 'failed',
          message: 'The program was not found: C:/no/such/app.exe',
          error: { code: 'ENOENT', message: 'The program was not found: C:/no/such/app.exe' }
        }
      ]
    }))

    expect(finished.map((step) => [step.index, step.name, step.state])).toEqual([
      [0, 'Notepad', 'opened'],
      [1, 'Missing', 'failed']
    ])
    expect(finished[0]?.pid).toBe(4321)
    expect(finished[1]?.error?.code).toBe('ENOENT')
  })
})

describe('the words the panel shows', () => {
  it('names every step state', () => {
    expect(stepStateLabel('pending')).toBe('pending')
    expect(stepStateLabel('running')).toBe('running')
    expect(stepStateLabel('awaiting')).toBe('awaiting approval')
    expect(stepStateLabel('opened')).toBe('opened')
    expect(stepStateLabel('failed')).toBe('failed')
    expect(stepStateLabel('skipped')).toBe('skipped')
    expect(stepStateLabel('cancelled')).toBe('cancelled')
    expect(stepStateLabel('stillRunning')).toBe('still running')
  })

  it('gives every step state an icon key', () => {
    expect(stateIcon('opened')).toBe('check')
    expect(stateIcon('failed')).toBe('warning')
    expect(stateIcon('stillRunning')).toBe('terminal')
  })

  it('writes the summary line: X opened, Y failed, Z still running, in N s', () => {
    expect(summaryText(result({ durationMs: 2400 }))).toBe(
      '1 opened, 0 failed, 0 still running, in 2.4 s'
    )
    expect(
      summaryText(
        result({
          durationMs: 5100,
          steps: [
            stepResult({ stepIndex: 0, name: 'A', state: 'opened' }),
            stepResult({ stepIndex: 1, name: 'B', state: 'failed' }),
            stepResult({ stepIndex: 2, name: 'C', state: 'failed' }),
            stepResult({ stepIndex: 3, name: 'C', state: 'stillRunning' })
          ]
        })
      )
    ).toBe('1 opened, 2 failed, 1 still running, in 5.1 s')
    expect(
      summaryText(
        result({
          steps: [
            stepResult({ stepIndex: 0, name: 'A', state: 'opened' }),
            stepResult({ stepIndex: 1, name: 'B', state: 'skipped' })
          ]
        })
      )
    ).toBe('1 opened, 0 failed, 1 skipped, 0 still running, in 2.4 s')
  })

  it('formats a duration in seconds', () => {
    expect(durationLabel(0)).toBe('0.0 s')
    expect(durationLabel(300)).toBe('0.3 s')
    expect(durationLabel(12_345)).toBe('12.3 s')
  })

  it('never calls a part-done Launch Completed', () => {
    // Every step opened: the one time Completed is right.
    expect(launchStatusLabel(result({ status: 'completed' }))).toBe('Completed')
    // A long Command that is still running was started fine.
    expect(
      launchStatusLabel(
        result({
          status: 'completed',
          steps: [stepResult({ stepIndex: 0, name: 'A', state: 'stillRunning' })]
        })
      )
    ).toBe('Completed')
    // A failed step is never Completed, even if the stored status says so.
    expect(
      launchStatusLabel(
        result({
          status: 'completed',
          steps: [
            stepResult({ stepIndex: 0, name: 'A', state: 'opened' }),
            stepResult({ stepIndex: 1, name: 'B', state: 'failed' })
          ]
        })
      )
    ).toBe('Partially completed')
    // A skipped step is never Completed either.
    expect(
      launchStatusLabel(
        result({
          status: 'completed',
          steps: [
            stepResult({ stepIndex: 0, name: 'A', state: 'opened' }),
            stepResult({ stepIndex: 1, name: 'B', state: 'skipped' })
          ]
        })
      )
    ).toBe('Partially completed')
    // A step that never finished is not Completed.
    expect(
      launchStatusLabel(
        result({
          status: 'completed',
          steps: [stepResult({ stepIndex: 0, name: 'A', state: 'running' })]
        })
      )
    ).toBe('Partially completed')
    expect(
      launchStatusLabel(
        result({
          status: 'partially-completed',
          steps: [
            stepResult({ stepIndex: 0, name: 'A', state: 'opened' }),
            stepResult({ stepIndex: 1, name: 'B', state: 'failed' })
          ]
        })
      )
    ).toBe('Partially completed')
    expect(launchStatusLabel(result({ status: 'failed', steps: [] }))).toBe('Failed')
    expect(
      launchStatusLabel(
        result({ status: 'cancelled', steps: [stepResult({ stepIndex: 0, name: 'A', state: 'cancelled' })] })
      )
    ).toBe('Cancelled')
  })

  it('counts only steps with a final state as finished', () => {
    const steps = draftSteps([item('A', 'application', 0), item('B', 'folder', 1)])
    expect(finishedStepCount(steps)).toBe(0)
    expect(
      finishedStepCount(
        applyProgress(steps, { launchId: 'l', stepIndex: 0, state: 'opened', itemId: 'id-A' })
      )
    ).toBe(1)
  })

  it('reads the launch mode preference as sequential unless it is parallel', () => {
    expect(preferredLaunchMode('parallel')).toBe('parallel')
    expect(preferredLaunchMode('sequential')).toBe('sequential')
    expect(preferredLaunchMode(undefined)).toBe('sequential')
    expect(preferredLaunchMode('nonsense')).toBe('sequential')
  })
})

// ---------------------------------------------------------------------------
// The launch store, against a fake bridge
// ---------------------------------------------------------------------------

interface FakeWindow {
  window?: unknown
}

function installFakeBridge(options: {
  items?: WorkspaceItem[]
  /** Runs inside launch:start, before the reply resolves. */
  onStart?: (emit: {
    progress: (event: LaunchProgressEvent) => void
    result: (result: LaunchResult) => void
  }) => void
  startError?: { code: string; message: string }
} = {}): {
  calls: Array<{ method: string; input: unknown }>
  progress: (event: LaunchProgressEvent) => void
  result: (result: LaunchResult) => void
} {
  const progressListeners: Array<(event: LaunchProgressEvent) => void> = []
  const resultListeners: Array<(result: LaunchResult) => void> = []
  const calls: Array<{ method: string; input: unknown }> = []

  const emit = {
    progress: (event: LaunchProgressEvent): void => {
      for (const listener of progressListeners) listener(event)
    },
    result: (resultValue: LaunchResult): void => {
      for (const listener of resultListeners) listener(resultValue)
    }
  }

  const ok = <T>(data: T) => ({ ok: true as const, data })

  const bridge = {
    workspaces: {
      get: async (input: { id: string }) => {
        calls.push({ method: 'workspaces:get', input })
        return ok({ id: input.id, items: options.items ?? [] })
      }
    },
    launch: {
      start: async (input: { workspaceId: string; mode?: string }) => {
        calls.push({ method: 'launch:start', input })
        options.onStart?.(emit)
        if (options.startError !== undefined) {
          return { ok: false as const, error: options.startError }
        }
        return ok({ launchId: 'launch-1' })
      },
      cancel: async (input: unknown) => {
        calls.push({ method: 'launch:cancel', input })
        return ok(null)
      },
      retry: async (input: unknown) => {
        calls.push({ method: 'launch:retry', input })
        return ok(null)
      },
      skip: async (input: unknown) => {
        calls.push({ method: 'launch:skip', input })
        return ok(null)
      },
      respond: async (input: unknown) => {
        calls.push({ method: 'launch:respond', input })
        return ok(null)
      }
    },
    commands: {
      running: async (input: unknown) => {
        calls.push({ method: 'commands:running', input })
        return ok([])
      },
      stop: async (input: unknown) => {
        calls.push({ method: 'commands:stop', input })
        return ok(null)
      }
    },
    events: {
      onLaunchProgress: (listener: (event: LaunchProgressEvent) => void) => {
        progressListeners.push(listener)
        return () => {}
      },
      onLaunchResult: (listener: (resultValue: LaunchResult) => void) => {
        resultListeners.push(listener)
        return () => {}
      },
      onLauncherToggle: () => () => {},
      onShortcutConflict: () => () => {}
    }
  }

  ;(globalThis as FakeWindow).window = { aureon: bridge }
  return { calls, progress: emit.progress, result: emit.result }
}

describe('the launch store', () => {
  afterEach(() => {
    delete (globalThis as FakeWindow).window
  })

  function fresh(): void {
    setActivePinia(createPinia())
  }

  it('keeps a progress event that arrives before launch:start answers', async () => {
    fresh()
    const harness = installFakeBridge({
      items: [item('Notepad', 'application', 0)],
      onStart: (emit) => {
        // The main process starts stepping before the reply is sent.
        emit.progress({ launchId: 'launch-1', stepIndex: 0, state: 'running', itemId: 'id-Notepad' })
      }
    })
    const store = useLaunchStore()
    const stop = store.attach()

    await store.start('ws-1', 'sequential')

    expect(store.launchId).toBe('launch-1')
    expect(store.workspaceId).toBe('ws-1')
    expect(store.mode).toBe('sequential')
    expect(store.running).toBe(true)
    expect(store.steps.map((step: LaunchStepView) => [step.name, step.state])).toEqual([['Notepad', 'running']])

    harness.result(
      result({
        steps: [stepResult({ stepIndex: 0, name: 'Notepad', state: 'opened', message: 'Opened.' })]
      })
    )
    expect(store.running).toBe(false)
    expect(store.steps[0]?.state).toBe('opened')
    expect(store.result?.counts.opened).toBe(1)
    stop()
  })

  it('keeps a result that arrives before the reply, and ignores another Launch', async () => {
    fresh()
    const early = result({
      launchId: 'launch-1',
      steps: [stepResult({ stepIndex: 0, name: 'Notepad', state: 'opened' })]
    })
    const harness = installFakeBridge({
      items: [item('Notepad', 'application', 0)],
      onStart: (emit) => {
        // An event of some other Launch is not this screen's Launch.
        emit.progress({ launchId: 'other', stepIndex: 0, state: 'running', itemId: 'x' })
        emit.result(early)
      }
    })
    const store = useLaunchStore()
    const stop = store.attach()

    await store.start('ws-1', 'parallel')

    expect(store.mode).toBe('parallel')
    expect(store.running).toBe(false)
    expect(store.result?.launchId).toBe('launch-1')
    expect(store.steps[0]?.state).toBe('opened')

    // A Launch the store is not showing changes nothing.
    harness.progress({ launchId: 'other', stepIndex: 0, state: 'failed', itemId: 'x' })
    expect(store.steps[0]?.state).toBe('opened')
    stop()
  })

  it('sends Cancel, Retry, Skip and Stop to the bridge', async () => {
    fresh()
    const harness = installFakeBridge({
      items: [item('Missing', 'application', 0), item('Ping loop', 'command', 1)]
    })
    const store = useLaunchStore()
    const stopEvents = store.attach()
    await store.start('ws-1', 'sequential')

    // Cancel while running.
    void store.cancel()
    expect(harness.calls.find((call) => call.method === 'launch:cancel')?.input).toEqual({
      launchId: 'launch-1'
    })
    expect(store.cancelling).toBe(true)
    harness.result(
      result({
        status: 'cancelled',
        steps: [
          stepResult({ stepIndex: 0, name: 'Missing', state: 'failed', error: { code: 'ENOENT', message: 'nope' } }),
          stepResult({ stepIndex: 1, name: 'Ping loop', state: 'cancelled' })
        ]
      })
    )
    expect(store.cancelling).toBe(false)
    expect(store.running).toBe(false)
    expect(launchStatusLabel(store.result ?? result())).toBe('Cancelled')

    // Retry the failed step: the store waits for the result event.
    await store.retry(0)
    expect(harness.calls.find((call) => call.method === 'launch:retry')?.input).toEqual({
      launchId: 'launch-1',
      stepIndex: 0
    })
    expect(store.running).toBe(true)
    harness.result(
      result({
        steps: [
          stepResult({ stepIndex: 0, name: 'Missing', state: 'failed', error: { code: 'ENOENT', message: 'nope' } }),
          stepResult({ stepIndex: 1, name: 'Ping loop', state: 'stillRunning', pid: 999 })
        ]
      })
    )
    expect(store.running).toBe(false)
    expect(store.steps[1]?.pid).toBe(999)

    // Skip the failed step.
    await store.skip(0)
    expect(harness.calls.find((call) => call.method === 'launch:skip')?.input).toEqual({
      launchId: 'launch-1',
      stepIndex: 0
    })

    // Stop the command that is still running.
    await store.stopStep(999)
    expect(harness.calls.find((call) => call.method === 'commands:stop')?.input).toEqual({ pid: 999 })
    expect(store.stoppedPids).toEqual([999])

    stopEvents()
  })

  it('leaves no Launch behind when launch:start fails', async () => {
    fresh()
    installFakeBridge({
      items: [item('Notepad', 'application', 0)],
      startError: { code: 'INTERNAL', message: 'The Launch could not start.' }
    })
    const store = useLaunchStore()

    await expect(store.start('ws-1', 'sequential')).rejects.toThrow('The Launch could not start.')
    expect(store.running).toBe(false)
    expect(store.launchId).toBeNull()
  })
})
