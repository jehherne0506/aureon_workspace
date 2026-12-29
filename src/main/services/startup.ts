/**
 * Start-with-Windows service.
 *
 * Wraps Electron's `app.setLoginItemSettings` / `app.getLoginItemSettings`
 * and always reads back the OS state after a write so the preference toggle
 * stays honest if Windows or another tool changed the HKCU Run entry.
 */

export interface LoginItemAdapter {
  getLoginItemSettings(): { openAtLogin: boolean }
  setLoginItemSettings(settings: { openAtLogin: boolean }): void
}

export interface StartupService {
  /** Reads the current OS login-item state. */
  isEnabled(): boolean
  /** Writes the OS login-item state and returns the verified value read back. */
  setEnabled(enabled: boolean): boolean
}

export function createStartupService(adapter: LoginItemAdapter): StartupService {
  return {
    isEnabled(): boolean {
      try {
        return adapter.getLoginItemSettings().openAtLogin === true
      } catch {
        return false
      }
    },

    setEnabled(enabled: boolean): boolean {
      adapter.setLoginItemSettings({ openAtLogin: enabled })
      return this.isEnabled()
    }
  }
}
