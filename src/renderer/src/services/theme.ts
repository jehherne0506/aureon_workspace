/**
 * Applies the user's Appearance preferences to the document root (`<html>`):
 * - theme: "dark" | "light" class, data-theme, and color-scheme ("system" follows the OS)
 * - accent: CSS variables (--aureon-accent*, --color-sky-*) and data-accent
 * - density: "density-comfortable" | "density-compact" class and data-density
 */

export type ThemeChoice = 'system' | 'dark' | 'light'
export type DensityChoice = 'comfortable' | 'compact'

export interface AccentPalette {
  key: string
  label: string
  /** Primary accent colour (swatches, active rings, primary buttons). */
  base: string
  /** Lighter/hover shade. */
  light: string
  /** Darker shade for light-mode text and pressed states. */
  dark: string
  /** Text colour placed on top of `base` for crisp contrast. */
  fg: string
  /** Subtle tint background used for chips and active states. */
  soft: string
  /** Soft glow used under primary actions. */
  glow: string
  /** Subtle top-of-viewport ambient wash. */
  ambient: string
}

export const ACCENT_PALETTES = {
  slate: {
    key: 'slate',
    label: 'Slate',
    base: '#7b93c9',
    light: '#a3b8e6',
    dark: '#4a6294',
    fg: '#090b10',
    soft: 'rgba(123, 147, 201, 0.16)',
    glow: 'rgba(123, 147, 201, 0.30)',
    ambient: 'rgba(123, 147, 201, 0.12)'
  },
  sky: {
    key: 'sky',
    label: 'Sky',
    base: '#3898ec',
    light: '#60b0f4',
    dark: '#1d75c8',
    fg: '#08111a',
    soft: 'rgba(56, 152, 236, 0.15)',
    glow: 'rgba(56, 152, 236, 0.32)',
    ambient: 'rgba(56, 152, 236, 0.11)'
  },
  emerald: {
    key: 'emerald',
    label: 'Emerald',
    base: '#16a37a',
    light: '#34c79b',
    dark: '#0e8060',
    fg: '#061611',
    soft: 'rgba(22, 163, 122, 0.15)',
    glow: 'rgba(22, 163, 122, 0.30)',
    ambient: 'rgba(22, 163, 122, 0.10)'
  },
  amber: {
    key: 'amber',
    label: 'Amber',
    base: '#e5a00d',
    light: '#f5b83d',
    dark: '#c2810a',
    fg: '#111216',
    soft: 'rgba(229, 160, 13, 0.15)',
    glow: 'rgba(229, 160, 13, 0.28)',
    ambient: 'rgba(229, 160, 13, 0.09)'
  },
  rose: {
    key: 'rose',
    label: 'Rose',
    base: '#e54d6b',
    light: '#f2748d',
    dark: '#c43251',
    fg: '#ffffff',
    soft: 'rgba(229, 77, 107, 0.15)',
    glow: 'rgba(229, 77, 107, 0.30)',
    ambient: 'rgba(229, 77, 107, 0.10)'
  },
  violet: {
    key: 'violet',
    label: 'Violet',
    base: '#8b6ce8',
    light: '#a78ef2',
    dark: '#6d4ed1',
    fg: '#ffffff',
    soft: 'rgba(139, 108, 232, 0.16)',
    glow: 'rgba(139, 108, 232, 0.32)',
    ambient: 'rgba(139, 108, 232, 0.12)'
  }
} as const satisfies Record<string, AccentPalette>

export type AccentKey = keyof typeof ACCENT_PALETTES

export const ACCENT_OPTIONS: readonly AccentPalette[] = Object.values(ACCENT_PALETTES)

function isAccentKey(key: string): key is AccentKey {
  return Object.prototype.hasOwnProperty.call(ACCENT_PALETTES, key)
}

export function resolveDark(theme: string): boolean {
  if (theme === 'dark') return true
  if (theme === 'light') return false
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function applyTheme(theme: string): void {
  const root = document.documentElement
  const dark = resolveDark(theme)
  root.classList.toggle('dark', dark)
  root.classList.toggle('light', !dark)
  root.dataset.theme = dark ? 'dark' : 'light'
  root.style.colorScheme = dark ? 'dark' : 'light'
}

export function applyAccent(accent: string): void {
  const root = document.documentElement
  const palette = isAccentKey(accent) ? ACCENT_PALETTES[accent] : ACCENT_PALETTES.slate
  root.dataset.accent = palette.key
  root.style.setProperty('--aureon-accent', palette.base)
  root.style.setProperty('--aureon-accent-light', palette.light)
  root.style.setProperty('--aureon-accent-dark', palette.dark)
  root.style.setProperty('--aureon-accent-fg', palette.fg)
  root.style.setProperty('--aureon-accent-soft', palette.soft)
  root.style.setProperty('--aureon-accent-glow', palette.glow)
  root.style.setProperty('--aureon-ambient-glow', palette.ambient)
  // Drive Tailwind v4's primary sky tokens so buttons, focus rings and active
  // nav indicators across every screen reflect the chosen accent seamlessly.
  root.style.setProperty('--color-sky-500', palette.base)
  root.style.setProperty('--color-sky-400', palette.light)
  root.style.setProperty('--color-sky-600', palette.dark)
}

export function applyDensity(density: string): void {
  const root = document.documentElement
  const compact = density === 'compact'
  root.classList.toggle('density-compact', compact)
  root.classList.toggle('density-comfortable', !compact)
  root.dataset.density = compact ? 'compact' : 'comfortable'
}

export interface AppearanceSettings {
  theme: string
  accent: string
  density: string
}

export function applyAppearance(settings: AppearanceSettings): void {
  applyTheme(settings.theme)
  applyAccent(settings.accent)
  applyDensity(settings.density)
}

/**
 * Watches the OS colour-scheme preference and invokes `onChange` whenever it
 * flips. Returns an unsubscribe function.
 */
export function watchSystemTheme(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const listener = (): void => onChange()
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}
