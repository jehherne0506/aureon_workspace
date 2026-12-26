import { describe, expect, it } from 'vitest'
import { browserCandidates, findBrowserExecutable } from '../../src/main/security/browsers'

function statOf(files: string[]): (path: string) => Promise<{ isFile(): boolean }> {
  return async (path) => {
    if (!files.includes(path)) throw new Error('ENOENT')
    return { isFile: () => true }
  }
}

const env = {
  PROGRAMFILES: 'C:/Program Files',
  'PROGRAMFILES(X86)': 'C:/Program Files (x86)',
  LOCALAPPDATA: 'C:/Users/USER/AppData/Local'
}

describe('browser lookup', () => {
  it('looks in Program Files, Program Files (x86) and LocalAppData, in that order', () => {
    const candidates = browserCandidates('chrome', env)
    expect(candidates).toEqual([
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Users\\USER\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'
    ])
    expect(browserCandidates('edge', env)[1]).toBe(
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
    )
  })

  it('returns the first executable that is on disk and null when none is', async () => {
    const candidates = browserCandidates('chrome', env)
    const found = await findBrowserExecutable('chrome', {
      env,
      statFile: statOf([candidates[1] as string, candidates[2] as string])
    })
    expect(found).toBe(candidates[1])

    const missing = await findBrowserExecutable('edge', { env, statFile: statOf([]) })
    expect(missing).toBeNull()
  })
})
