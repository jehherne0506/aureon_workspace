/**
 * Renders basic Markdown for a Workspace Note preview and strips unsafe HTML.
 *
 * Raw HTML typed into the Notes field is never trusted: `marked` turns the
 * Markdown into HTML, then `DOMPurify` removes scripts, event handlers,
 * `javascript:` URLs and embedded active tags before Vue renders it.
 * Only `<input type="checkbox">` (produced by GFM task lists) is allowed.
 */
import DOMPurify from 'dompurify'
import { Marked } from 'marked'

const parser = new Marked({
  gfm: true,
  breaks: true,
  async: false
})

const SANITIZE_CONFIG = {
  FORBID_TAGS: ['style', 'iframe', 'object', 'embed', 'form', 'textarea', 'button', 'select']
}

let hookInstalled = false

interface SanitizedElementLike {
  nodeName: string
  parentNode: { removeChild(child: unknown): unknown } | null
  attributes: ArrayLike<{ name: string }>
  getAttribute(name: string): string | null
  removeAttribute(name: string): void
}

function ensureSanitizeHook(): void {
  if (hookInstalled) return
  hookInstalled = true
  DOMPurify.addHook('uponSanitizeElement', (node) => {
    if (node.nodeName === 'INPUT') {
      const el = node as unknown as SanitizedElementLike
      if (el.getAttribute('type')?.toLowerCase() !== 'checkbox') {
        el.parentNode?.removeChild(el)
        return
      }
      // Remove `disabled` so task checkboxes can be toggled in editable preview,
      // and strip everything except `type` and `checked`.
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase()
        if (name !== 'type' && name !== 'checked') {
          el.removeAttribute(attr.name)
        }
      }
    }
  })
}

/** Parses Markdown to sanitized HTML safe for `v-html`. */
export function renderMarkdown(source: string): string {
  if (source.trim() === '') return ''
  ensureSanitizeHook()
  const rawHtml = parser.parse(source) as string
  return DOMPurify.sanitize(rawHtml, SANITIZE_CONFIG)
}

const TASK_LINE = /^(\s*[-*+]\s+\[)([ xX])(\]\s+.*)$/
const FENCE_LINE = /^\s*(`{3,}|~{3,})/

/**
 * Toggles the Nth GFM task list item (`- [ ]` <-> `- [x]`) in a Markdown string,
 * ignoring lines inside fenced code blocks.
 */
export function toggleMarkdownTask(source: string, taskIndex: number): string {
  if (taskIndex < 0) return source
  const lines = source.split('\n')
  let inFence = false
  let seen = 0

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? ''
    if (FENCE_LINE.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue

    const match = TASK_LINE.exec(line)
    if (match !== null) {
      if (seen === taskIndex) {
        const nextMark = (match[2] ?? ' ').toLowerCase() === 'x' ? ' ' : 'x'
        lines[i] = `${match[1] ?? ''}${nextMark}${match[3] ?? ''}`
        return lines.join('\n')
      }
      seen += 1
    }
  }
  return source
}
