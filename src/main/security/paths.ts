/**
 * Checks that a configured path points at something that exists on disk.
 *
 * Store apps (Windows Terminal, ...) are not ordinary files: the entry in
 * %LOCALAPPDATA%\Microsoft\WindowsApps is a reparse point inside a package,
 * so `stat` fails even though Windows can start it (ADR 0011). When a path
 * inside WindowsApps is missing, ask `where.exe` for the name before calling
 * it missing.
 */

import { execFile } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { basename, dirname } from 'node:path'

export type StatFile = (path: string) => Promise<{ isFile(): boolean }>
export type WhereLookup = (executableName: string) => Promise<string | null>

export interface ExecutableLookupDeps {
  statFile?: StatFile
  where?: WhereLookup
}

export type ExecutableResolution =
  | { ok: true; exePath: string; viaWhere: boolean }
  | { ok: false; code: 'ENOENT'; message: string }

const defaultStatFile: StatFile = async (path) => {
  const info = await stat(path)
  return { isFile: () => info.isFile() }
}

const defaultWhere: WhereLookup = (executableName) =>
  new Promise((resolve) => {
    execFile(
      'where.exe',
      [executableName],
      { timeout: 3000, windowsHide: true },
      (error, stdout) => {
        if (error !== null) {
          resolve(null)
          return
        }
        const first = stdout
          .split(/\r?\n/)
          .map((line) => line.trim())
          .find((line) => line !== '')
        resolve(first ?? null)
      }
    )
  })

/** True when the path sits directly inside a WindowsApps folder. */
export function isWindowsAppsAlias(exePath: string): boolean {
  return basename(dirname(exePath)).toLowerCase() === 'windowsapps'
}

/** Decides whether an Application's executable can be started. */
export async function resolveExecutable(
  exePath: string,
  deps: ExecutableLookupDeps = {}
): Promise<ExecutableResolution> {
  const statFile = deps.statFile ?? defaultStatFile
  try {
    const info = await statFile(exePath)
    if (info.isFile()) return { ok: true, exePath, viaWhere: false }
  } catch {
    // Fall through to the store-alias check.
  }

  if (isWindowsAppsAlias(exePath)) {
    const where = deps.where ?? defaultWhere
    const found = await where(basename(exePath))
    if (found !== null) return { ok: true, exePath, viaWhere: true }
  }

  return {
    ok: false,
    code: 'ENOENT',
    message: `Executable not found: ${exePath}`
  }
}
