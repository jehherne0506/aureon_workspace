import { describe, expect, it, vi } from 'vitest'
import { createStartupService, type LoginItemAdapter } from '../../src/main/services/startup'

describe('startup service', () => {
  it('writes openAtLogin and reads back the verified OS state', () => {
    let openAtLogin = false
    const adapter: LoginItemAdapter = {
      isPackaged: true,
      getLoginItemSettings: vi.fn(() => ({ openAtLogin })),
      setLoginItemSettings: vi.fn((settings) => {
        openAtLogin = settings.openAtLogin
      })
    }

    const startup = createStartupService(adapter)
    expect(startup.isEnabled()).toBe(false)

    expect(startup.setEnabled(true)).toBe(true)
    expect(adapter.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true })
    expect(startup.isEnabled()).toBe(true)

    expect(startup.setEnabled(false)).toBe(false)
    expect(adapter.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: false })
    expect(startup.isEnabled()).toBe(false)
  })

  it('keeps the toggle honest if the OS refuses to enable the login item', () => {
    const adapter: LoginItemAdapter = {
      isPackaged: true,
      getLoginItemSettings: vi.fn(() => ({ openAtLogin: false })),
      setLoginItemSettings: vi.fn()
    }

    const startup = createStartupService(adapter)
    expect(startup.setEnabled(true)).toBe(false)
  })

  it('skips login-item calls when the app is unpackaged', () => {
    const adapter: LoginItemAdapter = {
      isPackaged: false,
      getLoginItemSettings: vi.fn(() => ({ openAtLogin: true })),
      setLoginItemSettings: vi.fn()
    }

    const startup = createStartupService(adapter)
    expect(startup.isEnabled()).toBe(false)
    expect(startup.setEnabled(true)).toBe(false)
    expect(adapter.getLoginItemSettings).not.toHaveBeenCalled()
    expect(adapter.setLoginItemSettings).not.toHaveBeenCalled()
  })
})
