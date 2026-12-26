/**
 * Finds the executable of a browser the user named for a Website item.
 *
 * A Website item's `browser` is "default" (hand the URL to Windows through
 * shell.openExternal), "chrome" or "edge". A named browser is only used when
 * its executable exists at one of the usual install folders; otherwise the
 * step falls back to the default browser (plan P5).
 */

import { stat } from 'node:fs/promises'
import { join } from 'node:path'

export type BrowserName = 'chrome' | 'edge'

export type BrowserStatFile = (path: string) => Promise<{ isFile(): boolean }>

export interface BrowserLookupDeps {
  statFile?: BrowserStatFile
  env?: NodeJS.ProcessEnv
}

/** The relative path each browser keeps under its install root. */
const BROWSER_RELATIVE_PATHS: Record<BrowserName, string[]> = {
  chrome: ['Google', 'Chrome', 'Application', 'chrome.exe'],
  edge: ['Microsoft', 'Edge', 'Application', 'msedge.exe']
}

/**
 * Every place Windows usually installs the browser, in the order we look:
 * Program Files, Program Files (x86), then the per-user install folder.
 */
export function browserCandidates(
  browser: BrowserName,
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const roots = [
    env.PROGRAMFILES ?? 'C:/Program Files',
    env['PROGRAMFILES(X86)'] ?? 'C:/Program Files (x86)',
    env.LOCALAPPDATA ?? ''
  ].filter((root) => root !== '')

  const relative = BROWSER_RELATIVE_PATHS[browser]
  return roots.map((root) => join(root, ...relative))
}

const defaultStatFile: BrowserStatFile = async (path) => {
  const info = await stat(path)
  return { isFile: () => info.isFile() }
}

/** The full path of an installed Chrome or Edge, or null when it is not there. */
export async function findBrowserExecutable(
  browser: BrowserName,
  deps: BrowserLookupDeps = {}
): Promise<string | null> {
  const statFile = deps.statFile ?? defaultStatFile
  for (const candidate of browserCandidates(browser, deps.env ?? process.env)) {
    try {
      const info = await statFile(candidate)
      if (info.isFile()) return candidate
    } catch {
      // Try the next install folder.
    }
  }
  return null
}
