import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ICON,
  accentColor,
  chipStyle,
  formatWorkspaceEmoji,
  formatWorkspaceMonogram,
  iconKeyFor,
  initialsForName,
  parseWorkspaceIdentity
} from '../../src/renderer/src/ui/workspaceStyle'

describe('workspaceStyle identity helpers', () => {
  it('parses icon keys and falls back to folder for unknown keys', () => {
    expect(parseWorkspaceIdentity('code')).toEqual({ kind: 'icon', icon: 'code' })
    expect(parseWorkspaceIdentity('spark')).toEqual({ kind: 'icon', icon: 'spark' })
    expect(parseWorkspaceIdentity('unknown-icon')).toEqual({ kind: 'icon', icon: DEFAULT_ICON })
    expect(iconKeyFor('unknown-icon')).toBe(DEFAULT_ICON)
  })

  it('parses and formats monogram values', () => {
    expect(formatWorkspaceMonogram('ab')).toBe('text:AB')
    expect(formatWorkspaceMonogram('  xyz  ')).toBe('text:XY')
    expect(formatWorkspaceMonogram('   ')).toBe(DEFAULT_ICON)
    expect(parseWorkspaceIdentity('text:ds')).toEqual({ kind: 'monogram', text: 'DS' })
    expect(parseWorkspaceIdentity('text:')).toEqual({ kind: 'icon', icon: DEFAULT_ICON })
  })

  it('parses and formats emoji values', () => {
    expect(formatWorkspaceEmoji('🚀')).toBe('emoji:🚀')
    expect(formatWorkspaceEmoji('  🎨🔥 ')).toBe('emoji:🎨')
    expect(formatWorkspaceEmoji('')).toBe(DEFAULT_ICON)
    expect(parseWorkspaceIdentity('emoji:📚')).toEqual({ kind: 'emoji', emoji: '📚' })
    expect(parseWorkspaceIdentity('emoji:   ')).toEqual({ kind: 'icon', icon: DEFAULT_ICON })
  })

  it('derives initials from workspace names', () => {
    expect(initialsForName('Design System')).toBe('DS')
    expect(initialsForName('Alpha')).toBe('AL')
    expect(initialsForName('  ')).toBe('W')
    expect(initialsForName('a')).toBe('A')
  })

  it('returns matte chip styles and fallback accent color', () => {
    expect(accentColor('sky')).toBe('#4a8fd4')
    expect(accentColor('nonexistent')).toBe('#8c9bb0')
    expect(chipStyle('code', 'emerald')).toEqual({
      color: '#2f9e79',
      backgroundColor: '#2f9e791a',
      boxShadow: 'inset 0 0 0 1px #2f9e7938'
    })
  })
})
