/**
 * Text helpers the views share: local time labels and short excerpts.
 * Timestamps arrive as UTC ISO strings; everything shown here is local time.
 */

/** "18:04" — local 24-hour HH:MM time. Empty for a bad value. */
export function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${hours}:${minutes}`
}

/** "26 Dec 2026, 18:04" — the full local date and time. Empty for a bad value. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(date)
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

/**
 * A short local time label: "Just now", "12 min ago", "Today, 18:04",
 * "Yesterday, 18:04", "26 Dec", or "26 Dec 2026". "Never" for null.
 */
export function formatWhen(iso: string | null): string {
  if (iso === null || iso === '') return 'Never'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''

  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  if (diffMs >= 0 && diffMs < 60_000) return 'Just now'
  if (diffMs >= 0 && diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)} min ago`

  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(
    date
  )
  const dayDiff = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
  if (dayDiff === 0) return `Today, ${time}`
  if (dayDiff === 1) return `Yesterday, ${time}`

  const sameYear = now.getFullYear() === date.getFullYear()
  return new Intl.DateTimeFormat(
    undefined,
    sameYear
      ? { day: 'numeric', month: 'short' }
      : { day: 'numeric', month: 'short', year: 'numeric' }
  ).format(date)
}

/** "Not opened yet" or "Last opened …" for a Workspace card. */
export function lastOpenedLabel(iso: string | null): string {
  if (iso === null || iso === '') return 'Not opened yet'
  return `Last opened ${formatWhen(iso)}`
}

/** "1 item" or "3 items". */
export function itemCountLabel(count: number): string {
  return count === 1 ? '1 item' : `${count} items`
}

/** Collapses whitespace and cuts the text to `max` characters with an ellipsis. */
export function excerpt(text: string, max = 160): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  return `${clean.slice(0, max - 1).trimEnd()}…`
}
