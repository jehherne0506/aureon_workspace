/**
 * Measures the packaged Aureon v0.1 build (dist/win-unpacked/Aureon.exe):
 *   - Warm startup time (median of 3 runs, spawn -> sidebar visible)
 *   - Active window RAM (total working set across Aureon.exe processes)
 *   - Tray-only RAM (after closing the main window to tray)
 *
 * Uses an isolated temp AUREON_DATA_DIR so %LOCALAPPDATA%\Aureon is untouched.
 * Run after `npm run dist`:
 *   node docs/measurements/measure-packaged.mjs
 */
import { execSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from '@playwright/test'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..', '..')
const EXE_PATH = join(ROOT, 'dist', 'win-unpacked', 'Aureon.exe')
const OUT_PATH = join(__dirname, 'packaged-v0.1.json')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function ramForAureon() {
  const out = execSync('tasklist /FI "IMAGENAME eq Aureon.exe" /FO CSV /NH', {
    encoding: 'utf8',
    windowsHide: true
  })
  let kb = 0
  let procs = 0
  for (const line of out.trim().split(/\r?\n/)) {
    const parts = line.split('","').map((s) => s.replace(/"/g, ''))
    if (parts.length > 4 && parts[0].toLowerCase() === 'aureon.exe') {
      kb += Number(parts[4].replace(/[^0-9]/g, ''))
      procs += 1
    }
  }
  return { mb: Math.round(kb / 1024), procs }
}

async function measureOneRun(dataDir, measureTray) {
  const t0 = performance.now()
  const app = await electron.launch({
    executablePath: EXE_PATH,
    env: { ...process.env, AUREON_DATA_DIR: dataDir }
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.getByTestId('sidebar').waitFor()
  const readyMs = Math.round(performance.now() - t0)

  let windowRam = null
  let trayRam = null

  if (measureTray) {
    await sleep(2000)
    windowRam = ramForAureon()

    // Close main window -> hides to tray (closeToTray defaults to true).
    await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find(
        (w) => !w.webContents.getURL().includes('#/launcher')
      )
      main?.close()
    })
    await sleep(2500)
    trayRam = ramForAureon()
  }

  const exitPromise = app.waitForEvent('close')
  await page.evaluate(() => window.aureon.app.quit({}))
  await exitPromise

  return { readyMs, windowRam, trayRam }
}

async function main() {
  const dataDir = mkdtempSync(join(tmpdir(), 'aureon-measure-'))
  try {
    // Run 1 warms OS file cache and initializes SQLite.
    const cold = await measureOneRun(dataDir, false)
    const warm1 = await measureOneRun(dataDir, false)
    const warm2 = await measureOneRun(dataDir, false)
    const warm3 = await measureOneRun(dataDir, true)

    const warmRuns = [warm1.readyMs, warm2.readyMs, warm3.readyMs]
    const sorted = [...warmRuns].sort((a, b) => a - b)
    const medianWarmMs = sorted[1]

    const report = {
      measuredAt: new Date().toISOString(),
      executable: 'dist/win-unpacked/Aureon.exe',
      coldStartMs: cold.readyMs,
      warmStartMs: warmRuns,
      medianWarmStartMs: medianWarmMs,
      windowRam: warm3.windowRam,
      trayRam: warm3.trayRam
    }

    writeFileSync(OUT_PATH, JSON.stringify(report, null, 2) + '\n')
    console.log(JSON.stringify(report, null, 2))
  } finally {
    try {
      rmSync(dataDir, { recursive: true, force: true })
    } catch {
      // Ignore transient Windows handle lock on exit.
    }
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
