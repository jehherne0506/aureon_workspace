/**
 * P5 acceptance: the workspace detail with its item editors.
 *
 * Each test launches the real built app (out/) against its own temporary data
 * folder. Run `npm run build` before `npm run e2e`.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { launchAureon, makeDataDir } from './helpers'

test.describe('workspace items', () => {
  let dataDir: string
  let realFolder: string

  test.beforeEach(() => {
    dataDir = makeDataDir()
    // A folder that really exists on this machine for the happy path.
    realFolder = mkdtempSync(join(tmpdir(), 'aureon-folder-'))
  })

  test.afterEach(() => {
    for (const folder of [dataDir, realFolder]) {
      try {
        rmSync(folder, { recursive: true, force: true })
      } catch {
        // A still-closing Electron process can hold the folder for a moment.
      }
    }
  })

  async function createWorkspace(page: Page, name: string): Promise<void> {
    await page.getByTestId('home-empty-create').click()
    await page.getByTestId('workspace-dialog-name').fill(name)
    await page.getByTestId('workspace-dialog-save').click()
    await expect(page.getByTestId('workspace-title')).toHaveText(name)
  }

  test('adds items of each kind, warns on missing paths, rejects bad input, and keeps order across a restart', async () => {
    // ---------------------------------------------------------------------
    // First run: add an application, a folder and a website.
    // ---------------------------------------------------------------------
    const first = await launchAureon(dataDir)
    const page = first.page
    await createWorkspace(page, 'P5 items')

    // The detail view has the six tabs.
    for (const tab of ['overview', 'applications', 'resources', 'commands', 'notes', 'sessions']) {
      await expect(page.getByTestId(`workspace-tab-${tab}`)).toBeVisible()
    }
    await expect(page.getByTestId('overview-sessions')).toBeVisible()
    await page.getByTestId('workspace-tab-notes').click()
    await expect(page.getByTestId('notes-panel')).toBeVisible()

    // --- Applications -----------------------------------------------------
    await page.getByTestId('workspace-tab-applications').click()
    await expect(page.getByTestId('applications-empty')).toBeVisible()

    await page.getByTestId('add-application-button').click()
    await expect(page.getByTestId('application-editor')).toBeVisible()
    await page.getByTestId('app-editor-name').fill('Notepad')
    await page.getByTestId('app-editor-exe').fill('C:/Windows/System32/notepad.exe')
    await page.getByTestId('app-editor-args').fill('C:/notes.txt\n--flag')
    await page.getByTestId('app-editor-save').click()
    await expect(page.getByTestId('application-editor')).toHaveCount(0)

    // Arguments are one per line and show as a space-separated line.
    let rows = page.getByTestId('item-row')
    await expect(rows).toHaveCount(1)
    await expect(page.getByTestId('item-name')).toHaveText('Notepad')
    await expect(page.getByTestId('item-summary')).toContainText(
      'C:/Windows/System32/notepad.exe C:/notes.txt --flag'
    )

    // A second application, with a delay, lands after the first.
    await page.getByTestId('add-application-button').click()
    await page.getByTestId('app-editor-name').fill('Editor')
    await page.getByTestId('app-editor-exe').fill('C:/Windows/System32/notepad.exe')
    await page.getByTestId('app-editor-delay').fill('250')
    await page.getByTestId('app-editor-save').click()
    await expect(page.getByTestId('item-name')).toHaveText(['Notepad', 'Editor'])
    await expect(rows.nth(1)).toContainText('250 ms delay')

    // A bad delay is rejected by the form and nothing is saved.
    await page.getByTestId('add-application-button').click()
    await page.getByTestId('app-editor-name').fill('Bad delay')
    await page.getByTestId('app-editor-exe').fill('C:/Windows/System32/notepad.exe')
    await page.getByTestId('app-editor-delay').fill('later')
    await page.getByTestId('app-editor-save').click()
    await expect(page.getByTestId('app-editor-error')).toContainText('Delay must be a whole number')
    await page.getByTestId('app-editor-cancel').click()
    await expect(page.getByTestId('application-editor')).toHaveCount(0)
    await expect(rows).toHaveCount(2)

    // Move the second application up; disable the first one.
    const notepadRow = page.locator('[data-testid="item-row"][data-item-name="Notepad"]')
    const editorRow = page.locator('[data-testid="item-row"][data-item-name="Editor"]')
    await editorRow.getByTestId('item-move-up').click()
    await expect(page.getByTestId('item-name')).toHaveText(['Editor', 'Notepad'])
    await notepadRow.getByTestId('item-enabled').click()
    await expect(notepadRow).toHaveAttribute('data-enabled', 'false')
    await expect(notepadRow.getByTestId('item-disabled-badge')).toBeVisible()

    // --- Folders ----------------------------------------------------------
    await page.getByTestId('workspace-tab-resources').click()
    await expect(page.getByTestId('folders-empty')).toBeVisible()

    await page.getByTestId('add-folder-button').click()
    await expect(page.getByTestId('folder-editor')).toBeVisible()
    await page.getByTestId('folder-editor-name').fill('Portfolio')
    await page.getByTestId('folder-editor-path').fill(realFolder)
    await page.getByTestId('folder-editor-description').fill('Working copy')
    await page.getByTestId('folder-editor-save').click()
    await expect(page.getByTestId('folder-editor')).toHaveCount(0)
    await expect(page.locator('[data-testid="item-row"][data-item-name="Portfolio"]')).toBeVisible()

    // A folder that does not exist is saved with a warning badge and Fix path.
    await page.getByTestId('add-folder-button').click()
    await page.getByTestId('folder-editor-name').fill('Missing docs')
    await page.getByTestId('folder-editor-path').fill('C:/no/such/folder-p5')
    await page.getByTestId('folder-editor-save').click()
    await expect(page.getByTestId('folder-editor')).toHaveCount(0)

    const missingRow = page.locator('[data-testid="item-row"][data-item-name="Missing docs"]')
    await expect(missingRow.getByTestId('item-warning')).toContainText(
      'Folder not found: C:/no/such/folder-p5'
    )
    await expect(missingRow.getByTestId('item-fix')).toBeVisible()
    // The good folder has no warning badge.
    await expect(
      page.locator('[data-testid="item-row"][data-item-name="Portfolio"]').getByTestId('item-warning')
    ).toHaveCount(0)

    // Fix path reopens the editor on the same item; saving the real folder clears the badge.
    await missingRow.getByTestId('item-fix').click()
    await expect(page.getByTestId('folder-editor')).toBeVisible()
    await expect(page.getByTestId('folder-editor-path')).toHaveValue('C:/no/such/folder-p5')
    await page.getByTestId('folder-editor-path').fill(realFolder)
    await page.getByTestId('folder-editor-save').click()
    await expect(page.getByTestId('folder-editor')).toHaveCount(0)
    await expect(
      page.locator('[data-testid="item-row"][data-item-name="Missing docs"]').getByTestId('item-warning')
    ).toHaveCount(0)

    // A relative folder path is rejected by the form.
    await page.getByTestId('add-folder-button').click()
    await page.getByTestId('folder-editor-name').fill('Relative')
    await page.getByTestId('folder-editor-path').fill('Documents/portfolio')
    await page.getByTestId('folder-editor-save').click()
    await expect(page.getByTestId('folder-editor-error')).toContainText('Path must be absolute')
    await page.getByTestId('folder-editor-cancel').click()
    await expect(page.getByTestId('folder-editor')).toHaveCount(0)

    // --- Websites ---------------------------------------------------------
    await expect(page.getByTestId('websites-empty')).toBeVisible()
    await page.getByTestId('add-website-button').click()
    await expect(page.getByTestId('website-editor')).toBeVisible()
    await page.getByTestId('website-editor-name').fill('TryHackMe')
    await page.getByTestId('website-editor-url').fill('javascript:alert(1)')
    await page.getByTestId('website-editor-save').click()
    await expect(page.getByTestId('website-editor-error')).toContainText('http:// or https://')
    // Nothing was saved: fixing the URL saves the same form.
    await page.getByTestId('website-editor-url').fill('github.com')
    await page.getByTestId('website-editor-save').click()
    await expect(page.getByTestId('website-editor-error')).toContainText('URL is not valid')
    await page.getByTestId('website-editor-url').fill('https://tryhackme.com')
    await expect(page.getByTestId('website-editor-browser')).toHaveValue('default')
    await page.getByTestId('website-editor-save').click()
    await expect(page.getByTestId('website-editor')).toHaveCount(0)
    await expect(page.getByTestId('websites-list').getByTestId('item-row')).toHaveCount(1)
    await expect(page.getByTestId('websites-list').getByTestId('item-name')).toHaveText('TryHackMe')

    // Changing the browser to a named one is saved too.
    await page.getByTestId('websites-list').getByTestId('item-edit').click()
    await page.getByTestId('website-editor-browser').selectOption('edge')
    await page.getByTestId('website-editor-save').click()
    await expect(page.getByTestId('websites-list').getByTestId('item-summary')).toContainText('edge')

    await first.app.close()

    // ---------------------------------------------------------------------
    // Second run: every item is still there, in the same order.
    // ---------------------------------------------------------------------
    const second = await launchAureon(dataDir)
    const again = second.page
    await again.getByTestId('nav-workspaces').click()
    await again.getByTestId('workspace-card-open').click()
    await expect(again.getByTestId('workspace-title')).toHaveText('P5 items')
    await expect(again.getByTestId('workspace-meta')).toContainText('5 items')

    await again.getByTestId('workspace-tab-applications').click()
    await expect(again.getByTestId('item-name')).toHaveText(['Editor', 'Notepad'])
    await expect(
      again.locator('[data-testid="item-row"][data-item-name="Notepad"]')
    ).toHaveAttribute('data-enabled', 'false')

    await again.getByTestId('workspace-tab-resources').click()
    await expect(again.getByTestId('folders-list').getByTestId('item-name')).toHaveText([
      'Portfolio',
      'Missing docs'
    ])
    await expect(again.getByTestId('item-warning')).toHaveCount(0)
    await expect(again.getByTestId('websites-list').getByTestId('item-name')).toHaveText('TryHackMe')

    await second.app.close()
  })

  test('duplicating a workspace copies its items', async () => {
    const { app, page } = await launchAureon(dataDir)
    await createWorkspace(page, 'Source')

    await page.getByTestId('workspace-tab-applications').click()
    await page.getByTestId('add-application-button').click()
    await page.getByTestId('app-editor-name').fill('Notepad')
    await page.getByTestId('app-editor-exe').fill('C:/Windows/System32/notepad.exe')
    await page.getByTestId('app-editor-save').click()
    await expect(page.getByTestId('item-row')).toHaveCount(1)

    await page.getByTestId('workspace-tab-resources').click()
    await page.getByTestId('add-folder-button').click()
    await page.getByTestId('folder-editor-name').fill('Portfolio')
    await page.getByTestId('folder-editor-path').fill(realFolder)
    await page.getByTestId('folder-editor-save').click()
    await expect(page.getByTestId('folders-list').getByTestId('item-row')).toHaveCount(1)

    await page.getByTestId('nav-workspaces').click()
    await page.getByTestId('workspace-card-menu').click()
    await page.getByTestId('workspace-menu-duplicate').click()
    await expect(page.getByTestId('workspace-card')).toHaveCount(2)

    const copy = page.locator('[data-testid="workspace-card"]', { hasText: 'Source (copy)' })
    await copy.getByTestId('workspace-card-open').click()
    await expect(page.getByTestId('workspace-title')).toHaveText('Source (copy)')

    await page.getByTestId('workspace-tab-applications').click()
    await expect(page.getByTestId('item-name')).toHaveText('Notepad')
    await page.getByTestId('workspace-tab-resources').click()
    await expect(page.getByTestId('folders-list').getByTestId('item-name')).toHaveText('Portfolio')

    await app.close()
  })
})
