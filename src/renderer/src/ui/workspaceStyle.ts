/**
 * How a Workspace's icon and accent keys are shown.
 *
 * The database stores keys ("folder", "sky"), never paths or colour values
 * (plan section 4). The renderer turns a key into a picture and a colour here.
 * Unknown keys fall back to the defaults so old data always renders.
 */

export const WORKSPACE_ICONS = [
  'folder',
  'code',
  'shield',
  'book',
  'briefcase',
  'flask',
  'terminal',
  'globe'
] as const

export type WorkspaceIconKey = (typeof WORKSPACE_ICONS)[number]

export const DEFAULT_ICON: WorkspaceIconKey = 'folder'
export const DEFAULT_ACCENT = 'slate'

export const WORKSPACE_ACCENTS = [
  { key: 'slate', color: '#94a3b8' },
  { key: 'sky', color: '#38bdf8' },
  { key: 'emerald', color: '#34d399' },
  { key: 'amber', color: '#fbbf24' },
  { key: 'rose', color: '#fb7185' },
  { key: 'violet', color: '#a78bfa' }
] as const

/** A key that is not in the list still renders: it uses the default icon. */
export function iconKeyFor(icon: string): WorkspaceIconKey {
  return (WORKSPACE_ICONS as readonly string[]).includes(icon)
    ? (icon as WorkspaceIconKey)
    : DEFAULT_ICON
}

/** The accent colour for a key; unknown keys use slate. */
export function accentColor(key: string): string {
  return WORKSPACE_ACCENTS.find((accent) => accent.key === key)?.color ?? '#94a3b8'
}

/** Inline style for an icon chip: accent-coloured glyph on a faint accent wash. */
export function chipStyle(icon: string, accent: string): Record<string, string> {
  const color = accentColor(accent)
  return { color, backgroundColor: `${color}1f`, boxShadow: `inset 0 0 0 1px ${color}40` }
}
