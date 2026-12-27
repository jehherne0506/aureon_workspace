/**
 * P9 acceptance: Workspace Notes with debounced autosave, flush on navigation,
 * Markdown preview with DOMPurify sanitization, and persistence across relaunch.
 *
 * Each test launches the real built app (out/) against its own temporary
 * data folder. Run `npm run build` before `npm run e2e`.
 */
import { rmSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { launchAureon, makeDataDir } from './helpers'

test.describe('workspace notes', () => {
  test.describe.configure({ timeout: 90_000 })

  let dataDir: string

  test.beforeEach(() => {
    dataDir = makeDataDir()
  })

  test.afterEach(() => {
    try {
      rmSync(dataDir, { recursive: true, force: true })
    } catch {
      // A still-closing Electron process can hold the folder for a moment.
    }
  })

  test('autosaves notes, previews sanitized markdown, and persists across relaunch', async () => {
    const first = await launchAureon(dataDir)
    const page = first.page

    // Create a workspace with no note row yet.
    await page.getByTestId('home-empty-create').click()
    await page.getByTestId('workspace-dialog-name').fill('P9 notes')
    await page.getByTestId('workspace-dialog-save').click()
    await expect(page.getByTestId('workspace-title')).toHaveText('P9 notes')

    // Empty fields and no saved timestamp before first save; plain text is default.
    const panel = page.getByTestId('notes-panel')
    await expect(panel).toBeVisible()
    await expect(panel.getByTestId('notes-objective')).toHaveValue('')
    await expect(panel.getByTestId('notes-next-action')).toHaveValue('')
    await expect(panel.getByTestId('notes-content')).toHaveValue('')
    await expect(panel.getByTestId('notes-saved-at')).toHaveCount(0)
    await expect(panel.getByTestId('notes-preview')).toHaveCount(0)

    // Type in all three fields and wait for the 500 ms debounced autosave.
    await panel.getByTestId('notes-objective').fill('Ship P9 notes')
    await panel.getByTestId('notes-next-action').fill('Verify restart persistence')
    await panel
      .getByTestId('notes-content')
      .fill('Remember **bold** text and <script>window.__xss = 1</script> safety.')

    await expect(panel.getByTestId('notes-saved-at')).toHaveText(/^Saved \d{2}:\d{2}$/, {
      timeout: 5_000
    })

    // Toggle Preview: Markdown renders and <script> is stripped.
    await panel.getByTestId('notes-preview-toggle').click()
    const preview = panel.getByTestId('notes-preview')
    await expect(preview).toBeVisible()
    await expect(preview.locator('strong')).toHaveText('bold')
    await expect(preview.locator('script')).toHaveCount(0)
    await expect(preview).not.toContainText('window.__xss')

    // Toggle back to Plain text, edit again, and navigate away immediately to verify flush.
    await panel.getByTestId('notes-preview-toggle').click()
    await panel.getByTestId('notes-next-action').fill('Flushed on navigate')
    await page.getByTestId('nav-workspaces').click()
    await expect(page.getByTestId('workspace-card')).toHaveCount(1)

    await first.app.close()

    // Restart against the same data folder: the Note and its timestamp come back.
    const second = await launchAureon(dataDir)
    await second.page.getByTestId('nav-workspaces').click()
    await second.page.getByTestId('workspace-card-open').click()
    await expect(second.page.getByTestId('workspace-title')).toHaveText('P9 notes')

    const reloadedPanel = second.page.getByTestId('notes-panel')
    await expect(reloadedPanel.getByTestId('notes-objective')).toHaveValue('Ship P9 notes')
    await expect(reloadedPanel.getByTestId('notes-next-action')).toHaveValue('Flushed on navigate')
    await expect(reloadedPanel.getByTestId('notes-content')).toHaveValue(
      'Remember **bold** text and <script>window.__xss = 1</script> safety.'
    )
    await expect(reloadedPanel.getByTestId('notes-saved-at')).toHaveText(/^Saved \d{2}:\d{2}$/)

    await second.app.close()
  })
})
