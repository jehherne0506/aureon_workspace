/**
 * Shared helpers for the end-to-end tests.
 *
 * Every test gets its own temporary data folder through AUREON_DATA_DIR, so
 * a test never reads or writes %LOCALAPPDATA%\Aureon.
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'

/** The built main-process entry that Electron is pointed at. */
const MAIN_ENTRY = join(process.cwd(), 'out', 'main', 'index.js')

/** A fresh, empty data folder for one test. */
export function makeDataDir(): string {
  return mkdtempSync(join(tmpdir(), 'aureon-e2e-'))
}

export interface RunningAureon {
  app: ElectronApplication
  page: Page
}

/** Starts the built app against `dataDir` and waits for the shell to render. */
export async function launchAureon(dataDir: string): Promise<RunningAureon> {
  const app = await electron.launch({
    args: [MAIN_ENTRY],
    env: { ...process.env, AUREON_DATA_DIR: dataDir }
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.getByTestId('sidebar').waitFor()
  return { app, page }
}
