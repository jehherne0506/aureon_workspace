/**
 * P4 acceptance: the Workspaces list.
 *
 * Each test launches the real built app (out/) against its own temporary data
 * folder. Run `npm run build` before `npm run e2e`.
 */
import { rmSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { launchAureon, makeDataDir } from './helpers'

test.describe('workspaces', () => {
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

  test('first run shows the empty state, creates a workspace, and keeps it after a restart', async () => {
    const first = await launchAureon(dataDir)
    const page = first.page

    // A fresh database: Home explains what a workspace is.
    await expect(page.getByTestId('home-empty-state')).toContainText('Create your first workspace')

    await page.getByTestId('home-empty-create').click()
    await expect(page.getByTestId('workspace-dialog')).toBeVisible()
    await page.getByTestId('workspace-dialog-name').fill('Dev test')
    await page.getByTestId('workspace-dialog-description').fill('Apps for development')
    await page.getByTestId('workspace-dialog-save').click()

    // Creating from Home opens the new workspace.
    await expect(page.getByTestId('workspace-title')).toHaveText('Dev test')

    // It is listed on the Workspaces screen.
    await page.getByTestId('nav-workspaces').click()
    await expect(page.getByTestId('workspace-card')).toHaveCount(1)
    await expect(page.getByTestId('workspace-card-name')).toHaveText('Dev test')
    await expect(page.getByTestId('workspace-card')).toContainText('Apps for development')

    await first.app.close()

    // Restart against the same data folder: the workspace is still there.
    const second = await launchAureon(dataDir)
    await second.page.getByTestId('nav-workspaces').click()
    await expect(second.page.getByTestId('workspace-card')).toHaveCount(1)
    await expect(second.page.getByTestId('workspace-card-name')).toHaveText('Dev test')
    await second.app.close()
  })

  test('duplicates, favourites and deletes a workspace from the list', async () => {
    const { app, page } = await launchAureon(dataDir)

    await page.getByTestId('nav-workspaces').click()
    await page.getByTestId('new-workspace-button').click()
    await page.getByTestId('workspace-dialog-name').fill('Cybersecurity')
    await page.getByTestId('workspace-dialog-save').click()
    await expect(page.getByTestId('workspace-card')).toHaveCount(1)

    // Duplicate: a second card named "<name> (copy)".
    await page.getByTestId('workspace-card-menu').click()
    await page.getByTestId('workspace-card-menu-list').waitFor()
    await page.getByTestId('workspace-menu-duplicate').click()
    await expect(page.getByTestId('workspace-card')).toHaveCount(2)
    await expect(page.getByTestId('workspace-card-name').nth(1)).toHaveText('Cybersecurity (copy)')

    // Delete the copy, with the confirmation dialog.
    const copy = page.locator('[data-testid="workspace-card"]', { hasText: 'Cybersecurity (copy)' })
    await copy.getByTestId('workspace-card-menu').click()
    await page.getByTestId('workspace-menu-delete').click()
    await expect(page.getByTestId('confirm-dialog')).toBeVisible()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('workspace-card')).toHaveCount(1)
    await expect(page.getByTestId('workspace-card-name')).toHaveText('Cybersecurity')

    // Favourite: the card is marked, and Home shows it as a shortcut.
    await page.getByTestId('workspace-card-menu').click()
    await page.getByTestId('workspace-menu-favourite').click()
    await expect(page.getByTestId('workspace-card-favourite')).toBeVisible()

    await page.getByTestId('nav-home').click()
    const favourite = page.getByTestId('favourite-card')
    await expect(favourite).toHaveCount(1)
    await expect(favourite).toContainText('Cybersecurity')

    await app.close()
  })

  test('edits, archives and searches', async () => {
    const { app, page } = await launchAureon(dataDir)

    await page.getByTestId('nav-workspaces').click()
    for (const name of ['Alpha', 'Beta']) {
      await page.getByTestId('new-workspace-button').click()
      await page.getByTestId('workspace-dialog-name').fill(name)
      await page.getByTestId('workspace-dialog-save').click()
      await expect(page.getByTestId('workspace-card')).toHaveCount(name === 'Alpha' ? 1 : 2)
    }

    // Edit Alpha through the dialog: rename, change icon and accent.
    const alpha = page.locator('[data-testid="workspace-card"]', { hasText: 'Alpha' })
    await alpha.getByTestId('workspace-card-menu').click()
    await page.getByTestId('workspace-menu-edit').click()
    await expect(page.getByTestId('workspace-dialog')).toBeVisible()
    await page.getByTestId('workspace-dialog-name').fill('Alpha edited')
    await page.getByTestId('workspace-dialog-mode-icon').click()
    await page.getByTestId('workspace-dialog-icon-code').click()
    await page.getByTestId('workspace-dialog-accent-sky').click()
    await page.getByTestId('workspace-dialog-save').click()
    await expect(page.getByTestId('workspace-card-name').first()).toHaveText('Alpha edited')

    // Search narrows the list.
    await page.getByTestId('workspace-search').fill('bet')
    await expect(page.getByTestId('workspace-card')).toHaveCount(1)
    await expect(page.getByTestId('workspace-card-name')).toHaveText('Beta')
    await page.getByTestId('workspace-search').fill('')

    // Archive hides a workspace by default; "Show archived" brings it back.
    await alpha.getByTestId('workspace-card-menu').click()
    await page.getByTestId('workspace-menu-archive').click()
    await expect(page.getByTestId('workspace-card')).toHaveCount(1)
    await page.getByTestId('show-archived-toggle').click()
    await expect(page.getByTestId('workspace-card')).toHaveCount(2)
    await expect(
      page.locator('[data-testid="workspace-card"][data-archived="true"]')
    ).toContainText('Alpha edited')

    await app.close()
  })
})
