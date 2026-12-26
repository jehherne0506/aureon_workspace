import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import type { ExecutableResolution } from '../../src/main/security/paths'
import type { WorkspaceItem } from '@shared/types'
import {
  APPLICATION_SETTLE_MS,
  launchApplication,
  type ApplicationSpawn,
  type ApplicationSpawnOptions,
  type SpawnedChild
} from '../../src/main/engine/steps'

class FakeChild extends EventEmitter {
  pid?: number
  unrefed = false

  constructor(pid: number | undefined = 4242) {
    super()
    this.pid = pid
  }

  unref(): void {
    this.unrefed = true
  }
}

function fakeItem(overrides: Partial<WorkspaceItem> = {}): WorkspaceItem {
  return {
    id: 'item-1',
    workspaceId: 'ws-1',
    itemType: 'application',
    name: 'Notepad',
    configuration: {
      exePath: 'C:/Windows/System32/notepad.exe',
      args: [],
      workingDir: '',
      delayMs: 0
    },
    sortOrder: 0,
    enabled: true,
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z',
    ...overrides
  }
}

function found(exePath: string): ExecutableResolution {
  return { ok: true, exePath, viaWhere: false }
}

function missing(exePath: string): ExecutableResolution {
  return { ok: false, code: 'ENOENT', message: `Executable not found: ${exePath}` }
}

function errno(code: string, message: string): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error(message)
  error.code = code
  return error
}

function setup() {
  const child = new FakeChild()
  const calls: Array<{ command: string; args: string[]; options: ApplicationSpawnOptions }> = []
  const spawn: ApplicationSpawn = (command, args, options) => {
    calls.push({ command, args, options })
    return child as unknown as SpawnedChild
  }
  return { child, calls, spawn }
}

describe('launchApplication', () => {
  it('fails with ENOENT and never spawns when the executable is missing', async () => {
    const { spawn, calls } = setup()
    const item = fakeItem({
      configuration: { exePath: 'C:/no/such/app.exe', args: [], workingDir: '', delayMs: 0 }
    })

    const result = await launchApplication(item, {
      deps: {
        spawn,
        resolveExecutable: async (exePath) => missing(exePath),
        settleMs: 20
      }
    })

    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('ENOENT')
    expect(result.message).toContain('C:/no/such/app.exe')
    expect(calls).toHaveLength(0)
  })

  it('fails with the error code when spawn emits an error', async () => {
    const { child, spawn } = setup()
    const item = fakeItem()

    setTimeout(() => {
      child.emit('error', errno('ENOENT', 'spawn C:/Windows/System32/notepad.exe ENOENT'))
    }, 0)

    const result = await launchApplication(item, {
      deps: { spawn, resolveExecutable: async (e) => found(e), settleMs: 200 }
    })

    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('ENOENT')
    expect(result.message).toContain('spawn')
  })

  it('fails with the exit code when the process exits non-zero inside the settle window', async () => {
    const { child, spawn } = setup()
    const item = fakeItem()

    setTimeout(() => {
      child.emit('exit', 3, null)
    }, 0)

    const result = await launchApplication(item, {
      deps: { spawn, resolveExecutable: async (e) => found(e), settleMs: 200 }
    })

    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('EXIT_CODE')
    expect(result.message).toContain('3')
  })

  it('counts an exit with code 0 as opened', async () => {
    const { child, spawn } = setup()
    const item = fakeItem()

    setTimeout(() => {
      child.emit('exit', 0, null)
    }, 0)

    const result = await launchApplication(item, {
      deps: { spawn, resolveExecutable: async (e) => found(e), settleMs: 200 }
    })

    expect(result.state).toBe('opened')
    expect(result.error).toBeUndefined()
  })

  it('reports opened with the pid when the process is still running after the window', async () => {
    const { child, calls, spawn } = setup()
    const item = fakeItem({
      configuration: {
        exePath: 'C:/Windows/System32/notepad.exe',
        args: ['C:/notes.txt', '--flag'],
        workingDir: 'C:/Users/USER/Documents',
        delayMs: 0
      }
    })

    const result = await launchApplication(item, {
      deps: { spawn, resolveExecutable: async (e) => found(e), settleMs: 15 }
    })

    expect(result.state).toBe('opened')
    expect(result.pid).toBe(4242)
    expect(child.unrefed).toBe(true)
    expect(calls).toEqual([
      {
        command: 'C:/Windows/System32/notepad.exe',
        args: ['C:/notes.txt', '--flag'],
        options: { cwd: 'C:/Users/USER/Documents', detached: true, stdio: 'ignore' }
      }
    ])
  })

  it('spawns with no cwd when the working directory is empty', async () => {
    const { calls, spawn } = setup()
    const item = fakeItem()

    await launchApplication(item, {
      deps: { spawn, resolveExecutable: async (e) => found(e), settleMs: 15 }
    })

    expect(calls).toHaveLength(1)
    expect(calls[0]?.options.cwd).toBeUndefined()
    expect(calls[0]?.options.detached).toBe(true)
    expect(calls[0]?.options.stdio).toBe('ignore')
  })

  it('keeps the step index on the result', async () => {
    const { spawn } = setup()
    const result = await launchApplication(fakeItem(), {
      stepIndex: 2,
      deps: { spawn, resolveExecutable: async (e) => found(e), settleMs: 15 }
    })
    expect(result.stepIndex).toBe(2)
    expect(result.itemId).toBe('item-1')
    expect(result.name).toBe('Notepad')
  })

  it('fails with INVALID_CONFIGURATION before spawning a bad configuration', async () => {
    const { spawn, calls } = setup()
    const item = fakeItem({ configuration: { exePath: 'notepad.exe' } })

    const result = await launchApplication(item, {
      deps: { spawn, resolveExecutable: async (e) => found(e), settleMs: 15 }
    })

    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('INVALID_CONFIGURATION')
    expect(calls).toHaveLength(0)
  })

  it('fails without rejecting when spawn throws synchronously', async () => {
    const spawn: ApplicationSpawn = vi.fn(() => {
      throw errno('EINVAL', 'bad arguments')
    })

    const result = await launchApplication(fakeItem(), {
      deps: { spawn, resolveExecutable: async (e) => found(e), settleMs: 15 }
    })

    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('EINVAL')
  })

  it('uses a 1500 ms settle window by default', () => {
    expect(APPLICATION_SETTLE_MS).toBe(1500)
  })
})
