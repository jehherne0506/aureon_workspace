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
  // full set of keys (plan section 4).
  handle(IPC.prefs.getAll, emptyInputSchema, () => ({
    ...PREFERENCE_DEFAULTS,
    ...getAllPreferences(deps.db)
  }))

  handle(IPC.prefs.set, preferenceSetSchema, (input) => {
    setPreference(deps.db, input.key, input.value)
    return null
  })
}
