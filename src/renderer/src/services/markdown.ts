/**
 * Renders basic Markdown for a Workspace Note preview and strips unsafe HTML.
 *
 * Raw HTML typed into the Notes field is never trusted: `marked` turns the
 * Markdown into HTML, then `DOMPurify` removes scripts, event handlers,
 * `javascript:` URLs and embedded active tags before Vue renders it.
 */
import DOMPurify from 'dompurify'
import { Marked } from 'marked'

const parser = new Marked({
  gfm: true,
  breaks: true,
  async: false
})

const SANITIZE_CONFIG = {
  FORBID_TAGS: ['style', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'button', 'select']
}

/** Parses Markdown to sanitized HTML safe for `v-html`. */
export function renderMarkdown(source: string): string {
  if (source.trim() === '') return ''
  const rawHtml = parser.parse(source) as string
  return DOMPurify.sanitize(rawHtml, SANITIZE_CONFIG)
}
