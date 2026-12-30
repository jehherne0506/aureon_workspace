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
  /** Subtle tint used only for rare soft rings. */
  glow: string
  /** Unused in flat matte editorial mode; kept for API compatibility. */
  ambient: string
}

export const ACCENT_PALETTES = {
  slate: {
    key: 'slate',
    label: 'Slate',
    base: '#8c9bb0',
    light: '#b2bfd1',
    dark: '#54647a',
    fg: '#141311',
    soft: 'rgba(140, 155, 176, 0.14)',
    glow: 'rgba(140, 155, 176, 0.18)',
    ambient: 'transparent'
  },
  sky: {
    key: 'sky',
    label: 'Cobalt',
    base: '#4a8fd4',
    light: '#73ade4',
    dark: '#2c68a6',
    fg: '#101419',
    soft: 'rgba(74, 143, 212, 0.14)',
    glow: 'rgba(74, 143, 212, 0.18)',
    ambient: 'transparent'
  },
  emerald: {
    key: 'emerald',
    label: 'Sage',
    base: '#2f9e79',
    light: '#52b895',
    dark: '#1f7458',
    fg: '#0d1714',
    soft: 'rgba(47, 158, 121, 0.14)',
    glow: 'rgba(47, 158, 121, 0.18)',
    ambient: 'transparent'
  },
  amber: {
    key: 'amber',
    label: 'Ochre',
    base: '#d4942a',
    light: '#e3b054',
    dark: '#9c6a16',
    fg: '#14120e',
    soft: 'rgba(212, 148, 42, 0.15)',
    glow: 'rgba(212, 148, 42, 0.18)',
    ambient: 'transparent'
  },
  rose: {
    key: 'rose',
    label: 'Terracotta',
    base: '#cf556c',
    light: '#df7b8e',
    dark: '#9e384b',
    fg: '#faf7f2',
    soft: 'rgba(207, 85, 108, 0.14)',
    glow: 'rgba(207, 85, 108, 0.18)',
    ambient: 'transparent'
  },
  violet: {
    key: 'violet',
    label: 'Plum',
    base: '#8b6fd4',
    light: '#aa93e3',
    dark: '#6348ab',
    fg: '#faf7f2',
    soft: 'rgba(139, 111, 212, 0.14)',
    glow: 'rgba(139, 111, 212, 0.18)',
    ambient: 'transparent'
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
