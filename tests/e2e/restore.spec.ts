/**
 * P11 acceptance: Session Restore — preview, run, and report.
 *
 * Covers the full user flow in the real Electron app:
 *   1. Create a workspace with 2 applications (Notepad + a temp .exe),
 *      1 approved command, 1 unapproved command, and a Note.
 *   2. Save a Session.
 *   3. Delete the temp .exe on disk and remove Notepad from the live workspace.
 *   4. Open Restore from Home's Continue working card.
 *   5. Verify Preview groups: Will open, Will run, Will ask, Missing (with reason).
 *   6. Run Restore, approve the unapproved command when prompted, and verify
 *      the final report: Session Note at the top, 3 opened, 1 failed (missing),
 *      Partially completed.
 *   7. Verify the live workspace was not modified by Restore.
 *
 * Run `npm run build` before `npm run e2e`.
 */
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchAureon, makeDataDir } from './helpers'

function notepadPids(): number[] {
  const result = spawnSync(
    'tasklist.exe',
    ['/FI', 'IMAGENAME eq notepad.exe', '/FO', 'CSV', '/NH'],
    { encoding: 'utf8', windowsHide: true }
  )
  const pids: number[] = []
  for (const line of (result.stdout ?? '').split(/\r?\n/)) {
    const match = /^"notepad\.exe","(\d+)"/i.exec(line.trim())
    if (match?.[1] !== undefined) pids.push(Number(match[1]))
  }
  return pids
}

function closeNotepad(already: number[]): void {
  for (const pid of notepadPids()) {
    if (already.includes(pid)) continue
    spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true })
  }
}

test.describe('session restore: preview, run, and report', () => {
  test.describe.configure({ timeout: 120_000 })

  let dataDir: string
  let notepadBefore: number[]

  test.beforeEach(() => {
    dataDir = makeDataDir()
    notepadBefore = notepadPids()
  })

  test.afterEach(() => {
    closeNotepad(notepadBefore)
    try {
      rmSync(dataDir, { recursive: true, force: true })
    } catch {
      // A still-closing Electron process can hold the folder briefly on Windows.
    }
  })

  test('previews grouped items, prompts unapproved commands, reports counts with Note, and leaves workspace unchanged', async () => {
    // Create a temporary dummy .exe on disk that we will delete after saving the Session.
    const tempExe = join(dataDir, 'temp-tool.exe')
    writeFileSync(tempExe, 'placeholder')

    const { app, page } = await launchAureon(dataDir)

    // 1. Create workspace
    await page.getByTestId('home-empty-create').click()
    await page.getByTestId('workspace-dialog-name').fill('Dev Restore')
    await page.getByTestId('workspace-dialog-save').click()
    await expect(page.getByTestId('workspace-title')).toHaveText('Dev Restore')

    // 2. Add 2 applications: Notepad and Temp Tool
    await page.getByTestId('workspace-tab-applications').click()
    await page.getByTestId('add-application-button').click()
    await page.getByTestId('app-editor-name').fill('Notepad')
    await page.getByTestId('app-editor-exe').fill('C:/Windows/System32/notepad.exe')
    await page.getByTestId('app-editor-save').click()
    await expect(page.getByTestId('application-editor')).toHaveCount(0)

    await page.getByTestId('add-application-button').click()
    await page.getByTestId('app-editor-name').fill('Temp Tool')
    await page.getByTestId('app-editor-exe').fill(tempExe)
    await page.getByTestId('app-editor-save').click()
    await expect(page.getByTestId('application-editor')).toHaveCount(0)

    // 3. Add 1 approved command and 1 unapproved command
    await page.getByTestId('workspace-tab-commands').click()
    await page.getByTestId('add-command-button').click()
    await page.getByTestId('command-editor-name').fill('Approved Echo')
    await page.getByTestId('command-editor-script').fill('echo approved-ok')
    await page.getByTestId('command-editor-autorun').check()
    await page.getByTestId('command-editor-save').click()
    await expect(page.getByTestId('command-editor')).toHaveCount(0)

    await page.getByTestId('add-command-button').click()
    await page.getByTestId('command-editor-name').fill('Ask Echo')
    await page.getByTestId('command-editor-script').fill('echo asked-ok')
    await expect(page.getByTestId('command-editor-autorun')).not.toBeChecked()
    await page.getByTestId('command-editor-save').click()
    await expect(page.getByTestId('command-editor')).toHaveCount(0)

    // 4. Fill Note and save a Session
    await page.getByTestId('workspace-tab-overview').click()
    const notes = page.getByTestId('notes-panel')
    await notes.getByTestId('notes-objective').fill('Finish P11 restore')
    await notes.getByTestId('notes-next-action').fill('Check restore report')
    await notes.getByTestId('notes-content').fill('Frozen note for restore.')

    await page.getByTestId('save-session-button').click()
    const saveDialog = page.getByTestId('session-save-dialog')
    await expect(saveDialog).toBeVisible()
    await saveDialog.getByTestId('session-save-name').fill('Dev Restore — Snapshot')
    await saveDialog.getByTestId('session-save-submit').click()
    await expect(saveDialog).toHaveCount(0)

    // 5. Delete temp-tool.exe on disk AND delete Notepad from the live workspace
    rmSync(tempExe, { force: true })
    await page.getByTestId('workspace-tab-applications').click()
    await page
      .locator('[data-testid="item-row"][data-item-name="Notepad"]')
      .getByTestId('item-remove')
      .click()
    await page.getByTestId('confirm-accept').click()
    await expect(page.locator('[data-testid="item-row"][data-item-name="Notepad"]')).toHaveCount(0)

    // 6. Open Restore from Home's Continue working card
    await page.getByTestId('nav-home').click()
    await expect(page.getByTestId('continue-card')).toBeVisible()
    await page.getByTestId('continue-restore').click()

    const dialog = page.getByTestId('restore-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByTestId('restore-group-will-open')).toContainText('Notepad')
    await expect(dialog.getByTestId('restore-group-will-run')).toContainText('Approved Echo')
    await expect(dialog.getByTestId('restore-group-will-ask')).toContainText('Ask Echo')
    await expect(dialog.getByTestId('restore-group-missing')).toContainText('Temp Tool')
    await expect(dialog.getByTestId('restore-missing-reason')).toContainText(
      'Application file not found on disk'
    )

    // 7. Confirm Restore; unapproved command prompts via CommandApprovalDialog
    //    without "Always allow" because Restore never edits the workspace.
    await dialog.getByTestId('restore-confirm').click()

    const approval = page.getByTestId('command-approval-dialog')
    await expect(approval).toBeVisible({ timeout: 15_000 })
    await expect(approval.getByTestId('command-approval-name')).toContainText('Ask Echo')
    await expect(approval.getByTestId('command-approval-script')).toHaveText('echo asked-ok')
    await expect(approval.getByTestId('command-approval-always')).toHaveCount(0)
    await approval.getByTestId('command-approval-once').click()
    await expect(approval).toHaveCount(0)

    // 8. Final report shows Session's Note at the top and the exact counts
    await expect(dialog.getByTestId('restore-report-counts')).toBeVisible({ timeout: 15_000 })
    await expect(dialog.getByTestId('restore-report-note')).toContainText('Finish P11 restore')
    await expect(dialog.getByTestId('restore-report-note')).toContainText('Check restore report')
    await expect(dialog.getByTestId('restore-count-opened')).toHaveText('3')
    await expect(dialog.getByTestId('restore-count-failed')).toHaveText('1')
    await expect(dialog.getByTestId('restore-count-skipped')).toHaveText('0')
    await expect(dialog.getByTestId('launch-status')).toHaveText('Partially completed')

    // Close dialog
    await dialog.getByTestId('restore-done').click()
    await expect(dialog).toHaveCount(0)

    // 9. Live workspace was NOT edited: Notepad is still absent from Applications
    await page.getByTestId('nav-workspaces').click()
    await page
      .locator('[data-testid="workspace-card"][data-workspace-name="Dev Restore"]')
      .getByTestId('workspace-card-open')
      .click()
    await page.getByTestId('workspace-tab-applications').click()
    await expect(page.locator('[data-testid="item-row"][data-item-name="Notepad"]')).toHaveCount(0)

    closeNotepad(notepadBefore)
    await app.close()
  })
})
