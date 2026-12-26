/**
 * The preferences the shell needs: sidebarCollapsed and theme.
 *
 * The store starts from the documented defaults (plan section 4) and replaces
 * them with what the main process holds after `load()`. `set` updates the
 * screen at once and then saves; if the save fails the values are read back
 * from the main process so the screen never lies about what was saved.
 */

import { defineStore } from 'pinia'
import { PREFERENCE_DEFAULTS, type PreferenceKey } from '@shared/constants'
import { api } from '../services/api'
import { applyTheme } from '../services/theme'

type PreferenceValues = Record<string, unknown>

function defaults(): PreferenceValues {
  return { ...PREFERENCE_DEFAULTS }
}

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
    }
  },

  actions: {
    async load(): Promise<void> {
      if (this.loaded) return
      try {
        this.values = { ...PREFERENCE_DEFAULTS, ...(await api.prefs.getAll()) }
      } catch {
        this.values = defaults()
      }
      this.loaded = true
      applyTheme(this.theme)
    },

    /** Saves one preference. `value` is already validated by the main process. */
    async set(key: PreferenceKey, value: unknown): Promise<void> {
      this.values[key] = value
      if (key === 'theme') applyTheme(String(value))
      try {
        await api.prefs.set(key, value)
      } catch {
        try {
          this.values = { ...PREFERENCE_DEFAULTS, ...(await api.prefs.getAll()) }
        } catch {
          this.values = defaults()
        }
        applyTheme(this.theme)
      }
    }
  }
})
