import { describe, expect, it, vi } from 'vitest'
import {
  INSTALLED_APPS_SCRIPT,
  listInstalledApps,
  parseInstalledAppsOutput
} from '../../src/main/services/installedApps'

describe('parseInstalledAppsOutput', () => {
  it('parses JSON lines, drops bad entries, dedupes by exe path and sorts by name', () => {
    const stdout = [
      '{"name":"zoom","exePath":"C:\\\\Program Files\\\\Zoom\\\\Zoom.exe"}',
      '{"name":"Alpha","exePath":"C:\\\\Apps\\\\alpha.exe"}',
      '{"name":"Alpha duplicate","exePath":"c:\\\\apps\\\\ALPHA.exe"}',
      'not json at all',
      '{"name":"","exePath":"C:\\\\Apps\\\\nameless.exe"}',
      '{"name":"Relative","exePath":"apps\\\\rel.exe"}',
      '{"name":"Script","exePath":"C:\\\\Apps\\\\run.bat"}',
      '[]',
      '',
      '{"name":"Beta","exePath":"C:/Apps/beta.exe"}'
    ].join('\r\n')

    expect(parseInstalledAppsOutput(stdout)).toEqual([
      { name: 'Alpha', exePath: 'C:\\Apps\\alpha.exe' },
      { name: 'Beta', exePath: 'C:/Apps/beta.exe' },
      { name: 'zoom', exePath: 'C:\\Program Files\\Zoom\\Zoom.exe' }
    ])
  })

  it('returns an empty list for empty output', () => {
    expect(parseInstalledAppsOutput('')).toEqual([])
    expect(parseInstalledAppsOutput('\r\n  \r\n')).toEqual([])
  })

  it('accepts, sorts, and deduplicates Microsoft Store alias paths', () => {
    const stdout = [
      '{"name":"Spotify","exePath":"C:\\\\Users\\\\USER\\\\AppData\\\\Local\\\\Microsoft\\\\WindowsApps\\\\Spotify.exe"}',
      '{"name":"spotify","exePath":"c:\\\\users\\\\user\\\\appdata\\\\local\\\\microsoft\\\\windowsapps\\\\spotify.exe"}',
      '{"name":"Alpha","exePath":"C:\\\\Apps\\\\alpha.exe"}'
    ].join('\r\n')

    expect(parseInstalledAppsOutput(stdout)).toEqual([
      { name: 'Alpha', exePath: 'C:\\Apps\\alpha.exe' },
      { name: 'Spotify', exePath: 'C:\\Users\\USER\\AppData\\Local\\Microsoft\\WindowsApps\\Spotify.exe' }
    ])
  })
})

describe('listInstalledApps', () => {
  it('runs the Start Menu scan and returns the parsed apps', async () => {
    const runPowerShell = vi.fn(async (_script: string) =>
      '{"name":"7-Zip File Manager","exePath":"C:\\\\Program Files\\\\7-Zip\\\\7zFM.exe"}\n'
    )

    const apps = await listInstalledApps({ runPowerShell })

    expect(runPowerShell).toHaveBeenCalledTimes(1)
    expect(runPowerShell.mock.calls[0]?.[0]).toBe(INSTALLED_APPS_SCRIPT)
    expect(apps).toEqual([
      { name: '7-Zip File Manager', exePath: 'C:\\Program Files\\7-Zip\\7zFM.exe' }
    ])
  })

  it('reads both Start Menu folders through WScript.Shell and WindowsApps aliases', () => {
    expect(INSTALLED_APPS_SCRIPT).toContain('WScript.Shell')
    expect(INSTALLED_APPS_SCRIPT).toContain('Start Menu')
    expect(INSTALLED_APPS_SCRIPT).toContain('APPDATA')
    expect(INSTALLED_APPS_SCRIPT).toContain('ProgramData')
    expect(INSTALLED_APPS_SCRIPT).toContain('LOCALAPPDATA')
    expect(INSTALLED_APPS_SCRIPT).toContain('Microsoft\\WindowsApps')
    expect(INSTALLED_APPS_SCRIPT).toContain('ConvertTo-Json')
  })

  it('returns an empty list when the scan fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const apps = await listInstalledApps({
        runPowerShell: async () => {
          throw new Error('powershell.exe not found')
        }
      })
      expect(apps).toEqual([])
      expect(warn).toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })
})
