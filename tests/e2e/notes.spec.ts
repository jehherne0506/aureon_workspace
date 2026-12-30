/**
 * P9 acceptance: Workspace Notes with focus objective, Next actions checklist,
 * debounced autosave, flush on navigation, interactive Markdown preview with
 * DOMPurify sanitization, and persistence across relaunch.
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

  test('autosaves notes, supports next-action checklist and interactive markdown preview, and persists across relaunch', async () => {
    const first = await launchAureon(dataDir)
    const page = first.page

    // Create a workspace with no note row yet.
    await page.getByTestId('home-empty-create').click()
    await page.getByTestId('workspace-dialog-name').fill('P9 notes')
    await page.getByTestId('workspace-dialog-save').click()
    await expect(page.getByTestId('workspace-title')).toHaveText('P9 notes')

    // Open the dedicated Notes tab.
    await page.getByTestId('workspace-tab-notes').click()

    // Empty fields and no saved timestamp before first save; plain text is default.
    const panel = page.getByTestId('notes-panel')
    await expect(panel).toBeVisible()
    await expect(panel.getByTestId('notes-objective')).toHaveValue('')
    await expect(panel.getByTestId('notes-next-action')).toHaveValue('')
    await expect(panel.getByTestId('notes-content')).toHaveValue('')
    await expect(panel.getByTestId('notes-saved-at')).toHaveCount(0)
    await expect(panel.getByTestId('notes-preview')).toHaveCount(0)

    // Fill Current objective and add two Next actions using Enter.
    await panel.getByTestId('notes-objective').fill('Ship P9 notes')
    await panel.getByTestId('notes-next-action').fill('First step')
    await panel.getByTestId('notes-next-action').press('Enter')
    await panel.getByTestId('notes-next-action').fill('Second step')
    await panel.getByTestId('notes-next-action').press('Enter')

    await expect(panel.getByTestId('next-action-item')).toHaveCount(2)
    // Mark the first next action done.
    await panel.getByTestId('next-action-checkbox').first().click()
    await expect(panel.getByTestId('next-action-checkbox').first()).toBeChecked()

    // Type Markdown with a task checkbox and an unsafe <script> tag.
    await panel
      .getByTestId('notes-content')
      .fill(
        'Remember **bold** text and <script>window.__xss = 1</script> safety.\n\n- [ ] Check preview toggle'
      )

    await expect(panel.getByTestId('notes-saved-at')).toHaveText(/Saved \d{2}:\d{2}/, {
      timeout: 5_000
    })

    // Toggle Preview: Markdown renders, <script> is stripped, and task checkbox toggles in place.
    await panel.getByTestId('notes-preview-toggle').click()
    const preview = panel.getByTestId('notes-preview')
    await expect(preview).toBeVisible()
    await expect(preview.locator('strong')).toHaveText('bold')
    await expect(preview.locator('script')).toHaveCount(0)
    await expect(preview).not.toContainText('window.__xss')

    const previewTask = preview.locator('input[type="checkbox"]').first()
    await expect(previewTask).not.toBeChecked()
    await previewTask.click()
    await expect(previewTask).toBeChecked()

    // Clicking the preview text returns to Write mode with the toggled task persisted.
    await preview.locator('strong').click()
    await expect(panel.getByTestId('notes-content')).toHaveValue(
      /^- \[x\] Check preview toggle$/m
    )

    // Add one more next action and navigate away immediately to verify flush.
    await panel.getByTestId('notes-next-action').fill('Flushed on navigate')
    await page.getByTestId('nav-workspaces').click()
    await expect(page.getByTestId('workspace-card')).toHaveCount(1)

    await first.app.close()

    // Restart against the same data folder: objective, checklist, notes, and timestamp persist.
    const second = await launchAureon(dataDir)
    await second.page.getByTestId('nav-workspaces').click()
    await second.page.getByTestId('workspace-card-open').click()
    await expect(second.page.getByTestId('workspace-title')).toHaveText('P9 notes')

    await second.page.getByTestId('workspace-tab-notes').click()
    const reloadedPanel = second.page.getByTestId('notes-panel')
    await expect(reloadedPanel.getByTestId('notes-objective')).toHaveValue('Ship P9 notes')
    await expect(reloadedPanel.getByTestId('next-action-item')).toHaveCount(3)
    await expect(reloadedPanel.getByTestId('next-action-checkbox').nth(0)).toBeChecked()
    await expect(reloadedPanel.getByTestId('next-action-text').nth(0)).toHaveValue('First step')
    await expect(reloadedPanel.getByTestId('next-action-text').nth(1)).toHaveValue('Second step')
    await expect(reloadedPanel.getByTestId('next-action-text').nth(2)).toHaveValue(
      'Flushed on navigate'
    )
    await expect(reloadedPanel.getByTestId('notes-content')).toHaveValue(
      /^- \[x\] Check preview toggle$/m
    )
    await expect(reloadedPanel.getByTestId('notes-saved-at')).toHaveText(/Saved \d{2}:\d{2}/)

    await second.app.close()
  })
})
