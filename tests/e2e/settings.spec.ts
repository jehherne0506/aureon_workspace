import { readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchAureon, makeDataDir } from './helpers'

test('theme, accent, density, and landing screen persist across relaunch', async () => {
  const dataDir = makeDataDir()
  let first = await launchAureon(dataDir)
  try {
    await first.page.getByTestId('nav-settings').click()
    await expect(first.page.getByTestId('settings-view')).toBeVisible()

    // About section reports real runtime versions and data directory.
    await expect(first.page.getByTestId('storage-data-dir')).toContainText(dataDir)
    await expect(first.page.getByTestId('about-electron')).not.toHaveText('—')
    await expect(first.page.getByTestId('about-sqlite')).toContainText('.')

    // Switch to light, then dark + emerald + compact + parallel + workspaces landing.
    await first.page.getByTestId('pref-theme-light').click()
    await expect(first.page.locator('html')).toHaveClass(/light/)

    await first.page.getByTestId('pref-theme-dark').click()
    await expect(first.page.locator('html')).toHaveClass(/dark/)

    await first.page.getByTestId('pref-accent-emerald').click()
    await expect(first.page.locator('html')).toHaveAttribute('data-accent', 'emerald')

    await first.page.getByTestId('pref-density-compact').click()
    await expect(first.page.locator('html')).toHaveClass(/density-compact/)

    await first.page.getByTestId('pref-defaultLaunchMode-parallel').click()
    await first.page.getByTestId('pref-landingScreen-workspaces').click()

    // Wait briefly for the last IPC preference write to settle.
    await expect(first.page.getByTestId('settings-saved-pill')).toBeVisible()
  } finally {
    await first.app.close()
  }

  // Relaunch against the same data folder: every choice persists.
  const second = await launchAureon(dataDir)
  try {
    // Landing screen preference takes effect on startup.
    await expect(second.page).toHaveURL(/#\/workspaces$/)
    await expect(second.page.locator('html')).toHaveClass(/dark/)
    await expect(second.page.locator('html')).toHaveAttribute('data-accent', 'emerald')
    await expect(second.page.locator('html')).toHaveClass(/density-compact/)

    await second.page.getByTestId('nav-settings').click()
    await expect(second.page.getByTestId('pref-theme-dark')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(second.page.getByTestId('pref-accent-emerald')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(second.page.getByTestId('pref-density-compact')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(second.page.getByTestId('pref-defaultLaunchMode-parallel')).toHaveAttribute(
      'aria-pressed',
      'true'
    )
  } finally {
    await second.app.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})

test('backup creates a database copy and shortcut conflict surfaces a warning', async () => {
  const dataDir = makeDataDir()
  const running = await launchAureon(dataDir)
  try {
    await running.page.getByTestId('nav-settings').click()
    await expect(running.page.getByTestId('settings-view')).toBeVisible()

    // Database backup writes a timestamped file under <dataDir>/backups.
    await running.page.getByTestId('storage-backup-btn').click()
    await expect(running.page.getByTestId('storage-backup-result')).toContainText('context-')
    const backups = readdirSync(join(dataDir, 'backups')).filter((name) =>
      /^context-\d{8}-\d{6}(-\d+)?\.db$/.test(name)
    )
    expect(backups.length).toBeGreaterThanOrEqual(1)

    // Recording a shortcut with no modifier shows an inline hint; Escape cancels.
    await running.page.getByTestId('shortcut-change-btn').click()
    const recorder = running.page.getByTestId('shortcut-recorder')
    await expect(recorder).toBeVisible()
    await recorder.press('KeyK')
    await expect(running.page.getByTestId('shortcut-hint')).toContainText('modifier')
    await recorder.press('Escape')
    await expect(recorder).toBeHidden()

    // An invalid accelerator triggers the conflict warning in Settings.
    await running.page.evaluate(async () => {
      await window.aureon.app.setShortcut({ accelerator: 'NotAValidAccelerator+$$$' })
    })
    await expect(running.page.getByTestId('shortcut-conflict-warning')).toBeVisible()
  } finally {
    await running.app.close()
    rmSync(dataDir, { recursive: true, force: true })
  }
})
