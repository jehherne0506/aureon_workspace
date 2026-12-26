import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import type { LaunchProgressEvent, WorkspaceItem } from '@shared/types'
import { buildLaunchResult, runLaunch, summarizeSteps } from '../../src/main/engine/engine'
import { LaunchRecords } from '../../src/main/engine/records'
import type {
  ApplicationSpawn,
  ApplicationSpawnOptions,
  SpawnedChild
} from '../../src/main/engine/steps'

class FakeChild extends EventEmitter {
  pid?: number
  constructor() {
    super()
    this.pid = 777
  }
  unref(): void {}
}

function item(overrides: Partial<WorkspaceItem> & { exePath: string }): WorkspaceItem {
  const { exePath, ...rest } = overrides
  return {
    id: rest.id ?? 'item-1',
    workspaceId: 'ws-1',
    itemType: rest.itemType ?? 'application',
    name: rest.name ?? 'App',
    configuration: rest.configuration ?? {
      exePath,
      args: [],
      workingDir: '',
      delayMs: 0
    },
    sortOrder: rest.sortOrder ?? 0,
    enabled: rest.enabled ?? true,
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z'
  }
}

function fakeDeps() {
  const child = new FakeChild()
  const spawn: ApplicationSpawn = (_command, _args, _options: ApplicationSpawnOptions) =>
    child as unknown as SpawnedChild
  return {
    child,
    deps: {
      spawn,
      resolveExecutable: async (exePath: string) =>
        exePath.includes('missing')
          ? ({ ok: false, code: 'ENOENT', message: `Executable not found: ${exePath}` } as const)
          : ({ ok: true, exePath, viaWhere: false } as const),
      settleMs: 10
    }
  }
}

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
})

describe('runLaunch', () => {
  it('runs only enabled application items in order and reports progress', async () => {
    const { deps } = fakeDeps()
    const records = new LaunchRecords()
    const record = records.start('launch-1', 'ws-1')
    const progress: LaunchProgressEvent[] = []

    const result = await runLaunch({
      launchId: 'launch-1',
      items: [
        item({ id: 'a', name: 'Good app', exePath: 'C:/good/app.exe', sortOrder: 0 }),
        item({ id: 'b', name: 'Off app', exePath: 'C:/good/off.exe', sortOrder: 1, enabled: false }),
        item({
          id: 'c',
          name: 'A folder',
          exePath: '',
          itemType: 'folder',
          sortOrder: 2,
          configuration: { path: 'C:/Windows', description: '' }
        }),
        item({ id: 'd', name: 'Missing app', exePath: 'C:/missing/app.exe', sortOrder: 3 })
      ],
      record,
      deps,
      onProgress: (event) => progress.push(event)
    })

    expect(result.steps.map((step) => step.itemId)).toEqual(['a', 'd'])
    expect(result.steps.map((step) => step.state)).toEqual(['opened', 'failed'])
    expect(result.counts).toEqual({ opened: 1, failed: 1, skipped: 0, stillRunning: 0 })
    expect(result.status).toBe('partially-completed')
    expect(result.launchId).toBe('launch-1')
    expect(progress.map((event) => `${event.stepIndex}:${event.state}`)).toEqual([
      '0:running',
      '0:opened',
      '1:running',
      '1:failed'
    ])
    expect(record.status).toBe('partially-completed')
    expect(record.steps).toHaveLength(2)
  })

  it('reports failed when every step failed', async () => {
    const { deps } = fakeDeps()
    const result = await runLaunch({
      launchId: 'launch-2',
      items: [item({ exePath: 'C:/missing/a.exe' })],
      deps
    })
    expect(result.status).toBe('failed')
    expect(result.counts.failed).toBe(1)
  })

  it('builds a result with the duration', () => {
    const built = buildLaunchResult('launch-3', [], 12)
    expect(built.status).toBe('completed')
    expect(built.durationMs).toBe(12)
    expect(built.counts.opened).toBe(0)
  })

  it('records launches in the registry', () => {
    const records = new LaunchRecords()
    const record = records.start('l1', 'ws-1')
    expect(records.get('l1')).toBe(record)
    expect(records.list()).toHaveLength(1)
    expect(records.remove('l1')).toBe(true)
    expect(records.get('l1')).toBeNull()
  })
})
