/**
 * P10 acceptance: Sessions — save (with suggested name and immediate Note
 * flush), snapshot isolation after workspace edits/deletions, Workspace
 * Sessions tab & Overview Last sessions card, Sessions list grouped by
 * workspace with search & pin-first ordering, Session detail with read-only
 * Note and item capability indicators, rename, and delete.
 *
 * Run `npm run build` before `npm run e2e`.
 */
import { rmSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { launchAureon, makeDataDir } from './helpers'

test.describe('sessions: save, list, detail, and snapshot isolation', () => {
  test.describe.configure({ timeout: 120_000 })

  let dataDir: string

  test.beforeEach(() => {
    dataDir = makeDataDir()
  })

  test.afterEach(() => {
    try {
      rmSync(dataDir, { recursive: true, force: true })
    } catch {
      // A closing Electron instance can hold the folder briefly on Windows.
    }
  })

  test('saves a frozen session, keeps Notepad and Note after workspace edits, and supports search, pin, rename, and delete', async () => {
    const { app, page } = await launchAureon(dataDir)

    // 1. Create workspace "Development"
    await page.getByTestId('home-empty-create').click()
    await page.getByTestId('workspace-dialog-name').fill('Development')
    await page.getByTestId('workspace-dialog-save').click()
    await expect(page.getByTestId('workspace-title')).toHaveText('Development')

    // 2. Add Notepad application
    await page.getByTestId('workspace-tab-applications').click()
    await page.getByTestId('add-application-button').click()
    await page.getByTestId('app-editor-name').fill('Notepad')
    await page.getByTestId('app-editor-exe').fill('C:/Windows/System32/notepad.exe')
    await page.getByTestId('app-editor-save').click()
    await expect(page.getByTestId('application-editor')).toHaveCount(0)

    // 3. Add one approved command and one unapproved command
    await page.getByTestId('workspace-tab-commands').click()
    await page.getByTestId('add-command-button').click()
    await page.getByTestId('command-editor-name').fill('Dev server')
    await page.getByTestId('command-editor-script').fill('npm run dev')
    await page.getByTestId('command-editor-autorun').check()
    await page.getByTestId('command-editor-save').click()
    await expect(page.getByTestId('command-editor')).toHaveCount(0)

    await page.getByTestId('add-command-button').click()
    await page.getByTestId('command-editor-name').fill('Deploy check')
    await page.getByTestId('command-editor-script').fill('npm test')
    await expect(page.getByTestId('command-editor-autorun')).not.toBeChecked()
    await page.getByTestId('command-editor-save').click()
    await expect(page.getByTestId('command-editor')).toHaveCount(0)

    // 4. Fill Note on Notes tab and immediately click "Save session" without waiting 500 ms
    await page.getByTestId('workspace-tab-notes').click()
    const notes = page.getByTestId('notes-panel')
    await notes.getByTestId('notes-objective').fill('Ship P10')
    await notes.getByTestId('notes-next-action').fill('Verify frozen Notepad')
    await notes.getByTestId('notes-content').fill('Frozen **session** note.')

    await page.getByTestId('save-session-button').click()
    const saveDialog = page.getByTestId('session-save-dialog')
    await expect(saveDialog).toBeVisible()

    // Suggested name matches "<Workspace> — <d MMM>" and offers the objective suggestion chip
    await expect(saveDialog.getByTestId('session-save-name')).toHaveValue(
      /^Development — \d{1,2} [A-Z][a-z]{2}$/
    )
    await expect(saveDialog).toContainText('Development — Ship P10')

    await saveDialog.getByTestId('session-save-name').fill('Development — First freeze')
    await saveDialog.getByTestId('session-save-description').fill('Before deleting Notepad')
    await saveDialog.getByTestId('session-save-submit').click()
    await expect(saveDialog).toHaveCount(0)

    // Overview "Last sessions" card and Sessions tab reflect the saved session
    await page.getByTestId('workspace-tab-overview').click()
    await expect(page.getByTestId('overview-sessions-list')).toContainText(
      'Development — First freeze'
    )
    await page.getByTestId('workspace-tab-sessions').click()
    await expect(page.getByTestId('workspace-sessions-list')).toContainText(
      'Development — First freeze'
    )

    // 5. Mutate the live workspace: delete Notepad and overwrite the Note!
    await page.getByTestId('workspace-tab-applications').click()
    await page
      .locator('[data-testid="item-row"][data-item-name="Notepad"]')
      .getByTestId('item-remove')
      .click()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('applications-empty')).toBeVisible()

    await page.getByTestId('workspace-tab-notes').click()
    await notes.getByTestId('notes-objective').fill('Post-delete objective')

    // Save a second session after the edits so we can test pinned ordering too
    await page.getByTestId('save-session-button').click()
    await page.getByTestId('session-save-name').fill('Development — After delete')
    await page.getByTestId('session-save-submit').click()
    await expect(page.getByTestId('session-save-dialog')).toHaveCount(0)

    // 6. Create a second workspace + session to verify grouping on /sessions
    await page.getByTestId('nav-workspaces').click()
    await page.getByTestId('new-workspace-button').click()
    await page.getByTestId('workspace-dialog-name').fill('University')
    await page.getByTestId('workspace-dialog-save').click()
    await page
      .locator('[data-testid="workspace-card"][data-workspace-name="University"]')
      .getByTestId('workspace-card-open')
      .click()
    await page.getByTestId('save-session-button').click()
    await page.getByTestId('session-save-name').fill('University — Lecture 5')
    await page.getByTestId('session-save-submit').click()
    await expect(page.getByTestId('session-save-dialog')).toHaveCount(0)

    // 7. Browse /sessions: grouped by workspace, search, and pin-first ordering
    await page.getByTestId('nav-sessions').click()
    await expect(page.getByTestId('session-workspace-group')).toHaveCount(2)
    await expect(page.getByTestId('session-card')).toHaveCount(3)

    // Search by description finds only "Development — First freeze"
    await page.getByTestId('session-search').fill('Before deleting')
    await expect(page.getByTestId('session-card')).toHaveCount(1)
    await expect(page.getByTestId('session-card-name').first()).toHaveText(
      'Development — First freeze'
    )
    await page.getByTestId('session-search').fill('')
    await expect(page.getByTestId('session-card')).toHaveCount(3)

    // Pin "Development — First freeze" (older) so it rises above "Development — After delete" (newer)
    const devGroup = page.locator(
      '[data-testid="session-workspace-group"][data-workspace-name="Development"]'
    )
    await expect(devGroup.getByTestId('session-card-name').nth(0)).toHaveText(
      'Development — After delete'
    )
    await devGroup
      .locator('[data-testid="session-card"][data-session-name="Development — First freeze"]')
      .getByTestId('session-card-pin')
      .click()
    await expect(devGroup.getByTestId('session-card-name').nth(0)).toHaveText(
      'Development — First freeze'
    )
    await expect(
      devGroup
        .locator('[data-testid="session-card"][data-session-name="Development — First freeze"]')
        .getByTestId('session-card-pinned')
    ).toBeVisible()

    // 8. Open Session detail: verify Notepad, capabilities, and frozen Note survived workspace deletion
    await devGroup
      .locator('[data-testid="session-card"][data-session-name="Development — First freeze"]')
      .getByTestId('session-card-open')
      .click()

    await expect(page.getByTestId('session-title')).toHaveText('Development — First freeze')
    await expect(page.getByTestId('session-meta')).toContainText('Development')
    await expect(page.getByTestId('session-meta')).toContainText('3 items')
    await expect(page.getByTestId('session-pinned-badge')).toBeVisible()

    // Frozen Note fields
    const readonlyNote = page.getByTestId('session-note-section').getByTestId('notes-panel')
    await expect(readonlyNote.getByTestId('notes-objective')).toHaveText('Ship P10')
    await expect(readonlyNote.getByTestId('notes-next-actions')).toContainText(
      'Verify frozen Notepad'
    )
    await expect(readonlyNote.getByTestId('notes-content')).toContainText(
      'Frozen **session** note.'
    )

    // Frozen items and capability badges
    const notepadRow = page.locator('[data-testid="session-item-row"][data-item-name="Notepad"]')
    await expect(notepadRow).toBeVisible()
    await expect(notepadRow.getByTestId('session-item-summary')).toContainText(
      'C:/Windows/System32/notepad.exe'
    )
    await expect(notepadRow.getByTestId('session-item-capability')).toHaveText('Reopens')

    const approvedRow = page.locator(
      '[data-testid="session-item-row"][data-item-name="Dev server"]'
    )
    await expect(approvedRow.getByTestId('session-item-capability')).toHaveText(
      'Command — approved, will run'
    )

    const askRow = page.locator('[data-testid="session-item-row"][data-item-name="Deploy check"]')
    await expect(askRow.getByTestId('session-item-capability')).toHaveText('Command — will ask')

    // 9. Rename via More menu
    await page.getByTestId('session-more-button').click()
    await page.getByTestId('session-menu-rename').click()
    await expect(page.getByTestId('session-rename-dialog')).toBeVisible()
    await page.getByTestId('session-rename-input').fill('Development — Morning milestone')
    await page.getByTestId('session-rename-submit').click()
    await expect(page.getByTestId('session-rename-dialog')).toHaveCount(0)
    await expect(page.getByTestId('session-title')).toHaveText('Development — Morning milestone')

    // 10. Delete via More menu and verify it is removed from /sessions
    await page.getByTestId('session-more-button').click()
    await page.getByTestId('session-menu-delete').click()
    await expect(page.getByTestId('confirm-dialog')).toBeVisible()
    await page.getByTestId('confirm-accept').click()

    await expect(page.getByTestId('sessions-view')).toBeVisible()
    await expect(page.getByTestId('session-card')).toHaveCount(2)
    await expect(page.getByTestId('sessions-view')).not.toContainText(
      'Development — Morning milestone'
    )

    await app.close()
  })
})
