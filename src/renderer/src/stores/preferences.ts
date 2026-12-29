/**
 * Shared preference store for the renderer.
 *
 * Starts from the documented defaults (plan section 4) and replaces them with
 * what the main process holds after `load()`. `set` updates the screen at once
 * and then saves; if the save fails, values are read back from the main
 * process so the screen never lies about what was saved.
 */

import { defineStore } from 'pinia'
import { DEFAULT_HOTKEY, PREFERENCE_DEFAULTS, type PreferenceKey } from '@shared/constants'
import type { LaunchMode } from '@shared/types'
import { api } from '../services/api'
import {
  applyAccent,
  applyAppearance,
  applyDensity,
  applyTheme,
  watchSystemTheme
} from '../services/theme'

type PreferenceValues = Record<string, unknown>

function defaults(): PreferenceValues {
  return { ...PREFERENCE_DEFAULTS }
}

let stopThemeWatcher: (() => void) | null = null

export const usePreferencesStore = defineStore('preferences', {
  state: () => ({
    values: defaults(),
    loaded: false
  }),

  getters: {
    sidebarCollapsed(state): boolean {
      return state.values.sidebarCollapsed === true
    },
    theme(state): string {
      return typeof state.values.theme === 'string' ? state.values.theme : 'system'
    },
    accent(state): string {
      return typeof state.values.accent === 'string' ? state.values.accent : 'slate'
    },
    density(state): string {
      return typeof state.values.density === 'string' ? state.values.density : 'comfortable'
    },
    landingScreen(state): 'home' | 'workspaces' {
      return state.values.landingScreen === 'workspaces' ? 'workspaces' : 'home'
    },
    closeToTray(state): boolean {
      return state.values.closeToTray !== false
    },
    confirmOnExit(state): boolean {
      return state.values.confirmOnExit === true
    },
    startWithWindows(state): boolean {
      return state.values.startWithWindows === true
    },
    defaultLaunchMode(state): LaunchMode {
      return state.values.defaultLaunchMode === 'parallel' ? 'parallel' : 'sequential'
    },
    globalShortcut(state): string {
      return typeof state.values.globalShortcut === 'string' &&
        state.values.globalShortcut.trim() !== ''
        ? state.values.globalShortcut
        : DEFAULT_HOTKEY
    }
  },

  actions: {
    applyAllAppearance(): void {
      applyAppearance({
        theme: this.theme,
        accent: this.accent,
        density: this.density
      })
    },

    async load(): Promise<void> {
      if (this.loaded) return
      await this.refresh()
      if (stopThemeWatcher === null) {
        stopThemeWatcher = watchSystemTheme(() => {
          if (this.theme === 'system') applyTheme('system')
        })
      }
    },

    /** Re-reads every preference from the main process (including OS startup state). */
    async refresh(): Promise<void> {
      try {
        this.values = { ...PREFERENCE_DEFAULTS, ...(await api.prefs.getAll()) }
      } catch {
        this.values = defaults()
      }
      this.loaded = true
      this.applyAllAppearance()
    },

    /** Saves one preference. Returns true on success; rolls back and returns false on failure. */
    async set(key: PreferenceKey, value: unknown): Promise<boolean> {
      this.values[key] = value
      if (key === 'theme') applyTheme(String(value))
      if (key === 'accent') applyAccent(String(value))
      if (key === 'density') applyDensity(String(value))
      try {
        await api.prefs.set(key, value)
        // startWithWindows reads back the verified OS state, so sync it.
        if (key === 'startWithWindows') {
          await this.refresh()
        }
        return true
      } catch {
        await this.refresh()
        return false
      }
    }
  }
})
