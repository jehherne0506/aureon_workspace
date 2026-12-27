/**
 * Parses and serializes the workspace's `next_action` text as a lightweight
 * checklist (`- [ ] ...` and `- [x] ...` lines).
 *
 * Plain text stored by earlier versions (or a single line without a checkbox
 * prefix) loads as an unchecked item, so no database migration is needed.
 */

export interface ChecklistItem {
  id: string
  text: string
  done: boolean
}

let nextLocalId = 0

function makeId(): string {
  nextLocalId += 1
  return `next-action-${nextLocalId}`
}

const CHECKBOX_LINE = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/
const BULLET_LINE = /^\s*[-*+]\s+(.*)$/

/** Turns stored `next_action` text into checklist items. */
export function parseChecklist(raw: string): ChecklistItem[] {
  const items: ChecklistItem[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '') continue

    const checkbox = CHECKBOX_LINE.exec(line)
    if (checkbox !== null) {
      const text = (checkbox[2] ?? '').trim()
      if (text !== '') {
        items.push({ id: makeId(), text, done: (checkbox[1] ?? '').toLowerCase() === 'x' })
      }
      continue
    }

    const bullet = BULLET_LINE.exec(line)
    if (bullet !== null) {
      const text = (bullet[1] ?? '').trim()
      if (text !== '') {
        items.push({ id: makeId(), text, done: false })
      }
      continue
    }

    items.push({ id: makeId(), text: trimmed, done: false })
  }
  return items
}

/** Turns checklist items back into the `next_action` string stored in SQLite. */
export function serializeChecklist(items: ChecklistItem[]): string {
  return items
    .map((item) => ({ text: item.text.trim(), done: item.done }))
    .filter((item) => item.text !== '')
    .map((item) => `- [${item.done ? 'x' : ' '}] ${item.text}`)
    .join('\n')
}
