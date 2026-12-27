// @vitest-environment jsdom
/**
 * P9 acceptance: Markdown preview rendering, HTML sanitization, task toggling,
 * and Next actions checklist parsing/serialization.
 */
import { describe, expect, it } from 'vitest'
import { parseChecklist, serializeChecklist } from '../../src/renderer/src/services/checklist'
import { renderMarkdown, toggleMarkdownTask } from '../../src/renderer/src/services/markdown'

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

  it('renders GFM task checkboxes while stripping other input elements', () => {
    const html = renderMarkdown('- [ ] todo\n- [x] done\n\n<input type="text" value="nope">')
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('checked=""')
    expect(html).not.toContain('type="text"')
    expect(html).not.toContain('disabled')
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

describe('toggleMarkdownTask', () => {
  it('toggles the Nth task and ignores fenced code blocks', () => {
    const source = [
      '```md',
      '- [ ] inside code block',
      '```',
      '- [ ] first real task',
      '- [x] second real task'
    ].join('\n')

    const toggledFirst = toggleMarkdownTask(source, 0)
    expect(toggledFirst).toContain('- [ ] inside code block')
    expect(toggledFirst).toContain('- [x] first real task')
    expect(toggledFirst).toContain('- [x] second real task')

    const toggledSecond = toggleMarkdownTask(toggledFirst, 1)
    expect(toggledSecond).toContain('- [ ] second real task')
  })
})

describe('checklist', () => {
  it('parses legacy plain text and markdown checkboxes and serializes back cleanly', () => {
    const parsed = parseChecklist('Plain step\n- [x] Done step\n- [ ] Next step')
    expect(parsed.map((item) => ({ text: item.text, done: item.done }))).toEqual([
      { text: 'Plain step', done: false },
      { text: 'Done step', done: true },
      { text: 'Next step', done: false }
    ])

    expect(serializeChecklist(parsed)).toBe(
      '- [ ] Plain step\n- [x] Done step\n- [ ] Next step'
    )
  })
})
