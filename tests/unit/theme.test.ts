// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACCENT_PALETTES,
  applyAccent,
  applyAppearance,
  applyDensity,
  applyTheme,
  resolveDark
} from '../../src/renderer/src/services/theme'

function mockMatchMedia(matches: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }))
  })
}

describe('theme, accent, and density', () => {
  beforeEach(() => {
    document.documentElement.className = ''
    document.documentElement.removeAttribute('style')
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.removeAttribute('data-accent')
    document.documentElement.removeAttribute('data-density')
    mockMatchMedia(true)
  })

  it('resolves dark, light, and system themes', () => {
    expect(resolveDark('dark')).toBe(true)
    expect(resolveDark('light')).toBe(false)

    mockMatchMedia(true)
    expect(resolveDark('system')).toBe(true)

    mockMatchMedia(false)
    expect(resolveDark('system')).toBe(false)
  })

  it('applies dark and light classes and color-scheme to <html>', () => {
    applyTheme('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.documentElement.classList.contains('light')).toBe(false)
    expect(document.documentElement.dataset.theme).toBe('dark')

    applyTheme('light')
    expect(document.documentElement.classList.contains('light')).toBe(true)
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('applies accent CSS variables and falls back to slate for unknown keys', () => {
    applyAccent('emerald')
    expect(document.documentElement.dataset.accent).toBe('emerald')
    expect(document.documentElement.style.getPropertyValue('--aureon-accent')).toBe(
      ACCENT_PALETTES.emerald.base
    )

    applyAccent('unknown-color')
    expect(document.documentElement.dataset.accent).toBe('slate')
    expect(document.documentElement.style.getPropertyValue('--aureon-accent')).toBe(
      ACCENT_PALETTES.slate.base
    )
  })

  it('applies comfortable and compact density classes to <html>', () => {
    applyDensity('compact')
    expect(document.documentElement.classList.contains('density-compact')).toBe(true)
    expect(document.documentElement.classList.contains('density-comfortable')).toBe(false)
    expect(document.documentElement.dataset.density).toBe('compact')

    applyDensity('comfortable')
    expect(document.documentElement.classList.contains('density-comfortable')).toBe(true)
    expect(document.documentElement.classList.contains('density-compact')).toBe(false)
    expect(document.documentElement.dataset.density).toBe('comfortable')
  })

  it('applies all three appearance preferences together', () => {
    applyAppearance({ theme: 'light', accent: 'violet', density: 'compact' })
    expect(document.documentElement.classList.contains('light')).toBe(true)
    expect(document.documentElement.dataset.accent).toBe('violet')
    expect(document.documentElement.classList.contains('density-compact')).toBe(true)
  })
})
