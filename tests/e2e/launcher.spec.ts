/**
 * P12 acceptance: Quick Launcher window (toggle, search filter, Enter to
 * launch, Esc to hide, recent Session Restore opens RestoreDialog in main),
 * and close-to-tray + app:quit lifecycle.
 *
 * Each test launches the real built app (out/) against its own temporary
 * data folder. Run `npm run build` before `npm run e2e`.
 */
import { spawnSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { launchAureon, makeDataDir } from './helpers'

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

function closeNotepad(already: number[]): void {
  for (const pid of notepadPids()) {
    if (already.includes(pid)) continue
    spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true })
  }
}

/** Triggers the same toggle path as Ctrl+Alt+K and returns the launcher Page. */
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

async function isLauncherVisible(app: ElectronApplication): Promise<boolean> {
  return app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#/launcher'))
    return win !== undefined && !win.isDestroyed() && win.isVisible()
  })
}

async function isMainVisible(app: ElectronApplication): Promise<boolean> {
  return app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('#/launcher'))
    return win !== undefined && !win.isDestroyed() && win.isVisible()
  })
}

test.describe('tray, shortcut and Quick Launcher', () => {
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

  async function createWorkspaceWithNotepad(page: Page, name: string): Promise<void> {
    const emptyCreate = page.getByTestId('home-empty-create')
    if (await emptyCreate.isVisible()) {
      await emptyCreate.click()
    } else {
      await page.getByTestId('nav-home').click()
      await page.getByTestId('home-new-workspace').click()
    }
    await page.getByTestId('workspace-dialog-name').fill(name)
    await page.getByTestId('workspace-dialog-save').click()
    await expect(page.getByTestId('workspace-title')).toHaveText(name)

    await page.getByTestId('workspace-tab-applications').click()
    await page.getByTestId('add-application-button').click()
    await page.getByTestId('app-editor-name').fill('Notepad')
    await page.getByTestId('app-editor-exe').fill('C:/Windows/System32/notepad.exe')
    await page.getByTestId('app-editor-save').click()
    await expect(page.getByTestId('application-editor')).toHaveCount(0)
  }

  test('filters workspaces by search, launches on Enter, hides on Esc, and opens RestoreDialog for a recent Session', async () => {
    const { app, page } = await launchAureon(dataDir)

    await createWorkspaceWithNotepad(page, 'Development')
    await createWorkspaceWithNotepad(page, 'Cybersecurity')

    // Save a session so it appears in the launcher's Recent sessions section.
    await page.getByTestId('save-session-button').click()
    await page.getByTestId('session-save-name').fill('Cyber lab snapshot')
    await page.getByTestId('session-save-submit').click()
    await expect(page.getByTestId('session-save-dialog')).toHaveCount(0)

    // Toggle launcher open and verify it is visible.
    const launcher = await openLauncher(app)
    expect(await isLauncherVisible(app)).toBe(true)

    // Esc hides the launcher.
    await launcher.keyboard.press('Escape')
    await expect.poll(() => isLauncherVisible(app)).toBe(false)

    // Re-open, type "cy" -> selects Cybersecurity -> Enter launches it and hides launcher.
    await openLauncher(app)
    await expect.poll(() => isLauncherVisible(app)).toBe(true)
    const search = launcher.getByTestId('launcher-search')
    await search.fill('cy')

    const cyberRow = launcher.locator(
      '[data-testid="launcher-workspace-row"][data-workspace-name="Cybersecurity"]'
    )
    await expect(cyberRow).toBeVisible()
    await expect(cyberRow).toHaveAttribute('data-active', 'true')
    await expect(
      launcher.locator('[data-testid="launcher-workspace-row"][data-workspace-name="Development"]')
    ).toHaveCount(0)

    await search.press('Enter')
    await expect.poll(() => isLauncherVisible(app)).toBe(false)
    // Wait for Notepad to appear, proving launch:start ran.
    await expect.poll(() => notepadPids().filter((pid) => !notepadBefore.includes(pid)).length, {
      timeout: 15_000
    }).toBeGreaterThan(0)
    closeNotepad(notepadBefore)

    // Re-open launcher and click Restore on the recent session -> main window opens RestoreDialog.
    await openLauncher(app)
    await expect.poll(() => isLauncherVisible(app)).toBe(true)
    const sessionRow = launcher.locator(
      '[data-testid="launcher-session-row"][data-session-name="Cyber lab snapshot"]'
    )
    await expect(sessionRow).toBeVisible()
    await sessionRow.getByTestId('launcher-session-restore').click()

    await expect.poll(() => isLauncherVisible(app)).toBe(false)
    await expect(page.getByTestId('restore-dialog')).toBeVisible({ timeout: 10_000 })

    await app.close()
  })

  test('closing the main window hides to tray when closeToTray is enabled, and app:quit exits', async () => {
    const { app, page } = await launchAureon(dataDir)
    await expect.poll(() => isMainVisible(app)).toBe(true)

    // Simulate clicking the main window's close button.
    await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find(
        (w) => !w.webContents.getURL().includes('#/launcher')
      )
      main?.close()
    })

    // Main window is hidden, NOT destroyed — process stays alive in tray.
    await expect.poll(() => isMainVisible(app)).toBe(false)
    const stillAlive = await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find(
        (w) => !w.webContents.getURL().includes('#/launcher')
      )
      return main !== undefined && !main.isDestroyed()
    })
    expect(stillAlive).toBe(true)

    // app:quit really exits the app.
    const exitPromise = app.waitForEvent('close')
    await page.evaluate(() => window.aureon.app.quit({}))
    await exitPromise
  })

  test('closing the main window really exits when closeToTray is false', async () => {
    const { app, page } = await launchAureon(dataDir)
    await expect.poll(() => isMainVisible(app)).toBe(true)

    await page.evaluate(() =>
      window.aureon.prefs.set({ key: 'closeToTray', value: false })
    )

    const exitPromise = app.waitForEvent('close')
    await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find(
        (w) => !w.webContents.getURL().includes('#/launcher')
      )
      main?.close()
    })
    await exitPromise
  })
})
