/**
 * P8 acceptance: the Launch experience — the Launch panel with every step,
 * the result summary and status word, a failed step's error expander with
 * Retry / Skip, Cancel while a Launch runs, the Sequential / Parallel
 * selector (per Launch, never saved) and the last-opened time.
 *
 * Each test launches the real built app (out/) against its own temporary
 * data folder. Run `npm run build` before `npm run e2e`.
 */
import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { launchAureon, makeDataDir, type RunningAureon } from './helpers'

/** `tasklist` pids of every running Notepad process. */
function notepadPids(): number[] {
  const result = spawnSync('tasklist.exe', ['/FI', 'IMAGENAME eq notepad.exe', '/FO', 'CSV', '/NH'], {
    encoding: 'utf8',
    windowsHide: true
  })
  const pids: number[] = []
  for (const line of (result.stdout ?? '').split(/\r?\n/)) {
    const match = /^"notepad\.exe","(\d+)"/i.exec(line.trim())
    if (match?.[1] !== undefined) pids.push(Number(match[1]))
  }
  return pids
}

/**
 * Closes the Notepad processes this test started (never one that was already
 * open). Call it BEFORE app.close(): on Windows the launched Notepad inherits
 * Playwright's stdio pipes from the app, and Playwright resolves app.close()
 * only when those pipes close.
 */
function closeNotepad(already: number[]): void {
  for (const pid of notepadPids()) {
    if (already.includes(pid)) continue
    spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true })
  }
}

test.describe('launch experience', () => {
  // A real Notepad launch takes a few seconds; a cold first start can take longer.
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
      // A still-closing Electron process can hold the folder for a moment.
    }
  })

  async function createWorkspace(page: Page, name: string): Promise<void> {
    await page.getByTestId('home-empty-create').click()
    await page.getByTestId('workspace-dialog-name').fill(name)
    await page.getByTestId('workspace-dialog-save').click()
    await expect(page.getByTestId('workspace-title')).toHaveText(name)
  }

  async function addApplication(
    page: Page,
    name: string,
    exePath: string,
    delayMs?: string
  ): Promise<void> {
    await page.getByTestId('workspace-tab-applications').click()
    await page.getByTestId('add-application-button').click()
    await expect(page.getByTestId('application-editor')).toBeVisible()
    await page.getByTestId('app-editor-name').fill(name)
    await page.getByTestId('app-editor-exe').fill(exePath)
    if (delayMs !== undefined) await page.getByTestId('app-editor-delay').fill(delayMs)
    await page.getByTestId('app-editor-save').click()
    await expect(page.getByTestId('application-editor')).toHaveCount(0)
    await expect(page.locator(`[data-testid="item-row"][data-item-name="${name}"]`)).toBeVisible()
  }

  function step(page: Page, name: string) {
    return page.locator(`[data-testid="launch-step"][data-step-name="${name}"]`)
  }

  /** Ends the app the way a user would, after letting go of what it opened. */
  async function quitApp(app: RunningAureon['app']): Promise<void> {
    closeNotepad(notepadBefore)
    await app.close()
  }

  test('one sequential launch of Notepad shows the step, the summary and the new last-opened time', async () => {
    const { app, page } = await launchAureon(dataDir)
    await createWorkspace(page, 'P8 launch')
    await addApplication(page, 'Notepad', 'C:/Windows/System32/notepad.exe')
    await page.getByTestId('workspace-tab-overview').click()

    // Before any Launch: no panel, Sequential chosen, never opened.
    await expect(page.getByTestId('launch-panel')).toHaveCount(0)
    await expect(page.getByTestId('launch-mode-sequential')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('launch-mode-parallel')).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByTestId('workspace-meta')).toContainText('Not opened yet')

    await page.getByTestId('launch-button').click()

    const panel = page.getByTestId('launch-panel')
    await expect(panel).toBeVisible()
    const notepad = step(page, 'Notepad')
    await expect(notepad).toBeVisible()
    // The step is listed from the start and ends opened.
    await expect(notepad).toBeVisible()
    await expect(notepad).toHaveAttribute('data-step-state', 'opened', { timeout: 20_000 })
    await expect(notepad.getByTestId('launch-step-label')).toHaveText('Notepad — opened')

    // The summary line: counts, seconds and the status word.
    await expect(page.getByTestId('launch-summary')).toContainText(
      '1 opened, 0 failed, 0 still running, in '
    )
    await expect(page.getByTestId('launch-summary')).toContainText('— Completed')
    await expect(page.getByTestId('launch-status')).toHaveText('Completed')
    await expect(page.getByTestId('launch-status')).toHaveAttribute('data-status', 'completed')
    await expect(page.getByTestId('launch-mode-label')).toHaveText('Sequential')
    // Nothing to cancel or retry once the Launch is over.
    await expect(page.getByTestId('launch-cancel')).toHaveCount(0)
    await expect(page.getByTestId('launch-step-retry')).toHaveCount(0)

    // last_opened_at moved: the workspace header and the Workspaces card follow.
    await expect(page.getByTestId('workspace-meta')).toContainText('Last opened Just now')
    await page.getByTestId('nav-workspaces').click()
    await expect(page.getByTestId('workspace-card')).toContainText('Last opened Just now')

    await quitApp(app)
  })

  test('a missing program fails its step with an expandable ENOENT error and the result is partially completed', async () => {
    const { app, page } = await launchAureon(dataDir)
    await createWorkspace(page, 'P8 partial')
    await addApplication(page, 'Notepad', 'C:/Windows/System32/notepad.exe')
    await addApplication(page, 'Missing app', 'C:/no/such/app.exe')
    await page.getByTestId('workspace-tab-overview').click()

    await page.getByTestId('launch-button').click()

    const missing = step(page, 'Missing app')
    const notepad = step(page, 'Notepad')
    await expect(missing).toHaveAttribute('data-step-state', 'failed', { timeout: 20_000 })
    await expect(notepad).toHaveAttribute('data-step-state', 'opened', { timeout: 20_000 })

    // The red row names the problem; the code is behind the expander.
    await expect(missing.getByTestId('launch-step-message')).toContainText(
      'Executable not found'
    )
    await expect(missing.getByTestId('launch-step-error')).toHaveCount(0)
    await missing.getByTestId('launch-step-error-toggle').click()
    await expect(missing.getByTestId('launch-step-error')).toContainText('ENOENT')
    await expect(missing.getByTestId('launch-step-error')).toContainText('C:/no/such/app.exe')
    await expect(missing.getByTestId('launch-step-error-toggle')).toHaveAttribute(
      'aria-expanded',
      'true'
    )

    // One opened, one failed: never Completed.
    await expect(page.getByTestId('launch-summary')).toContainText(
      '1 opened, 1 failed, 0 still running, in '
    )
    await expect(page.getByTestId('launch-summary')).toContainText('— Partially completed')
    await expect(page.getByTestId('launch-status')).toHaveText('Partially completed')
    await expect(page.getByTestId('launch-status')).toHaveAttribute('data-status', 'partially-completed')

    // Retry and Skip sit on the failed step only.
    await expect(missing.getByTestId('launch-step-retry')).toBeVisible()
    await expect(missing.getByTestId('launch-step-skip')).toBeVisible()
    await expect(notepad.getByTestId('launch-step-retry')).toHaveCount(0)
    await expect(notepad.getByTestId('launch-step-skip')).toHaveCount(0)

    // Skip leaves the step out; the Launch is still not Completed.
    await missing.getByTestId('launch-step-skip').click()
    await expect(missing).toHaveAttribute('data-step-state', 'skipped')
    await expect(page.getByTestId('launch-summary')).toContainText(
      '1 opened, 0 failed, 1 skipped, 0 still running'
    )
    await expect(page.getByTestId('launch-summary')).toContainText('— Partially completed')
    await expect(page.getByTestId('launch-step-skip')).toHaveCount(0)

    await quitApp(app)
  })

  test('Cancel stops a Launch that is waiting, and the mode choice is per Launch only', async () => {
    const { app, page } = await launchAureon(dataDir)
    await createWorkspace(page, 'P8 cancel')
    // A 2 s delay keeps the step pending, so Cancel lands before anything spawns.
    await addApplication(page, 'Slow app', 'C:/Windows/System32/notepad.exe', '2000')
    await page.getByTestId('workspace-tab-overview').click()

    // Choose Parallel for this Launch only.
    await page.getByTestId('launch-mode-parallel').click()
    await expect(page.getByTestId('launch-mode-parallel')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('launch-mode-sequential')).toHaveAttribute('aria-pressed', 'false')

    await page.getByTestId('launch-button').click()
    await expect(page.getByTestId('launch-panel')).toBeVisible()
    await expect(page.getByTestId('launch-mode-label')).toHaveText('Parallel')
    await expect(page.getByTestId('launch-status')).toHaveText('Launching…')
    const slow = step(page, 'Slow app')
    await expect(slow).toHaveAttribute('data-step-state', 'pending')

    // Cancel while it runs.
    await page.getByTestId('launch-cancel').click()
    await expect(slow).toHaveAttribute('data-step-state', 'cancelled', { timeout: 15_000 })
    await expect(slow.getByTestId('launch-step-label')).toHaveText('Slow app — cancelled')
    await expect(slow.getByTestId('launch-step-message')).toContainText('Cancelled before it started')
    await expect(page.getByTestId('launch-summary')).toContainText('0 opened, 0 failed, 0 still running')
    await expect(page.getByTestId('launch-summary')).toContainText('— Cancelled')
    await expect(page.getByTestId('launch-status')).toHaveText('Cancelled')
    await expect(page.getByTestId('launch-cancel')).toHaveCount(0)

    // The Launch itself is still on screen after leaving and coming back ...
    await page.getByTestId('nav-workspaces').click()
    await page.getByTestId('workspace-card-open').click()
    await expect(page.getByTestId('launch-panel')).toBeVisible()
    await expect(page.getByTestId('launch-mode-label')).toHaveText('Parallel')
    // ... but the mode selector went back to the preference default.
    await expect(page.getByTestId('launch-mode-sequential')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('launch-mode-parallel')).toHaveAttribute('aria-pressed', 'false')

    await quitApp(app)
  })

  test('disables Launch for an empty workspace and updates the Workspaces notice when a launch finishes', async () => {
    const { app, page } = await launchAureon(dataDir)
    await createWorkspace(page, 'Empty first')

    // Workspace overview: Launch is disabled with a clear hint.
    await expect(page.getByTestId('launch-button')).toBeDisabled()
    await expect(page.getByTestId('launch-empty-hint')).toContainText('Add an item to launch')

    // Workspaces screen: both card Launch and menu Launch are disabled.
    await page.getByTestId('nav-workspaces').click()
    await expect(page.getByTestId('workspace-card-launch')).toBeDisabled()
    await page.getByTestId('workspace-card-menu').click()
    await expect(page.getByTestId('workspace-menu-launch')).toBeDisabled()

    // Favourite it and check Home: favourite Launch is disabled too.
    await page.getByTestId('workspace-menu-favourite').click()
    await page.getByTestId('nav-home').click()
    await expect(page.getByTestId('favourite-launch')).toBeDisabled()

    // Add a missing app so launching finishes fast without opening an external window.
    await page.getByTestId('nav-workspaces').click()
    await page.getByTestId('workspace-card-open').click()
    await addApplication(page, 'Missing app', 'C:/no/such/app.exe')
    await page.getByTestId('workspace-tab-overview').click()
    await expect(page.getByTestId('launch-button')).toBeEnabled()

    // Launch from Workspaces: the notice updates to the finished status (never stuck on "Launching…").
    await page.getByTestId('nav-workspaces').click()
    await expect(page.getByTestId('workspace-card-launch')).toBeEnabled()
    await page.getByTestId('workspace-card-launch').click()
    await expect(page.getByTestId('workspaces-launch-notice')).toContainText('Empty first — Failed', {
      timeout: 15_000
    })

    await quitApp(app)
  })
})
