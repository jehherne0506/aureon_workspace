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
  { key: 'sky', color: '#3898ec' },
  { key: 'emerald', color: '#16a37a' },
  { key: 'amber', color: '#e5a00d' },
  { key: 'rose', color: '#e54d6b' },
  { key: 'violet', color: '#8b6ce8' }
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

/** Inline style for an icon chip: crisp accent glyph, soft wash, 1px ring and subtle top sheen. */
export function chipStyle(icon: string, accent: string): Record<string, string> {
  const color = accentColor(accent)
  return {
    color,
    backgroundColor: `${color}18`,
    boxShadow: `inset 0 0 0 1px ${color}38, inset 0 1px 0 rgba(255, 255, 255, 0.08)`
  }
}
