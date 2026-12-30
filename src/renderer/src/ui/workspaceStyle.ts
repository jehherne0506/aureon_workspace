/**
 * How a Workspace's icon and accent keys are shown.
 *
 * The database stores short string keys inside `workspace.icon` (1..40 chars)
 * and `workspace.accent` ("slate", "sky", ...). To support monograms and
 * emojis with zero DB/IPC changes:
 *   - "text:<CHARS>"  -> monogram badge (1–2 uppercase characters)
 *   - "emoji:<EMOJI>" -> emoji badge
 *   - "<iconKey>"     -> outline AppIcon (unknown keys fall back to "folder")
 */

export const WORKSPACE_ICONS = [
  'folder',
  'code',
  'shield',
  'book',
  'briefcase',
  'flask',
  'terminal',
  'globe',
  'spark',
  'bookmark',
  'computer',
  'sun'
] as const

export type WorkspaceIconKey = (typeof WORKSPACE_ICONS)[number]

export const WORKSPACE_EMOJIS = [
  '💻',
  '📚',
  '🛡️',
  '🎨',
  '⚡',
  '🧪',
  '🗂️',
  '🧭',
  '🔧',
  '🌿',
  '📝',
  '🚀',
  '🎯',
  '🎧',
  '📐',
  '✦'
] as const

export type WorkspaceIdentity =
  | { kind: 'icon'; icon: WorkspaceIconKey }
  | { kind: 'monogram'; text: string }
  | { kind: 'emoji'; emoji: string }

export const DEFAULT_ICON: WorkspaceIconKey = 'folder'
export const DEFAULT_ACCENT = 'slate'

export const WORKSPACE_ACCENTS = [
  { key: 'slate', label: 'Slate', color: '#8c9bb0' },
  { key: 'sky', label: 'Cobalt', color: '#4a8fd4' },
  { key: 'emerald', label: 'Sage', color: '#2f9e79' },
  { key: 'amber', label: 'Ochre', color: '#d4942a' },
  { key: 'rose', label: 'Terracotta', color: '#cf556c' },
  { key: 'violet', label: 'Plum', color: '#8b6fd4' }
] as const

/** A key that is not in the list still renders: it uses the default icon. */
export function iconKeyFor(icon: string): WorkspaceIconKey {
  return (WORKSPACE_ICONS as readonly string[]).includes(icon)
    ? (icon as WorkspaceIconKey)
    : DEFAULT_ICON
}

/** Parses a stored `workspace.icon` value into icon, monogram, or emoji form. */
export function parseWorkspaceIdentity(value: string): WorkspaceIdentity {
  if (value.startsWith('text:')) {
    const text = value.slice(5).trim().toUpperCase().slice(0, 2)
    if (text.length > 0) return { kind: 'monogram', text }
  }
  if (value.startsWith('emoji:')) {
    const emoji = value.slice(6).trim()
    if (emoji.length > 0) return { kind: 'emoji', emoji }
  }
  return { kind: 'icon', icon: iconKeyFor(value) }
}

/** Encodes 1–2 uppercase characters for storage in `workspace.icon`. */
export function formatWorkspaceMonogram(text: string): string {
  const cleaned = text.trim().toUpperCase().slice(0, 2)
  return cleaned.length > 0 ? `text:${cleaned}` : DEFAULT_ICON
}

/** Encodes an emoji character for storage in `workspace.icon`. */
export function formatWorkspaceEmoji(emoji: string): string {
  const trimmed = emoji.trim()
  if (trimmed.length === 0) return DEFAULT_ICON
  // Extract the first grapheme cluster if Intl.Segmenter is available.
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    const first = segmenter.segment(trimmed)[Symbol.iterator]().next()
    if (!first.done && first.value.segment.length > 0) {
      return `emoji:${first.value.segment}`
    }
  }
  return `emoji:${Array.from(trimmed)[0] ?? ''}`
}

/** Derives 1–2 uppercase initials from a workspace name. */
export function initialsForName(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
  if (words.length === 0) return 'W'
  if (words.length === 1) {
    return (words[0] ?? 'W').slice(0, 2).toUpperCase()
  }
  const first = (words[0] ?? '').charAt(0)
  const second = (words[1] ?? '').charAt(0)
  return `${first}${second}`.toUpperCase() || 'W'
}

/** The accent colour for a key; unknown keys use slate. */
export function accentColor(key: string): string {
  return WORKSPACE_ACCENTS.find((accent) => accent.key === key)?.color ?? '#8c9bb0'
}

/** Matte editorial style for a workspace badge: soft pigment wash + crisp hairline ring. */
export function chipStyle(_icon: string, accent: string): Record<string, string> {
  const color = accentColor(accent)
  return {
    color,
    backgroundColor: `${color}1a`,
    boxShadow: `inset 0 0 0 1px ${color}38`
  }
}
