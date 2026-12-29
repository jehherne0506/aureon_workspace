import { describe, expect, it, vi } from 'vitest'
import type { ShortcutStatus } from '@shared/types'
import {
  createShortcutService,
  type ShortcutRegistrar
} from '../../src/main/services/shortcuts'

function fakeRegistrar(taken: Set<string> = new Set()): {
  registrar: ShortcutRegistrar
  active: Map<string, () => void>
} {
  const active = new Map<string, () => void>()
  const registrar: ShortcutRegistrar = {
    register(accelerator, callback) {
      if (accelerator === 'INVALID_CHORD') {
        throw new TypeError('Invalid accelerator')
      }
      if (taken.has(accelerator) || active.has(accelerator)) return false
      active.set(accelerator, callback)
      return true
    },
    unregister(accelerator) {
      active.delete(accelerator)
    },
    unregisterAll() {
      active.clear()
    }
  }
  return { registrar, active }
}

describe('shortcut service', () => {
  it('registers the initial shortcut and triggers the callback', () => {
    const { registrar, active } = fakeRegistrar()
    const onTrigger = vi.fn()
    const statuses: ShortcutStatus[] = []
    const service = createShortcutService({
      registrar,
      onTrigger,
      onStatus: (s) => statuses.push(s)
    })

    const result = service.init('Control+Alt+K')
    expect(result).toEqual({ ok: true, conflict: false })
    expect(service.isOk()).toBe(true)
    expect(service.accelerator()).toBe('Control+Alt+K')
    expect(statuses).toEqual([])

    active.get('Control+Alt+K')?.()
    expect(onTrigger).toHaveBeenCalledTimes(1)
  })

  it('reports a conflict when the initial shortcut is already taken', () => {
    const { registrar } = fakeRegistrar(new Set(['Control+Alt+K']))
    const statuses: ShortcutStatus[] = []
    const service = createShortcutService({
      registrar,
      onTrigger: vi.fn(),
      onStatus: (s) => statuses.push(s)
    })

    const result = service.init('Control+Alt+K')
    expect(result).toEqual({ ok: false, conflict: true })
    expect(service.isOk()).toBe(false)
    expect(statuses).toEqual([{ ok: false, conflict: true }])
  })

  it('re-registers on change, saves the new chord, and unregisters the old one', () => {
    const { registrar, active } = fakeRegistrar()
    const onSave = vi.fn()
    const statuses: ShortcutStatus[] = []
    const service = createShortcutService({
      registrar,
      onTrigger: vi.fn(),
      onSave,
      onStatus: (s) => statuses.push(s)
    })

    service.init('Control+Alt+K')
    const result = service.setShortcut('Control+Alt+Shift+K')

    expect(result).toEqual({ ok: true, conflict: false })
    expect(service.isOk()).toBe(true)
    expect(service.accelerator()).toBe('Control+Alt+Shift+K')
    expect(active.has('Control+Alt+K')).toBe(false)
    expect(active.has('Control+Alt+Shift+K')).toBe(true)
    expect(onSave).toHaveBeenCalledWith('Control+Alt+Shift+K')
    expect(statuses).toEqual([{ ok: true, conflict: false }])
  })

  it('restores the previous working shortcut and reports conflict when the new chord is taken or invalid', () => {
    const { registrar, active } = fakeRegistrar(new Set(['Control+Alt+Space']))
    const onSave = vi.fn()
    const statuses: ShortcutStatus[] = []
    const service = createShortcutService({
      registrar,
      onTrigger: vi.fn(),
      onSave,
      onStatus: (s) => statuses.push(s)
    })

    service.init('Control+Alt+K')
    const taken = service.setShortcut('Control+Alt+Space')
    expect(taken).toEqual({ ok: false, conflict: true })
    // The previous chord was restored, so isOk() stays true while the status reports conflict.
    expect(service.isOk()).toBe(true)
    expect(active.has('Control+Alt+K')).toBe(true)
    expect(onSave).not.toHaveBeenCalled()

    const invalid = service.setShortcut('INVALID_CHORD')
    expect(invalid).toEqual({ ok: false, conflict: true })
    expect(active.has('Control+Alt+K')).toBe(true)
    expect(statuses).toEqual([
      { ok: false, conflict: true },
      { ok: false, conflict: true }
    ])
  })

  it('unregisters everything on dispose', () => {
    const { registrar, active } = fakeRegistrar()
    const service = createShortcutService({ registrar, onTrigger: vi.fn() })
    service.init('Control+Alt+K')
    expect(active.size).toBe(1)

    service.dispose()
    expect(active.size).toBe(0)
  })
})
