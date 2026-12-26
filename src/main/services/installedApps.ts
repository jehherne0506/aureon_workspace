/**
 * Lists the installed Win32 applications for the application picker.
 *
 * A Windows app is "installed" if it has a Start Menu shortcut (user or
 * all-users) whose target resolves to an existing .exe. One PowerShell call
 * resolves every shortcut through WScript.Shell and prints one JSON object
 * per line; Microsoft Store apps have no exe target and are left out.
 *
 * The runner is injected so tests do not need PowerShell.
 */

import { execFile } from 'node:child_process'
import type { InstalledApp } from '@shared/types'

export interface InstalledAppsDeps {
  /** Runs the scan script and resolves with its stdout. */
  runPowerShell?: (script: string) => Promise<string>
}

/** Scans both Start Menu folders and prints one JSON object per resolved app. */
export const INSTALLED_APPS_SCRIPT = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$shell = New-Object -ComObject WScript.Shell
$dirs = @(
  (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs'),
  (Join-Path $env:ProgramData 'Microsoft\\Windows\\Start Menu\\Programs')
)
$seen = @{}
foreach ($dir in $dirs) {
  if (-not (Test-Path -LiteralPath $dir)) { continue }
  Get-ChildItem -LiteralPath $dir -Filter *.lnk -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
    $target = $shell.CreateShortcut($_.FullName).TargetPath
    if (-not $target) { return }
    if (-not $target.ToLowerInvariant().EndsWith('.exe')) { return }
    if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { return }
    $key = $target.ToLowerInvariant()
    if ($seen.ContainsKey($key)) { return }
    $seen[$key] = $true
    $item = [pscustomobject]@{ name = [string]$_.BaseName; exePath = [string]$target }
    Write-Output ($item | ConvertTo-Json -Compress)
  }
}`

const defaultRunPowerShell = (script: string): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: 20000, maxBuffer: 4 * 1024 * 1024, windowsHide: true, encoding: 'utf8' },
      (error, stdout) => {
        if (error !== null) reject(error)
        else resolve(stdout)
      }
    )
  })

const DRIVE_PATH = /^[A-Za-z]:[\\/]/

/** Turns the script's JSON-lines output into a clean, sorted app list. */
export function parseInstalledAppsOutput(stdout: string): InstalledApp[] {
  const seen = new Set<string>()
  const apps: InstalledApp[] = []

  for (const line of stdout.split(/\r?\n/)) {
    const text = line.trim()
    if (text === '') continue

    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      continue
    }
    if (typeof parsed !== 'object' || parsed === null) continue

    const record = parsed as Record<string, unknown>
    const name = typeof record.name === 'string' ? record.name.trim() : ''
    const exePath = typeof record.exePath === 'string' ? record.exePath.trim() : ''
    if (name === '' || exePath === '') continue
    if (!DRIVE_PATH.test(exePath)) continue
    if (!exePath.toLowerCase().endsWith('.exe')) continue

    const key = exePath.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    apps.push({ name, exePath })
  }

  return apps.sort(
    (a, b) =>
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
      a.exePath.localeCompare(b.exePath, 'en', { sensitivity: 'base' })
  )
}

/** Scans the Start Menu; a failed scan is reported and yields an empty list. */
export async function listInstalledApps(deps: InstalledAppsDeps = {}): Promise<InstalledApp[]> {
  const run = deps.runPowerShell ?? defaultRunPowerShell
  let stdout: string
  try {
    stdout = await run(INSTALLED_APPS_SCRIPT)
  } catch (error) {
    console.warn('[aureon] could not scan installed applications:', error)
    return []
  }
  return parseInstalledAppsOutput(stdout)
}
