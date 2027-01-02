/**
 * Start-with-Windows service.
 *
 * Wraps Electron's `app.setLoginItemSettings` / `app.getLoginItemSettings`
 * and always reads back the OS state after a write so the preference toggle
 * stays honest if Windows or another tool changed the HKCU Run entry.
 *
 * Unpackaged development and test runs skip registration because Electron
 * would otherwise add bare `electron.exe` to Windows startup with no app path.
 */

export interface LoginItemAdapter {
  readonly isPackaged?: boolean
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
      if (adapter.isPackaged === false) {
        return false
      }
      try {
        return adapter.getLoginItemSettings().openAtLogin === true
      } catch {
        return false
      }
    },

    setEnabled(enabled: boolean): boolean {
      if (adapter.isPackaged === false) {
        return false
      }
      adapter.setLoginItemSettings({ openAtLogin: enabled })
      return this.isEnabled()
    }
  }
}
