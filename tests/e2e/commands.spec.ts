/**
 * P6 acceptance: commands — the editor, the first-run approval dialog, the
 * approval rules and the Running panel with Stop.
 *
 * Each test launches the real built app (out/) against its own temporary data
 * folder and runs real cmd.exe one-liners in a temporary working directory.
 * Run `npm run build` before `npm run e2e`.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { launchAureon, makeDataDir } from './helpers'

test.describe('commands', () => {
  let dataDir: string
  let workDir: string

  test.beforeEach(() => {
    dataDir = makeDataDir()
    workDir = mkdtempSync(join(tmpdir(), 'aureon-cmd-'))
  })

  test.afterEach(() => {
    for (const folder of [dataDir, workDir]) {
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

  test('adds a command, asks before the first run, remembers Always allow, and asks again after a script edit', async () => {
    const { app, page } = await launchAureon(dataDir)
    await createWorkspace(page, 'P6 commands')

    await page.getByTestId('workspace-tab-commands').click()
    await expect(page.getByTestId('commands-empty')).toBeVisible()
    await expect(page.getByTestId('commands-placeholder')).toHaveCount(0)

    // --- Add a short, unapproved command ---------------------------------
    await page.getByTestId('add-command-button').click()
    await expect(page.getByTestId('command-editor')).toBeVisible()
    await expect(page.getByTestId('command-editor-shell')).toHaveValue('cmd')
    await expect(page.getByTestId('command-editor-autorun')).not.toBeChecked()
    await page.getByTestId('command-editor-name').fill('Echo hello')
    await page.getByTestId('command-editor-script').fill('echo hello-p6')
    await page.getByTestId('command-editor-workdir').fill(workDir)
    // This one is meant to finish, so it must not outlive Aureon.
    await page.getByTestId('command-editor-keeprunning').uncheck()
    await page.getByTestId('command-editor-save').click()
    await expect(page.getByTestId('command-editor')).toHaveCount(0)

    const row = page.locator('[data-testid="item-row"][data-item-name="Echo hello"]')
    await expect(row).toBeVisible()
    await expect(row.getByTestId('item-summary')).toContainText('asks first')
    await expect(row.getByTestId('item-summary')).toContainText('ends with Aureon')

    // --- The first run asks: the dialog shows the exact text --------------
    await row.getByTestId('item-test').click()
    await expect(page.getByTestId('command-approval-dialog')).toBeVisible()
    await expect(page.getByTestId('command-approval-shell')).toHaveText('cmd.exe')
    await expect(page.getByTestId('command-approval-script')).toHaveText('echo hello-p6')
    await expect(page.getByTestId('command-approval-workdir')).toHaveText(workDir)

    // Cancel runs nothing.
    await page.getByTestId('command-approval-cancel').click()
    await expect(page.getByTestId('command-approval-dialog')).toHaveCount(0)
    await expect(page.getByTestId('toast')).toHaveCount(0)

    // Run once: it runs now, and still asks the next time.
    await row.getByTestId('item-test').click()
    await page.getByTestId('command-approval-once').click()
    await expect(page.getByTestId('command-approval-dialog')).toHaveCount(0)
    const toast = page.getByTestId('toast')
    await expect(toast).toHaveAttribute('data-kind', 'success')
    await expect(toast).toContainText('Echo hello')
    await expect(toast).toContainText('hello-p6')
    await expect(row.getByTestId('item-summary')).toContainText('asks first')

    await row.getByTestId('item-test').click()
    await expect(page.getByTestId('command-approval-dialog')).toBeVisible()

    // Always allow: it runs now, the approval is stored, the summary says so.
    await page.getByTestId('command-approval-always').click()
    await expect(page.getByTestId('command-approval-dialog')).toHaveCount(0)
    await expect(row.getByTestId('item-summary')).toContainText('always allowed')

    // The second run is silent: no dialog, just the result.
    await row.getByTestId('item-test').click()
    await expect(page.getByTestId('command-approval-dialog')).toHaveCount(0)
    await expect(toast).toContainText('hello-p6')
    await expect(row.getByTestId('item-summary')).toContainText('always allowed')

    // --- Editing the script clears the approval ---------------------------
    await row.getByTestId('item-edit').click()
    await expect(page.getByTestId('command-editor')).toBeVisible()
    await expect(page.getByTestId('command-editor-script')).toHaveValue('echo hello-p6')
    await expect(page.getByTestId('command-editor-autorun')).toBeChecked()
    await page.getByTestId('command-editor-script').fill('echo second-run')
    await expect(page.getByTestId('command-editor-autorun')).not.toBeChecked()
    await expect(page.getByTestId('command-editor-reapprove-hint')).toBeVisible()
    await page.getByTestId('command-editor-save').click()
    await expect(page.getByTestId('command-editor')).toHaveCount(0)

    await expect(row.getByTestId('item-summary')).toContainText('asks first')
    await expect(row.getByTestId('item-summary')).toContainText('echo second-run')

    // The edited command asks again, showing the new script.
    await row.getByTestId('item-test').click()
    await expect(page.getByTestId('command-approval-dialog')).toBeVisible()
    await expect(page.getByTestId('command-approval-script')).toHaveText('echo second-run')

    // Reload: the approval state and the command survived the restart.
    await page.getByTestId('command-approval-cancel').click()
    await app.close()

    const second = await launchAureon(dataDir)
    const again = second.page
    await again.getByTestId('nav-workspaces').click()
    await again.getByTestId('workspace-card-open').click()
    await again.getByTestId('workspace-tab-commands').click()
    const againRow = again.locator('[data-testid="item-row"][data-item-name="Echo hello"]')
    await expect(againRow.getByTestId('item-summary')).toContainText('echo second-run')
    await expect(againRow.getByTestId('item-summary')).toContainText('asks first')
    await second.app.close()
  })

  test('a Launch asks before an unapproved command runs, skips it on Cancel, and runs it silently after Always allow', async () => {
    const { app, page } = await launchAureon(dataDir)
    await createWorkspace(page, 'P6 launch')

    await page.getByTestId('workspace-tab-commands').click()
    await page.getByTestId('add-command-button').click()
    await page.getByTestId('command-editor-name').fill('Say hi')
    await page.getByTestId('command-editor-script').fill('echo launch-p6')
    await page.getByTestId('command-editor-keeprunning').uncheck()
    await page.getByTestId('command-editor-save').click()
    await expect(page.getByTestId('command-editor')).toHaveCount(0)

    // --- Launch with an unapproved command: it asks ----------------------
    await page.getByTestId('workspace-tab-overview').click()
    await page.getByTestId('launch-button').click()
    await expect(page.getByTestId('command-approval-dialog')).toBeVisible()
    await expect(page.getByTestId('command-approval-script')).toHaveText('echo launch-p6')

    // Cancel: the command is skipped and the Launch still reports.
    await page.getByTestId('command-approval-cancel').click()
    await expect(page.getByTestId('command-approval-dialog')).toHaveCount(0)
    await expect(page.getByTestId('launch-result')).toBeVisible()
    await expect(page.getByTestId('launch-summary')).toContainText('0 opened')
    await expect(page.getByTestId('launch-result')).toContainText('Say hi — skipped')
    await expect(page.getByTestId('launch-result')).toContainText('Not approved')

    // Always allow: the command runs and the approval is stored.
    await page.getByTestId('launch-button').click()
    await expect(page.getByTestId('command-approval-dialog')).toBeVisible()
    await page.getByTestId('command-approval-always').click()
    await expect(page.getByTestId('command-approval-dialog')).toHaveCount(0)
    await expect(page.getByTestId('launch-result')).toContainText('Say hi — opened')
    await expect(page.getByTestId('launch-result')).toContainText('launch-p6')
    await expect(page.getByTestId('launch-summary')).toContainText('1 opened')

    // The next Launch is silent: no dialog, the same result, a moment later.
    await page.getByTestId('launch-button').click()
    await page.waitForTimeout(1200)
    await expect(page.getByTestId('command-approval-dialog')).toHaveCount(0)
    await expect(page.getByTestId('launch-result')).toBeVisible()
    await expect(page.getByTestId('launch-result')).toContainText('Say hi — opened')
    await expect(page.getByTestId('launch-summary')).toContainText('1 opened')

    await app.close()
  })

  test('a kept-running command stays in the Running panel and Stop kills its tree', async () => {
    const { app, page } = await launchAureon(dataDir)
    await createWorkspace(page, 'P6 running')

    await page.getByTestId('workspace-tab-commands').click()
    await page.getByTestId('add-command-button').click()
    await page.getByTestId('command-editor-name').fill('Ping loop')
    await page.getByTestId('command-editor-script').fill('ping -n 20 127.0.0.1')
    // Already allowed, so the test button runs it without the dialog.
    await page.getByTestId('command-editor-autorun').check()
    await expect(page.getByTestId('command-editor-keeprunning')).toBeChecked()
    await page.getByTestId('command-editor-save').click()
    await expect(page.getByTestId('command-editor')).toHaveCount(0)

    const row = page.locator('[data-testid="item-row"][data-item-name="Ping loop"]')
    await row.getByTestId('item-test').click()
    await expect(page.getByTestId('command-approval-dialog')).toHaveCount(0)
    await expect(page.getByTestId('toast')).toContainText('keeps running after Aureon exits')

    // The Overview shows the owned process in the Running panel.
    await page.getByTestId('workspace-tab-overview').click()
    await expect(page.getByTestId('running-panel')).toBeVisible()
    const runningRow = page.locator('[data-testid="running-row"][data-item-name="Ping loop"]')
    await expect(runningRow).toBeVisible({ timeout: 5000 })
    const pid = Number(await runningRow.getAttribute('data-pid'))
    expect(Number.isInteger(pid) && pid > 0).toBe(true)
    expect(taskList(pid)).toContain(String(pid))

    // Stop kills the process tree: the panel empties and tasklist agrees.
    await runningRow.getByTestId('running-stop').click()
    await expect(page.getByTestId('running-empty')).toBeVisible({ timeout: 5000 })
    await expect
      .poll(() => taskList(pid).includes(String(pid)), { timeout: 5000 })
      .toBe(false)

    await app.close()
  })
})

/** `tasklist /FI "PID eq <pid>" /NH` output; empty when the pid is gone. */
function taskList(pid: number): string {
  const result = spawnSync('tasklist.exe', ['/FI', `PID eq ${pid}`, '/NH'], {
    encoding: 'utf8',
    windowsHide: true
  })
  return result.stdout ?? ''
}
