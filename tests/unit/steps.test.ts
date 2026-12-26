import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import type { ExecutableResolution } from '../../src/main/security/paths'
import type { WorkspaceItem } from '@shared/types'
import {
  APPLICATION_SETTLE_MS,
  launchApplication,
  launchFolder,
  launchWebsite,
  type ApplicationSpawn,
  type ApplicationSpawnOptions,
  type SpawnedChild,
  type StepDeps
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

function folderItem(path: string): WorkspaceItem {
  return fakeItem({
    itemType: 'folder',
    name: 'Portfolio',
    configuration: { path, description: '' }
  })
}

function websiteItem(
  url: string,
  browser: 'default' | 'chrome' | 'edge' = 'default'
): WorkspaceItem {
  return fakeItem({
    itemType: 'website',
    name: 'TryHackMe',
    configuration: { url, browser }
  })
}

/** Step deps where every path is a directory and every shell call succeeds. */
function resourceDeps(overrides: Partial<StepDeps> = {}): Partial<StepDeps> {
  return {
    statKind: async () => 'directory',
    openPath: async () => '',
    openExternal: async () => {},
    findBrowser: async () => null,
    settleMs: 15,
    ...overrides
  }
}

describe('launchFolder', () => {
  it('opens an existing folder through shell.openPath', async () => {
    const opened: string[] = []
    const result = await launchFolder(folderItem('C:/Users/USER/Documents'), {
      deps: resourceDeps({
        openPath: async (path) => {
          opened.push(path)
          return ''
        }
      })
    })

    expect(result.state).toBe('opened')
    expect(result.message).toBe('Opened in File Explorer.')
    expect(opened).toEqual(['C:/Users/USER/Documents'])
  })

  it('fails with ENOENT and opens nothing when the folder is missing', async () => {
    let touched = false
    const result = await launchFolder(folderItem('C:/no/such/folder'), {
      deps: resourceDeps({
        statKind: async () => 'missing',
        openPath: async () => {
          touched = true
          return ''
        }
      })
    })

    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('ENOENT')
    expect(result.message).toBe('Folder not found: C:/no/such/folder')
    expect(touched).toBe(false)
  })

  it('fails with ENOTDIR when the path is a file', async () => {
    const result = await launchFolder(folderItem('C:/Windows/win.ini'), {
      deps: resourceDeps({ statKind: async () => 'file' })
    })
    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('ENOTDIR')
  })

  it('fails with OPEN_FAILED when shell.openPath reports an error', async () => {
    const result = await launchFolder(folderItem('C:/Users/USER'), {
      deps: resourceDeps({ openPath: async () => 'Failed to open path' })
    })
    expect(result.state).toBe('failed')
    expect(result.error).toEqual({ code: 'OPEN_FAILED', message: 'Failed to open path' })
  })

  it('rejects a relative path before touching anything', async () => {
    let checked = false
    const result = await launchFolder(folderItem('Documents/portfolio'), {
      deps: resourceDeps({
        statKind: async () => {
          checked = true
          return 'directory'
        }
      })
    })
    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('INVALID_CONFIGURATION')
    expect(checked).toBe(false)
  })

  it('keeps the step index on the result', async () => {
    const result = await launchFolder(folderItem('C:/Users/USER'), {
      stepIndex: 3,
      deps: resourceDeps()
    })
    expect(result.stepIndex).toBe(3)
    expect(result.itemType).toBe('folder')
    expect(result.name).toBe('Portfolio')
  })
})

describe('launchWebsite', () => {
  it('hands a default-browser website to shell.openExternal', async () => {
    const urls: string[] = []
    const result = await launchWebsite(websiteItem('https://tryhackme.com'), {
      deps: resourceDeps({
        openExternal: async (url) => {
          urls.push(url)
        }
      })
    })

    expect(result.state).toBe('opened')
    expect(result.message).toBe('Opened in the default browser.')
    expect(urls).toEqual(['https://tryhackme.com'])
  })

  it('fails with OPEN_FAILED when shell.openExternal rejects', async () => {
    const result = await launchWebsite(websiteItem('https://tryhackme.com'), {
      deps: resourceDeps({
        openExternal: async () => {
          throw new Error('no browser')
        }
      })
    })
    expect(result.state).toBe('failed')
    expect(result.error).toEqual({ code: 'OPEN_FAILED', message: 'no browser' })
  })

  it('rejects a stored URL that is not http or https', async () => {
    let opened = false
    const result = await launchWebsite(
      websiteItem('javascript:alert(1)'),
      {
        deps: resourceDeps({
          openExternal: async () => {
            opened = true
          }
        })
      }
    )
    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('INVALID_CONFIGURATION')
    expect(opened).toBe(false)
  })

  it('starts the named browser with the URL when its executable is found', async () => {
    const child = new FakeChild()
    const calls: Array<{ command: string; args: string[]; options: ApplicationSpawnOptions }> = []
    const spawnFake: ApplicationSpawn = (command, args, options) => {
      calls.push({ command, args, options })
      return child as unknown as SpawnedChild
    }
    let opened = false

    const result = await launchWebsite(websiteItem('https://tryhackme.com', 'chrome'), {
      deps: resourceDeps({
        spawn: spawnFake,
        findBrowser: async () => 'C:/Program Files/Google/Chrome/Application/chrome.exe',
        openExternal: async () => {
          opened = true
        }
      })
    })

    expect(result.state).toBe('opened')
    expect(result.message).toBe('Opened in Chrome.')
    expect(child.unrefed).toBe(true)
    expect(opened).toBe(false)
    expect(calls).toEqual([
      {
        command: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
        args: ['https://tryhackme.com'],
        options: { detached: true, stdio: 'ignore' }
      }
    ])
  })

  it('falls back to the default browser when the named one is not installed', async () => {
    const urls: string[] = []
    const result = await launchWebsite(websiteItem('https://tryhackme.com', 'edge'), {
      deps: resourceDeps({
        findBrowser: async () => null,
        openExternal: async (url) => {
          urls.push(url)
        }
      })
    })

    expect(result.state).toBe('opened')
    expect(result.message).toBe(
      'Microsoft Edge was not found, so the default browser opened the page.'
    )
    expect(urls).toEqual(['https://tryhackme.com'])
  })

  it('fails when the named browser cannot be started', async () => {
    const spawnFake: ApplicationSpawn = () => {
      throw errno('EACCES', 'access denied')
    }
    const result = await launchWebsite(websiteItem('https://tryhackme.com', 'chrome'), {
      deps: resourceDeps({
        spawn: spawnFake,
        findBrowser: async () => 'C:/Program Files/Google/Chrome/Application/chrome.exe'
      })
    })
    expect(result.state).toBe('failed')
    expect(result.error?.code).toBe('EACCES')
  })
})
