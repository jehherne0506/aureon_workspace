/**
 * Converts browser KeyboardEvents into Electron globalShortcut accelerator
 * strings and formats accelerators into crisp keycap labels for the UI.
 */

export interface KeyLikeEvent {
  key: string
  code: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}

export type ShortcutCaptureResult =
  | { kind: 'accelerator'; accelerator: string }
  | { kind: 'cancel' }
  | { kind: 'ignore' }
  | { kind: 'invalid'; message: string }

const MODIFIER_KEYS = new Set([
  'Control',
  'Alt',
  'Shift',
  'Meta',
  'OS',
  'AltGraph'
])

const SPECIAL_CODE_MAP: Record<string, string> = {
  Space: 'Space',
  Tab: 'Tab',
  Enter: 'Return',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/'
}

function resolvePrimaryKey(event: KeyLikeEvent): string | null {
  if (/^Key[A-Z]$/.test(event.code)) {
    return event.code.slice(3)
  }
  if (/^Digit[0-9]$/.test(event.code)) {
    return event.code.slice(5)
  }
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.code)) {
    return event.code
  }
  if (event.code in SPECIAL_CODE_MAP) {
    return SPECIAL_CODE_MAP[event.code] ?? null
  }
  if (/^[a-zA-Z0-9]$/.test(event.key)) {
    return event.key.toUpperCase()
  }
  return null
}

/**
 * Interprets one keydown event during shortcut recording.
 * - Bare Escape cancels recording.
 * - Lone modifiers wait for the rest of the chord.
 * - Requires at least one modifier (Ctrl, Alt, Shift, or Super) so normal
 *   typing is never hijacked globally.
 */
export function keyEventToAccelerator(event: KeyLikeEvent): ShortcutCaptureResult {
  const hasModifier = event.ctrlKey || event.altKey || event.shiftKey || event.metaKey

  if (event.key === 'Escape' && !hasModifier) {
    return { kind: 'cancel' }
  }

  if (MODIFIER_KEYS.has(event.key)) {
    return { kind: 'ignore' }
  }

  const primary = resolvePrimaryKey(event)
  if (primary === null) {
    return { kind: 'invalid', message: 'That key cannot be used in a global shortcut.' }
  }

  if (!hasModifier) {
    return {
      kind: 'invalid',
      message: 'Include at least one modifier key (Ctrl, Alt, Shift, or Win).'
    }
  }

  const parts: string[] = []
  if (event.ctrlKey) parts.push('Control')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  if (event.metaKey) parts.push('Super')
  parts.push(primary)

  return { kind: 'accelerator', accelerator: parts.join('+') }
}

const DISPLAY_TOKEN_MAP: Record<string, string> = {
  Control: 'Ctrl',
  CmdOrCtrl: 'Ctrl',
  CommandOrControl: 'Ctrl',
  Super: 'Win',
  Meta: 'Win',
  Return: 'Enter',
  Up: '↑',
  Down: '↓',
  Left: '←',
  Right: '→'
}

/** Splits an Electron accelerator string into clean keycap labels. */
export function formatAcceleratorParts(accelerator: string): string[] {
  return accelerator
    .split('+')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => DISPLAY_TOKEN_MAP[part] ?? part)
}
