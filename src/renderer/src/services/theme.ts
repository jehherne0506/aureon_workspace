/**
 * Puts the theme preference on the document root: the <html> element carries
 * the class "dark" or "light". "system" follows the OS setting.
 *
 * P4 only sets the class; the light styles arrive with Settings (P13).
 */

export function resolveDark(theme: string): boolean {
  if (theme === 'dark') return true
  if (theme === 'light') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function applyTheme(theme: string): void {
  const root = document.documentElement
  const dark = resolveDark(theme)
  root.classList.toggle('dark', dark)
  root.classList.toggle('light', !dark)
}
