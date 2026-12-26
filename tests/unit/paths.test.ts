import { describe, expect, it, vi } from 'vitest'
import { isWindowsAppsAlias, resolveExecutable } from '../../src/main/security/paths'

const STORE_ALIAS = 'C:/Users/USER/AppData/Local/Microsoft/WindowsApps/wt.exe'
const NOTEPAD = 'C:/Windows/System32/notepad.exe'

describe('resolveExecutable', () => {
  it('accepts a file that stats', async () => {
    const where = vi.fn(async () => null)
    const result = await resolveExecutable(NOTEPAD, {
      statFile: async () => ({ isFile: () => true }),
      where
    })
    expect(result).toEqual({ ok: true, exePath: NOTEPAD, viaWhere: false })
    expect(where).not.toHaveBeenCalled()
  })

  it('fails with ENOENT when the file is missing', async () => {
    const where = vi.fn(async () => null)
    const result = await resolveExecutable('C:/no/such/app.exe', {
      statFile: async () => {
        throw new Error('ENOENT')
      },
      where
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe('ENOENT')
      expect(result.message).toContain('C:/no/such/app.exe')
    }
    expect(where).not.toHaveBeenCalled()
  })

  it('falls back to where.exe for a store alias inside WindowsApps', async () => {
    const where = vi.fn(async () => STORE_ALIAS)
    const result = await resolveExecutable(STORE_ALIAS, {
      statFile: async () => {
        throw new Error('ENOENT')
      },
      where
    })
    expect(result).toEqual({ ok: true, exePath: STORE_ALIAS, viaWhere: true })
    expect(where).toHaveBeenCalledWith('wt.exe')
  })

  it('still fails when where.exe cannot find the store alias', async () => {
    const result = await resolveExecutable(STORE_ALIAS, {
      statFile: async () => {
        throw new Error('ENOENT')
      },
      where: async () => null
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('ENOENT')
  })

  it('treats a path that is a folder as missing', async () => {
    const result = await resolveExecutable('C:/Windows', {
      statFile: async () => ({ isFile: () => false }),
      where: async () => null
    })
    expect(result.ok).toBe(false)
  })

  it('recognises WindowsApps paths only', () => {
    expect(isWindowsAppsAlias(STORE_ALIAS)).toBe(true)
    expect(isWindowsAppsAlias('C:/Windows/System32/notepad.exe')).toBe(false)
    expect(isWindowsAppsAlias('C:/Windows/System32/WindowsApps/x.exe')).toBe(true)
  })
})
