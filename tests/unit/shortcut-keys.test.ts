import { describe, expect, it } from 'vitest'
import {
  formatAcceleratorParts,
  keyEventToAccelerator,
  type KeyLikeEvent
} from '../../src/renderer/src/services/shortcutKeys'

function keyEvent(overrides: Partial<KeyLikeEvent>): KeyLikeEvent {
  return {
    key: '',
    code: '',
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...overrides
  }
}

describe('shortcut key recorder', () => {
  it('converts Ctrl+Alt+K into Electron accelerator syntax', () => {
    const result = keyEventToAccelerator(
      keyEvent({ key: 'k', code: 'KeyK', ctrlKey: true, altKey: true })
    )
    expect(result).toEqual({ kind: 'accelerator', accelerator: 'Control+Alt+K' })
  })

  it('uses physical code for Alt+letter combinations that emit dead/special characters', () => {
    const result = keyEventToAccelerator(
      keyEvent({ key: 'Dead', code: 'KeyP', ctrlKey: true, altKey: true, shiftKey: true })
    )
    expect(result).toEqual({ kind: 'accelerator', accelerator: 'Control+Alt+Shift+P' })
  })

  it('maps digits, Space, and function keys cleanly', () => {
    expect(
      keyEventToAccelerator(keyEvent({ key: ' ', code: 'Space', altKey: true }))
    ).toEqual({ kind: 'accelerator', accelerator: 'Alt+Space' })

    expect(
      keyEventToAccelerator(keyEvent({ key: '5', code: 'Digit5', ctrlKey: true, shiftKey: true }))
    ).toEqual({ kind: 'accelerator', accelerator: 'Control+Shift+5' })

    expect(
      keyEventToAccelerator(keyEvent({ key: 'F8', code: 'F8', ctrlKey: true, altKey: true }))
    ).toEqual({ kind: 'accelerator', accelerator: 'Control+Alt+F8' })
  })

  it('treats Escape alone as cancel and ignores lone modifier presses', () => {
    expect(keyEventToAccelerator(keyEvent({ key: 'Escape', code: 'Escape' }))).toEqual({
      kind: 'cancel'
    })
    expect(
      keyEventToAccelerator(keyEvent({ key: 'Control', code: 'ControlLeft', ctrlKey: true }))
    ).toEqual({ kind: 'ignore' })
  })

  it('rejects a non-modifier key pressed without Ctrl, Alt, or Shift', () => {
    const result = keyEventToAccelerator(keyEvent({ key: 'k', code: 'KeyK' }))
    expect(result.kind).toBe('invalid')
  })

  it('formats Electron accelerators into human-friendly keycap labels', () => {
    expect(formatAcceleratorParts('Control+Alt+K')).toEqual(['Ctrl', 'Alt', 'K'])
    expect(formatAcceleratorParts('CommandOrControl+Shift+Space')).toEqual([
      'Ctrl',
      'Shift',
      'Space'
    ])
  })
})
