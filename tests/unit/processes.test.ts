/**
 * P6 unit: the Command step (main/engine/processes.ts).
 *
 * Every test drives a fake shell: no real cmd.exe or PowerShell is started.
 * They pin the spawn shape ADR 0003 measured (cmd.exe /d /s /c "<script>",
 * powershell -NoProfile -ExecutionPolicy Bypass -Command "<script>"), the
 * ownership registry, the settle window, the timeout and Stop.
 */
import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import type { CommandConfiguration, OwnedProcess, WorkspaceItem } from '@shared/types'
import {
  COMMAND_FINISH_MS,
  COMMAND_SETTLE_MS,
  OwnedProcesses,
  shellCommand,
  startCommand,
  stopOwnedProcess,
  type CommandChild,
  type CommandSpawn,
  type CommandSpawnOptions
} from '../../src/main/engine/processes'

class FakeChild extends EventEmitter {
  pid: number | undefined
  stdout: EventEmitter | null = null
  stderr: EventEmitter | null = null
  unrefed = false

  constructor(pid: number | undefined = 5150, pipes = false) {
    super()
    this.pid = pid
    if (pipes) {
      this.stdout = new EventEmitter()
      this.stderr = new EventEmitter()
    }
  }

  unref(): void {
    this.unrefed = true
  }
}

function commandItem(overrides: Partial<CommandConfiguration> = {}): WorkspaceItem {
  const configuration: CommandConfiguration = {
    shell: 'cmd',
    script: 'npm run dev',
    workingDirectory: 'C:/Users/USER/Documents/Web Dev/personal-portfolio',
    autoRun: true,
    keepRunning: true,
    timeoutMs: null,
    ...overrides
  }
  return {
    id: 'cmd-1',
    workspaceId: 'ws-1',
    itemType: 'command',
    name: 'Dev server',
    configuration,
    sortOrder: 0,
    enabled: true,
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z'
  }
}

interface Harness {
  child: FakeChild
  calls: Array<{ command: string; args: string[]; options: CommandSpawnOptions }>
  registry: OwnedProcesses
  killTree: ReturnType<typeof vi.fn<(pid: number) => Promise<void>>>
  runtime: {
    spawn: CommandSpawn
    registry: OwnedProcesses
    killTree: (pid: number) => Promise<void>
    settleMs: number
    finishMs: number
  }
}

function harness(
  options: { pid?: number | undefined; pipes?: boolean; settleMs?: number; finishMs?: number } = {}
): Harness {
  const child = new FakeChild(options.pid, options.pipes ?? false)
  const calls: Harness['calls'] = []
  const registry = new OwnedProcesses()
  const killTree = vi.fn(async (_pid: number) => {})
  const spawn: CommandSpawn = (command, args, spawnOptions) => {
    calls.push({ command, args, options: spawnOptions })
    return child as unknown as CommandChild
  }
  return {
    child,
    calls,
    registry,
    killTree,
    runtime: {
      spawn,
      registry,
      killTree,
      settleMs: options.settleMs ?? 15,
      finishMs: options.finishMs ?? 15
    }
  }
}

function errno(code: string, message: string): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error(message)
  error.code = code
  return error
}

describe('shellCommand', () => {
  it('runs a cmd Command through cmd.exe /d /s /c with the script as one argument', () => {
    const { command, args } = shellCommand({
      shell: 'cmd',
      script: 'npm run dev -- --host',
      workingDirectory: '',
      autoRun: false,
      keepRunning: true,
      timeoutMs: null
    })
    expect(command).toBe('cmd.exe')
    expect(args).toEqual(['/d', '/s', '/c', 'npm run dev -- --host'])
  })

  it('runs a PowerShell Command through powershell.exe with no profile and a bypassed policy', () => {
    const { command, args } = shellCommand({
      shell: 'powershell',
      script: 'Get-ChildItem',
      workingDirectory: '',
      autoRun: false,
      keepRunning: true,
      timeoutMs: null
    })
    expect(command).toBe('powershell.exe')
    expect(args).toEqual(['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', 'Get-ChildItem'])
  })
})

describe('startCommand', () => {
  it('spawns a long-running Command detached and unrefed, and owns the pid', async () => {
    const fake = harness()
    const result = await startCommand(commandItem(), { stepIndex: 2, runtime: fake.runtime })

    expect(fake.calls).toEqual([
      {
        command: 'cmd.exe',
        args: ['/d', '/s', '/c', 'npm run dev'],
        options: {
          cwd: 'C:/Users/USER/Documents/Web Dev/personal-portfolio',
          windowsHide: true,
          detached: true,
          stdio: 'ignore'
        }
      }
    ])
    expect(fake.child.unrefed).toBe(true)

    expect(result.state).toBe('stillRunning')
    expect(result.stepIndex).toBe(2)
    expect(result.itemType).toBe('command')
    expect(result.pid).toBe(5150)
    expect(result.message).toContain('keeps running after Aureon exits')

    const owned = fake.registry.list()
    expect(owned).toHaveLength(1)
    const record = owned[0] as OwnedProcess
    expect(record).toMatchObject({
      pid: 5150,
      itemId: 'cmd-1',
      name: 'Dev server',
      cwd: 'C:/Users/USER/Documents/Web Dev/personal-portfolio',
      keepRunning: true
    })
    expect(fake.killTree).not.toHaveBeenCalled()
  })

  it('spawns a command that ends with Aureon without detaching and with no working directory when empty', async () => {
    const fake = harness()
    const result = await startCommand(
      commandItem({ keepRunning: false, workingDirectory: '' }),
      { runtime: fake.runtime }
    )

    expect(fake.child.unrefed).toBe(false)
    expect(fake.calls[0]?.options).toEqual({
      cwd: undefined,
      windowsHide: true,
      detached: false,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    expect(result.state).toBe('stillRunning')
    expect(result.message).toContain('stops when Aureon exits')
    expect(fake.registry.get(5150)?.keepRunning).toBe(false)
  })

  it('captures stdout of a short command and reports exit code 0 with the output', async () => {
    const fake = harness({ pipes: true })
    const pending = startCommand(commandItem({ keepRunning: false, script: 'npm --version' }), {
      runtime: fake.runtime
    })

    fake.child.stdout?.emit('data', '10.9.2\r\n')
    fake.child.emit('exit', 0, null)

    const result = await pending
    expect(result.state).toBe('opened')
    expect(result.message).toBe('Finished with exit code 0. 10.9.2')
    expect(result.error).toBeUndefined()
    expect(fake.registry.list()).toEqual([])
  })

  it('fails with EXIT_CODE and the output when the command exits non-zero', async () => {
    const fake = harness({ pipes: true })
    const pending = startCommand(commandItem({ keepRunning: false, script: 'exit 3' }), {
      runtime: fake.runtime
    })

    fake.child.stderr?.emit('data', "npm ERR! missing script: dev\r\n")
    fake.child.emit('exit', 1, null)

    const result = await pending
    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('EXIT_CODE')
    expect(result.message).toContain('Exited with code 1.')
    expect(result.message).toContain('missing script: dev')
    expect(fake.registry.list()).toEqual([])
  })

  it('drops the process from the registry when it exits after the settle window', async () => {
    const fake = harness({ settleMs: 10 })
    const result = await startCommand(commandItem(), { runtime: fake.runtime })
    expect(result.state).toBe('stillRunning')
    expect(fake.registry.has(5150)).toBe(true)

    fake.child.emit('exit', 0, null)
    expect(fake.registry.has(5150)).toBe(false)
    expect(fake.registry.list()).toEqual([])
  })

  it('fails with the error code when spawn emits an error', async () => {
    const fake = harness()
    const pending = startCommand(commandItem(), { runtime: fake.runtime })
    setTimeout(() => fake.child.emit('error', errno('ENOENT', 'spawn cmd.exe ENOENT')), 0)

    const result = await pending
    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('ENOENT')
    expect(result.message).toContain('spawn cmd.exe ENOENT')
    expect(fake.registry.list()).toEqual([])
  })

  it('fails without rejecting when spawn throws synchronously', async () => {
    const spawn: CommandSpawn = () => {
      throw errno('EINVAL', 'bad arguments')
    }
    const result = await startCommand(commandItem(), {
      runtime: { spawn, registry: new OwnedProcesses(), settleMs: 10 }
    })
    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('EINVAL')
  })

  it('rejects an invalid configuration before spawning anything', async () => {
    const fake = harness()
    const result = await startCommand(
      commandItem({ script: '   ' }),
      { runtime: fake.runtime }
    )
    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('INVALID_CONFIGURATION')
    expect(fake.calls).toEqual([])
    expect(fake.registry.list()).toEqual([])
  })

  it('kills a command that outlives its timeoutMs with its process tree and marks it TIMED_OUT', async () => {
    const fake = harness({ settleMs: 5000 })
    const pending = startCommand(commandItem({ timeoutMs: 20, script: 'ping -n 60 127.0.0.1' }), {
      runtime: fake.runtime
    })

    const result = await pending
    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('TIMED_OUT')
    expect(result.message).toBe('Timed out after 20 ms.')
    expect(fake.killTree).toHaveBeenCalledTimes(1)
    expect(fake.killTree).toHaveBeenCalledWith(5150)
    expect(fake.registry.list()).toEqual([])

    // The exit event of the killed child must not change the outcome.
    fake.child.emit('exit', 1, null)
    expect(result.error?.code).toBe('TIMED_OUT')
  })

  it('reports the exit of a timed command when it finishes before the timeout', async () => {
    const fake = harness({ pipes: true })
    const pending = startCommand(
      commandItem({ keepRunning: false, timeoutMs: 5000, script: 'npm --version' }),
      { runtime: fake.runtime }
    )
    fake.child.stdout?.emit('data', '10.9.2')
    fake.child.emit('exit', 0, null)

    const result = await pending
    expect(result.state).toBe('opened')
    expect(result.message).toContain('10.9.2')
    expect(fake.killTree).not.toHaveBeenCalled()
  })

  it('waits the finish window, not the settle window, for a command meant to finish', async () => {
    // Measured: cmd.exe /d /s /c "npm --version" prints 10.9.2 after ~1.9 s, so
    // a command with keepRunning false gets the longer window.
    const fake = harness({ settleMs: 5, finishMs: 60 })
    const started = Date.now()
    const result = await startCommand(commandItem({ keepRunning: false }), { runtime: fake.runtime })
    const elapsed = Date.now() - started

    expect(result.state).toBe('stillRunning')
    expect(elapsed).toBeGreaterThanOrEqual(50)
  })

  it('uses a 1500 ms settle window and a 10 s finish window by default', () => {
    expect(COMMAND_SETTLE_MS).toBe(1500)
    expect(COMMAND_FINISH_MS).toBe(10_000)
  })
})

describe('stopOwnedProcess', () => {
  it('kills an owned process tree and removes it from the registry', async () => {
    const registry = new OwnedProcesses()
    registry.add({
      pid: 9001,
      itemId: 'cmd-1',
      name: 'Dev server',
      cwd: 'C:/proj',
      startedAt: '2026-12-26T10:00:00.000Z',
      keepRunning: true
    })
    const killTree = vi.fn(async () => {})

    const stopped = await stopOwnedProcess(9001, { registry, killTree })
    expect(stopped).toBe(true)
    expect(killTree).toHaveBeenCalledWith(9001)
    expect(registry.list()).toEqual([])
  })

  it('never kills a pid that Aureon does not own', async () => {
    const registry = new OwnedProcesses()
    const killTree = vi.fn(async () => {})

    const stopped = await stopOwnedProcess(1234, { registry, killTree })
    expect(stopped).toBe(false)
    expect(killTree).not.toHaveBeenCalled()
  })

  it('lists owned processes oldest first', () => {
    const registry = new OwnedProcesses()
    const make = (pid: number, startedAt: string): OwnedProcess => ({
      pid,
      itemId: `i-${pid}`,
      name: `n-${pid}`,
      cwd: '',
      startedAt,
      keepRunning: true
    })
    registry.add(make(2, '2026-12-26T10:00:02.000Z'))
    registry.add(make(1, '2026-12-26T10:00:01.000Z'))
    expect(registry.list().map((entry) => entry.pid)).toEqual([1, 2])
  })
})
