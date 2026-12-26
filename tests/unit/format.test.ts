import { describe, expect, it } from 'vitest'
import {
  excerpt,
  formatDateTime,
  formatWhen,
  itemCountLabel,
  lastOpenedLabel
} from '../../src/renderer/src/services/format'

describe('format helpers', () => {
  it('returns an empty string for a value that is not a date', () => {
    expect(formatDateTime('not a date')).toBe('')
    expect(formatWhen('not a date')).toBe('')
  })

  it('formats a real timestamp in local time', () => {
    const text = formatDateTime('2026-12-26T10:00:00.000Z')
    expect(text).not.toBe('')
    expect(text).toContain('2026')
  })

  it('says Never when a workspace has never been opened', () => {
    expect(formatWhen(null)).toBe('Never')
    expect(lastOpenedLabel(null)).toBe('Not opened yet')
    expect(lastOpenedLabel('2026-12-26T10:00:00.000Z')).toMatch(/^Last opened /)
  })

  it('calls the current moment Just now and counts recent minutes', () => {
    expect(formatWhen(new Date().toISOString())).toBe('Just now')
    expect(formatWhen(new Date(Date.now() - 5 * 60_000).toISOString())).toBe('5 min ago')
  })

  it('falls back to a date for an old timestamp', () => {
    expect(formatWhen(new Date(Date.now() - 400 * 86_400_000).toISOString())).toMatch(/2025/)
  })

  it('counts items in words', () => {
    expect(itemCountLabel(0)).toBe('0 items')
    expect(itemCountLabel(1)).toBe('1 item')
    expect(itemCountLabel(4)).toBe('4 items')
  })

  it('collapses whitespace and cuts a long note', () => {
    expect(excerpt('  line one\n\nline two  ')).toBe('line one line two')
    const long = excerpt('word '.repeat(60), 40)
    expect(long.length).toBeLessThanOrEqual(40)
    expect(long.endsWith('…')).toBe(true)
  })
})
