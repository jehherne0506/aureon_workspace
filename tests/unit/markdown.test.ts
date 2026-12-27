// @vitest-environment jsdom
/**
 * P9 acceptance: Markdown preview rendering and HTML sanitization.
 */
import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '../../src/renderer/src/services/markdown'

describe('renderMarkdown', () => {
  it('returns an empty string for blank input', () => {
    expect(renderMarkdown('')).toBe('')
    expect(renderMarkdown('   \n\t  ')).toBe('')
  })

  it('renders basic Markdown formatting', () => {
    const html = renderMarkdown('**bold** and *italic* and `code`')
    expect(html).toContain('<strong>bold</strong>')
    expect(html).toContain('<em>italic</em>')
    expect(html).toContain('<code>code</code>')
  })

  it('renders headings and lists', () => {
    const html = renderMarkdown('# Heading\n\n- first\n- second')
    expect(html).toContain('<h1>Heading</h1>')
    expect(html).toContain('<ul>')
    expect(html).toContain('<li>first</li>')
    expect(html).toContain('<li>second</li>')
  })

  it('strips script tags with DOMPurify', () => {
    const html = renderMarkdown('Hello <script>alert("xss")</script> **world**')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('alert(')
    expect(html).toContain('<strong>world</strong>')
  })

  it('strips inline event handlers and javascript: links', () => {
    const html = renderMarkdown(
      '<img src="x" onerror="alert(1)"> [click](javascript:alert(2))'
    )
    expect(html).not.toContain('onerror')
    expect(html).not.toContain('javascript:')
  })
})
