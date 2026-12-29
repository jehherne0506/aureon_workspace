import { PREFERENCE_DEFAULTS } from '@shared/constants'
import { IPC } from '@shared/ipc-contract'
import { emptyInputSchema, preferenceSetSchema } from '@shared/schemas'
import {
  getAllPreferences,
  setPreference
} from '../db/repositories/preferences'
import type { IpcDeps } from './deps'
import type { Handle } from './handle'

export function registerPrefHandlers(handle: Handle, deps: IpcDeps): void {
  // Stored values on top of the defaults, so the renderer always sees the
  // full set of keys (plan section 4). When the startup service is wired,
  // startWithWindows is read back from the OS so the toggle stays honest.
  handle(IPC.prefs.getAll, emptyInputSchema, () => {
    const merged: Record<string, unknown> = {
      ...PREFERENCE_DEFAULTS,
      ...getAllPreferences(deps.db)
    }
    if (deps.startup !== undefined) {
      merged.startWithWindows = deps.startup.isEnabled()
    }
    return merged
  })

  handle(IPC.prefs.set, preferenceSetSchema, (input) => {
    if (input.key === 'startWithWindows' && deps.startup !== undefined) {
      const actual = deps.startup.setEnabled(input.value === true)
      setPreference(deps.db, input.key, actual)
      return null
    }
    if (input.key === 'globalShortcut' && deps.shortcuts !== undefined) {
      deps.shortcuts.setShortcut(String(input.value))
      return null
    }
    setPreference(deps.db, input.key, input.value)
    return null
  })
}
