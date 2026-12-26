/**
 * P5 unit: the rules behind items:validate.
 *
 * Shape rules (shared/schemas.ts) reject a relative path or a URL that is not
 * http/https. The on-disk check (main/security/itemPaths.ts) only warns: a
 * shape-valid item whose path is not on disk may be saved and is marked in
 * the list until the path is fixed.
 */
import { describe, expect, it } from 'vitest'
import { validateItemConfiguration } from '../../src/shared/schemas'
import {
  checkItemPaths,
  statPathKind,
  type PathKind
} from '../../src/main/security/itemPaths'

function kinds(map: Record<string, PathKind>): (path: string) => Promise<PathKind> {
  return async (path) => map[path] ?? 'missing'
}

const foundExe = async (exePath: string) => ({ ok: true as const, exePath, viaWhere: false })
const missingExe = async (exePath: string) => ({
  ok: false as const,
  code: 'ENOENT' as const,
  message: `Executable not found: ${exePath}`
})

describe('items:validate shape rules', () => {
  it('accepts the three item kinds P5 edits', () => {
    expect(
      validateItemConfiguration('application', {
        exePath: 'C:/Windows/System32/notepad.exe',
        args: ['C:/notes.txt'],
        workingDir: '',
        delayMs: 0
      })
    ).toEqual({ valid: true, problems: [] })

    expect(
      validateItemConfiguration('folder', {
        path: 'C:/Users/USER/Documents/Web Dev/personal-portfolio',
        description: 'Portfolio'
      })
    ).toEqual({ valid: true, problems: [] })

    expect(
      validateItemConfiguration('website', { url: 'https://tryhackme.com', browser: 'default' })
    ).toEqual({ valid: true, problems: [] })
  })

  it('rejects a relative or escaping path for an application, a folder and a working directory', () => {
    expect(validateItemConfiguration('application', { exePath: 'notepad.exe' }).valid).toBe(false)
    expect(
      validateItemConfiguration('application', { exePath: 'C:/../Windows/notepad.exe' }).valid
    ).toBe(false)
    expect(validateItemConfiguration('folder', { path: 'Documents/portfolio' }).valid).toBe(false)
    expect(validateItemConfiguration('folder', { path: 'C:/Users/../../etc' }).valid).toBe(false)
    expect(
      validateItemConfiguration('application', {
        exePath: 'C:/Windows/System32/notepad.exe',
        workingDir: 'relative/dir'
      }).valid
    ).toBe(false)
  })

  it('rejects javascript:, file: and data: URLs and text that is not a URL', () => {
    expect(validateItemConfiguration('website', { url: 'javascript:alert(1)' }).valid).toBe(false)
    expect(validateItemConfiguration('website', { url: 'file:///C:/secret.txt' }).valid).toBe(false)
    expect(validateItemConfiguration('website', { url: 'data:text/html,<h1>x</h1>' }).valid).toBe(
      false
    )
    expect(validateItemConfiguration('website', { url: 'tryhackme.com' }).valid).toBe(false)
    expect(validateItemConfiguration('website', { url: '', browser: 'default' }).valid).toBe(false)
  })

  it('rejects a browser outside default | chrome | edge and a delay outside 0-10000', () => {
    expect(
      validateItemConfiguration('website', { url: 'https://github.com', browser: 'firefox' }).valid
    ).toBe(false)
    expect(
      validateItemConfiguration('application', {
        exePath: 'C:/Windows/System32/notepad.exe',
        delayMs: 10001
      }).valid
    ).toBe(false)
    expect(
      validateItemConfiguration('application', {
        exePath: 'C:/Windows/System32/notepad.exe',
        delayMs: 10000
      }).valid
    ).toBe(true)
  })

  it('reports the field path of a shape problem', () => {
    const result = validateItemConfiguration('website', { url: 'javascript:alert(1)' })
    expect(result.valid).toBe(false)
    expect(result.problems[0]?.path).toBe('configuration.url')
    expect(result.problems[0]?.message).toMatch(/http/)
  })
})

describe('checkItemPaths warnings', () => {
  it('warns when a folder is missing or is a file, and stays silent when it exists', async () => {
    const deps = {
      statKind: kinds({
        'C:/Users/USER/Documents': 'directory',
        'C:/Windows/win.ini': 'file'
      })
    }

    expect(
      await checkItemPaths('folder', { path: 'C:/Users/USER/Documents' }, deps)
    ).toEqual([])

    expect(
      await checkItemPaths('folder', { path: 'C:/no/such/folder' }, deps)
    ).toEqual([
      {
        path: 'configuration.path',
        message: 'Folder not found: C:/no/such/folder',
        severity: 'warning'
      }
    ])

    expect(
      await checkItemPaths('folder', { path: 'C:/Windows/win.ini' }, deps)
    ).toEqual([
      {
        path: 'configuration.path',
        message: 'Path is not a folder: C:/Windows/win.ini',
        severity: 'warning'
      }
    ])
  })

  it('warns when an executable or a working folder is missing', async () => {
    const deps = {
      statKind: kinds({ 'C:/Users/USER/Documents': 'directory' }),
      resolveExecutable: missingExe
    }

    expect(
      await checkItemPaths(
        'application',
        { exePath: 'C:/no/such/app.exe', args: [], workingDir: '', delayMs: 0 },
        deps
      )
    ).toEqual([
      {
        path: 'configuration.exePath',
        message: 'Executable not found: C:/no/such/app.exe',
        severity: 'warning'
      }
    ])

    expect(
      await checkItemPaths(
        'application',
        { exePath: 'C:/Windows/System32/notepad.exe', workingDir: 'C:/no/such/dir' },
        { ...deps, resolveExecutable: foundExe }
      )
    ).toEqual([
      {
        path: 'configuration.workingDir',
        message: 'Working folder not found: C:/no/such/dir',
        severity: 'warning'
      }
    ])

    expect(
      await checkItemPaths(
        'application',
        {
          exePath: 'C:/Windows/System32/notepad.exe',
          args: [],
          workingDir: 'C:/Users/USER/Documents',
          delayMs: 0
        },
        { ...deps, resolveExecutable: foundExe }
      )
    ).toEqual([])
  })

  it('has nothing to check for websites and returns no warnings for a bad shape', async () => {
    expect(await checkItemPaths('website', { url: 'https://github.com', browser: 'default' })).toEqual(
      []
    )
    // A shape problem is reported by the schema, not repeated here.
    expect(await checkItemPaths('folder', { path: 'relative' })).toEqual([])
  })

  it('warns when a command working directory is missing or is a file, and stays silent otherwise', async () => {
    const deps = {
      statKind: kinds({
        'C:/Users/USER/Documents': 'directory',
        'C:/Windows/win.ini': 'file'
      })
    }
    const command = (workingDirectory: string) => ({
      shell: 'cmd',
      script: 'npm run dev',
      workingDirectory,
      autoRun: false,
      keepRunning: true,
      timeoutMs: null
    })

    expect(
      await checkItemPaths('command', command('C:/Users/USER/Documents'), deps)
    ).toEqual([])
    // No working directory means "the folder Aureon runs in": nothing to check.
    expect(await checkItemPaths('command', command(''), deps)).toEqual([])
    expect(await checkItemPaths('command', command('C:/no/such/dir'), deps)).toEqual([
      {
        path: 'configuration.workingDirectory',
        message: 'Working folder not found: C:/no/such/dir',
        severity: 'warning'
      }
    ])
    expect(await checkItemPaths('command', command('C:/Windows/win.ini'), deps)).toEqual([
      {
        path: 'configuration.workingDirectory',
        message: 'Working directory is not a folder: C:/Windows/win.ini',
        severity: 'warning'
      }
    ])
  })

  it('classifies real paths on disk without throwing', async () => {
    expect(await statPathKind('C:/Windows')).toBe('directory')
    expect(await statPathKind('C:/Windows/win.ini')).toBe('file')
    expect(await statPathKind('C:/no/such/folder')).toBe('missing')
  })
})
