/**
 * P14 / ADR 0009 acceptance walk: the full v0.1 definition of done.
 *
 * Driven end-to-end through the real Electron app against a temporary
 * AUREON_DATA_DIR:
 *   1. Cold start -> empty state -> create the three workspaces:
 *      Development, Cybersecurity, University (covering all 4 item types:
 *      application, folder, website, command).
 *   2. Trigger Quick Launcher (same path as Ctrl+Alt+K), type "de", press
 *      Enter -> launches Development.
 *   3. Approve the long-running command, verify Launch result names the
 *      failed missing app and reports the long-running command still running.
 *   4. Write a Note ("Next: portfolio copy"), save a Session, and quit Aureon.
 *   5. Verify the keepRunning command survived Aureon exit (ADR 0012).
 *   6. Reopen Aureon -> Home shows Continue working with the Note -> Restore
 *      reopens the items and displays the Note and report counts again.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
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

function isPidAlive(pid: number): boolean {
  const result = spawnSync('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
    encoding: 'utf8',
    windowsHide: true
  })
  return (result.stdout ?? '').includes(`"${pid}"`)
}

function killTree(pid: number): void {
  spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true })
}

async function openLauncher(app: ElectronApplication): Promise<Page> {
  await app.evaluate(({ app: electronApp }) => {
    electronApp.emit('aureon:toggle-launcher' as never)
  })
  for (let i = 0; i < 40; i++) {
    const found = app.windows().find((win) => win.url().includes('#/launcher'))
    if (found !== undefined) {
      await found.waitForLoadState('domcontentloaded')
      await found.getByTestId('launcher-view').waitFor()
      return found
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('Launcher window did not open.')
}

async function createWorkspace(page: Page, name: string, description: string): Promise<void> {
  const emptyCreate = page.getByTestId('home-empty-create')
  if (await emptyCreate.isVisible()) {
    await emptyCreate.click()
  } else {
    await page.getByTestId('nav-home').click()
    await page.getByTestId('home-new-workspace').click()
  }
  await page.getByTestId('workspace-dialog-name').fill(name)
  await page.getByTestId('workspace-dialog-description').fill(description)
  await page.getByTestId('workspace-dialog-save').click()
  await expect(page.getByTestId('workspace-title')).toHaveText(name)
}

test.describe('v0.1 acceptance walk (ADR 0009)', () => {
  test.describe.configure({ timeout: 150_000 })

  let dataDir: string
  let fixtureDir: string
  let notepadBefore: number[]
  const trackedPids: number[] = []

  test.beforeEach(() => {
    dataDir = makeDataDir()
    fixtureDir = mkdtempSync(join(tmpdir(), 'aureon-accept-'))
    notepadBefore = notepadPids()
    trackedPids.length = 0
  })

  test.afterEach(() => {
    closeNotepad(notepadBefore)
    for (const pid of trackedPids) {
      killTree(pid)
    }
    for (const dir of [dataDir, fixtureDir]) {
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        // Windows may hold a handle briefly while Electron exits.
      }
    }
  })

  test('runs the three-workspace cold launch, session save, exit survival, and restore walk', async () => {
    // -----------------------------------------------------------------------
    // 1. Cold start: create Development, Cybersecurity, and University
    // -----------------------------------------------------------------------
    const first = await launchAureon(dataDir)
    const { app, page } = first

    await expect(page.getByTestId('home-empty-state')).toBeVisible()

    // --- Development ---
    await createWorkspace(page, 'Development', 'Portfolio code, local dev server, and notes')

    await page.getByTestId('workspace-tab-applications').click()
    await page.getByTestId('add-application-button').click()
    await page.getByTestId('app-editor-name').fill('Notepad')
    await page.getByTestId('app-editor-exe').fill('C:/Windows/System32/notepad.exe')
    await page.getByTestId('app-editor-save').click()
    await expect(page.getByTestId('application-editor')).toHaveCount(0)

    // A missing application verifies Launch result names every failure.
    await page.getByTestId('add-application-button').click()
    await page.getByTestId('app-editor-name').fill('Missing Tool')
    await page.getByTestId('app-editor-exe').fill('C:/no/such/missing-tool-p14.exe')
    await page.getByTestId('app-editor-save').click()
    await expect(page.getByTestId('application-editor')).toHaveCount(0)

    // A long-running keepRunning command (unapproved) simulates `npm run dev`.
    await page.getByTestId('workspace-tab-commands').click()
    await page.getByTestId('add-command-button').click()
    await page.getByTestId('command-editor-name').fill('Dev server')
    await page.getByTestId('command-editor-shell').selectOption('cmd')
    await page.getByTestId('command-editor-script').fill('ping -n 45 127.0.0.1')
    await page.getByTestId('command-editor-workdir').fill(fixtureDir)
    await expect(page.getByTestId('command-editor-autorun')).not.toBeChecked()
    await expect(page.getByTestId('command-editor-keeprunning')).toBeChecked()
    await page.getByTestId('command-editor-save').click()
    await expect(page.getByTestId('command-editor')).toHaveCount(0)

    // --- Cybersecurity ---
    await createWorkspace(page, 'Cybersecurity', 'Obsidian notes, Kali VM, and labs')

    await page.getByTestId('workspace-tab-resources').click()
    await page.getByTestId('add-folder-button').click()
    await page.getByTestId('folder-editor-name').fill('Cybersecurity Vault')
    await page.getByTestId('folder-editor-path').fill(fixtureDir)
    await page.getByTestId('folder-editor-save').click()
    await expect(page.getByTestId('folder-editor')).toHaveCount(0)

    await page.getByTestId('add-website-button').click()
    await page.getByTestId('website-editor-name').fill('TryHackMe')
    await page.getByTestId('website-editor-url').fill('https://tryhackme.com')
    await page.getByTestId('website-editor-save').click()
    await expect(page.getByTestId('website-editor')).toHaveCount(0)

    await page.getByTestId('workspace-tab-commands').click()
    await page.getByTestId('add-command-button').click()
    await page.getByTestId('command-editor-name').fill('Kali VM')
    await page.getByTestId('command-editor-shell').selectOption('powershell')
    await page.getByTestId('command-editor-script').fill('Write-Output "kali-ready"')
    await page.getByTestId('command-editor-workdir').fill(fixtureDir)
    await page.getByTestId('command-editor-save').click()
    await expect(page.getByTestId('command-editor')).toHaveCount(0)

    // --- University ---
    await createWorkspace(page, 'University', 'Coursework folder and LMS')

    await page.getByTestId('workspace-tab-resources').click()
    await page.getByTestId('add-folder-button').click()
    await page.getByTestId('folder-editor-name').fill('APU STUDY')
    await page.getByTestId('folder-editor-path').fill(fixtureDir)
    await page.getByTestId('folder-editor-save').click()
    await expect(page.getByTestId('folder-editor')).toHaveCount(0)

    await page.getByTestId('add-website-button').click()
    await page.getByTestId('website-editor-name').fill('APU LMS')
    await page.getByTestId('website-editor-url').fill('https://lms.apu.edu.my')
    await page.getByTestId('website-editor-save').click()
    await expect(page.getByTestId('website-editor')).toHaveCount(0)

    // Navigate back to Development so the launch panel is visible when it runs.
    await page.getByTestId('nav-workspaces').click()
    await page
      .locator('[data-testid="workspace-card"][data-workspace-name="Development"]')
      .getByTestId('workspace-card-open')
      .click()
    await expect(page.getByTestId('workspace-title')).toHaveText('Development')

    // -----------------------------------------------------------------------
    // 2. Quick Launcher: type "de", Enter -> Development launches
    // -----------------------------------------------------------------------
    const launcher = await openLauncher(app)
    const search = launcher.getByTestId('launcher-search')
    await search.fill('de')

    const devRow = launcher.locator(
      '[data-testid="launcher-workspace-row"][data-workspace-name="Development"]'
    )
    await expect(devRow).toBeVisible()
    await expect(devRow).toHaveAttribute('data-active', 'true')
    await search.press('Enter')

    // Approve the unapproved Dev server command when prompted.
    const approval = page.getByTestId('command-approval-dialog')
    await expect(approval).toBeVisible({ timeout: 15_000 })
    await expect(approval.getByTestId('command-approval-name')).toContainText('Dev server')
    await approval.getByTestId('command-approval-once').click()
    await expect(approval).toHaveCount(0)

    // Verify Launch result names the failure and reports Dev server still running.
    await expect(page.getByTestId('launch-status')).toHaveText('Partially completed', {
      timeout: 15_000
    })
    const failedStep = page.locator('[data-testid="launch-step"][data-step-name="Missing Tool"]')
    await expect(failedStep).toHaveAttribute('data-step-state', 'failed')
    const runningStep = page.locator('[data-testid="launch-step"][data-step-name="Dev server"]')
    await expect(runningStep).toHaveAttribute('data-step-state', 'stillRunning')

    // Capture the owned PID of Dev server before quitting.
    const runningBeforeQuit = await page.evaluate(async () => {
      const reply = await window.aureon.commands.running({})
      return reply.ok ? reply.data : []
    })
    expect(runningBeforeQuit.length).toBeGreaterThan(0)
    const devServerPid = runningBeforeQuit[0].pid
    trackedPids.push(devServerPid)

    // -----------------------------------------------------------------------
    // 3. Write Note ("Next: portfolio copy"), save Session, and quit Aureon
    // -----------------------------------------------------------------------
    await page.getByTestId('workspace-tab-overview').click()
    const notes = page.getByTestId('notes-panel')
    await notes.getByTestId('notes-objective').fill('Ship Aureon v0.1')
    await notes.getByTestId('notes-next-action').fill('Next: portfolio copy')
    await notes.getByTestId('notes-content').fill('Verified cold launch from Quick Launcher.')

    await page.getByTestId('save-session-button').click()
    await page.getByTestId('session-save-name').fill('Development — v0.1 walk')
    await page.getByTestId('session-save-submit').click()
    await expect(page.getByTestId('session-save-dialog')).toHaveCount(0)

    // Quit Aureon cleanly via app:quit (same path as Tray -> Exit).
    const electronPid = app.process().pid
    expect(electronPid).toBeDefined()
    const exitPromise = app.waitForEvent('close')
    await page.evaluate(() => window.aureon.app.quit({}))
    // Verify the Electron main process itself exits promptly.
    await expect.poll(() => isPidAlive(electronPid!), { timeout: 15_000 }).toBe(false)

    // -----------------------------------------------------------------------
    // 4. Exit leaves the keepRunning command alive (ADR 0012)
    // -----------------------------------------------------------------------
    expect(isPidAlive(devServerPid)).toBe(true)
    killTree(devServerPid)
    closeNotepad(notepadBefore)
    await exitPromise

    // -----------------------------------------------------------------------
    // 5. Reopen Aureon: Home shows Continue working with the Note; Restore runs
    // -----------------------------------------------------------------------
    const second = await launchAureon(dataDir)
    const page2 = second.page

    await expect(page2.getByTestId('continue-card')).toBeVisible()
    await expect(page2.getByTestId('continue-name')).toHaveText('Development — v0.1 walk')
    await expect(page2.getByTestId('continue-card')).toContainText('Next: portfolio copy')

    await page2.getByTestId('continue-restore').click()
    const dialog = page2.getByTestId('restore-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByTestId('restore-group-will-open')).toContainText('Notepad')
    await expect(dialog.getByTestId('restore-group-will-ask')).toContainText('Dev server')
    await expect(dialog.getByTestId('restore-group-missing')).toContainText('Missing Tool')

    await dialog.getByTestId('restore-confirm').click()

    const restoreApproval = page2.getByTestId('command-approval-dialog')
    await expect(restoreApproval).toBeVisible({ timeout: 15_000 })
    await restoreApproval.getByTestId('command-approval-once').click()
    await expect(restoreApproval).toHaveCount(0)

    await expect(dialog.getByTestId('restore-report-counts')).toBeVisible({ timeout: 15_000 })
    await expect(dialog.getByTestId('restore-report-note')).toContainText('Next: portfolio copy')
    await expect(dialog.getByTestId('restore-count-opened')).toHaveText('1')
    await expect(dialog.getByTestId('restore-count-failed')).toHaveText('1')
    await expect(dialog.getByTestId('restore-count-still-running')).toHaveText('1')

    // Track the newly spawned Dev server PID so afterEach cleans it up.
    const runningAfterRestore = await page2.evaluate(async () => {
      const reply = await window.aureon.commands.running({})
      return reply.ok ? reply.data : []
    })
    for (const proc of runningAfterRestore) {
      trackedPids.push(proc.pid)
    }

    await dialog.getByTestId('restore-done').click()
    await expect(dialog).toHaveCount(0)

    for (const proc of runningAfterRestore) {
      killTree(proc.pid)
    }
    closeNotepad(notepadBefore)
    await second.app.close()
  })
})
