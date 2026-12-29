/**
 * Global shortcut service (ADR 0014).
 *
 * Registers the launcher hotkey (default Control+Alt+K) with Electron's
 * globalShortcut module. If another app already holds the chord, registration
 * never fails silently: `shortcutOk` becomes false and a `shortcut:conflict`
 * event is broadcast so Settings can warn the user.
 */

import type { ShortcutStatus } from '@shared/types'

/** Minimal slice of Electron's globalShortcut API for dependency injection. */
export interface ShortcutRegistrar {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
  unregisterAll(): void
}

export interface ShortcutServiceDeps {
  registrar: ShortcutRegistrar
  onTrigger: () => void
  onStatus?: (status: ShortcutStatus) => void
  onSave?: (accelerator: string) => void
}

export interface ShortcutService {
  /** Registers the initial shortcut at startup. */
  init(accelerator: string): ShortcutStatus
  /** Changes the active shortcut, restoring the previous one on conflict. */
  setShortcut(accelerator: string): ShortcutStatus
  /** True when the configured shortcut is currently registered. */
  isOk(): boolean
  /** The currently active (or attempted) accelerator string. */
  accelerator(): string
  /** Releases all shortcuts registered by this service. */
  dispose(): void
}

function tryRegister(
  registrar: ShortcutRegistrar,
  accelerator: string,
  callback: () => void
): boolean {
  try {
    return registrar.register(accelerator, callback)
  } catch {
    // Electron throws a TypeError for malformed accelerator strings.
    return false
  }
}

export function createShortcutService(deps: ShortcutServiceDeps): ShortcutService {
  let current = ''
  let registered = false
  let ok = false

  const emit = (status: ShortcutStatus): void => {
    deps.onStatus?.(status)
  }

  return {
    init(accelerator: string): ShortcutStatus {
      const trimmed = accelerator.trim()
      current = trimmed
      if (trimmed === '') {
        registered = false
        ok = false
        const status: ShortcutStatus = { ok: false, conflict: true }
        emit(status)
        return status
      }

      const success = tryRegister(deps.registrar, trimmed, deps.onTrigger)
      registered = success
      ok = success
      const status: ShortcutStatus = { ok: success, conflict: !success }
      if (!success) emit(status)
      return status
    },

    setShortcut(accelerator: string): ShortcutStatus {
      const next = accelerator.trim()
      if (next === '') {
        const status: ShortcutStatus = { ok: false, conflict: true }
        emit(status)
        return status
      }

      if (next === current && registered) {
        ok = true
        const status: ShortcutStatus = { ok: true, conflict: false }
        emit(status)
        return status
      }

      const previous = current
      const wasRegistered = registered

      if (wasRegistered && previous !== '') {
        deps.registrar.unregister(previous)
        registered = false
      }

      const success = tryRegister(deps.registrar, next, deps.onTrigger)
      if (success) {
        current = next
        registered = true
        ok = true
        deps.onSave?.(next)
        const status: ShortcutStatus = { ok: true, conflict: false }
        emit(status)
        return status
      }

      // Restore the previous working chord so the user does not lose access
      // to the launcher when a new chord conflicts or is invalid. Keep `ok`
      // truthful about whether a working shortcut is currently registered.
      if (wasRegistered && previous !== '') {
        registered = tryRegister(deps.registrar, previous, deps.onTrigger)
      }
      ok = registered
      const status: ShortcutStatus = { ok: false, conflict: true }
      emit(status)
      return status
    },

    isOk(): boolean {
      return ok
    },

    accelerator(): string {
      return current
    },

    dispose(): void {
      if (registered && current !== '') {
        deps.registrar.unregister(current)
      }
      registered = false
      deps.registrar.unregisterAll()
    }
  }
}
