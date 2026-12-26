import { describe, expect, it } from 'vitest'
import {
  absoluteWindowsPathSchema,
  applicationConfigurationSchema,
  commandConfigurationSchema,
  folderConfigurationSchema,
  httpUrlSchema,
  isAbsoluteWindowsPath,
  isHttpUrl,
  itemConfigurationSchema,
  itemCreateSchema,
  launchStartSchema,
  noteSaveSchema,
  preferenceSetSchema,
  validateItemConfiguration,
  websiteConfigurationSchema
} from '../../src/shared/schemas'

describe('URL rule', () => {
  it('rejects javascript: and file: URLs', () => {
    expect(httpUrlSchema.safeParse('javascript:alert(1)').success).toBe(false)
    expect(httpUrlSchema.safeParse('file:///C:/Windows/System32/notepad.exe').success).toBe(false)
    expect(httpUrlSchema.safeParse('data:text/html,<h1>hi</h1>').success).toBe(false)
    expect(httpUrlSchema.safeParse('mailto:someone@example.com').success).toBe(false)
    expect(isHttpUrl('javascript:alert(1)')).toBe(false)
    expect(isHttpUrl('file:///C:/secret.txt')).toBe(false)
  })

  it('accepts http and https URLs and rejects text that is not a URL', () => {
    expect(httpUrlSchema.safeParse('https://github.com').success).toBe(true)
    expect(httpUrlSchema.safeParse('http://localhost:3000/app').success).toBe(true)
    expect(httpUrlSchema.safeParse('not a url').success).toBe(false)
    expect(httpUrlSchema.safeParse('github.com').success).toBe(false)
    expect(httpUrlSchema.safeParse('').success).toBe(false)
  })
})

describe('Windows path rule', () => {
  it('accepts absolute drive paths and UNC paths', () => {
    expect(isAbsoluteWindowsPath('C:/Windows/System32/notepad.exe')).toBe(true)
    expect(isAbsoluteWindowsPath('C:\\Windows\\System32\\notepad.exe')).toBe(true)
    expect(isAbsoluteWindowsPath('\\\\fileserver\\share\\project')).toBe(true)
    expect(absoluteWindowsPathSchema.safeParse('C:/Users/USER/Documents').success).toBe(true)
  })

  it('rejects relative paths and a bare drive', () => {
    expect(isAbsoluteWindowsPath('Code.exe')).toBe(false)
    expect(isAbsoluteWindowsPath('./Code.exe')).toBe(false)
    expect(isAbsoluteWindowsPath('..\\Windows\\notepad.exe')).toBe(false)
    expect(isAbsoluteWindowsPath('C:Code.exe')).toBe(false)
    expect(isAbsoluteWindowsPath('C:')).toBe(false)
    expect(isAbsoluteWindowsPath('')).toBe(false)
  })

  it('rejects ".." that would climb above the drive or share root', () => {
    expect(absoluteWindowsPathSchema.safeParse('C:/../Windows/System32/notepad.exe').success).toBe(
      false
    )
    expect(absoluteWindowsPathSchema.safeParse('C:/Users/../..').success).toBe(false)
    expect(absoluteWindowsPathSchema.safeParse('\\\\server\\share\\..\\..\\x').success).toBe(false)
  })

  it('allows ".." that stays inside the root', () => {
    expect(absoluteWindowsPathSchema.safeParse('C:/Users/USER/../USER/Documents').success).toBe(true)
    expect(absoluteWindowsPathSchema.safeParse('C:/a/../b').success).toBe(true)
  })
})

describe('item configurations', () => {
  it('rejects an application with a relative exe path', () => {
    const result = applicationConfigurationSchema.safeParse({ exePath: 'Code.exe' })
    expect(result.success).toBe(false)
    expect(
      applicationConfigurationSchema.safeParse({
        exePath: 'C:/Program Files/Microsoft VS Code/Code.exe'
      }).success
    ).toBe(true)
  })

  it('fills application defaults', () => {
    const parsed = applicationConfigurationSchema.parse({
      exePath: 'C:/Windows/System32/notepad.exe'
    })
    expect(parsed).toEqual({
      exePath: 'C:/Windows/System32/notepad.exe',
      args: [],
      workingDir: '',
      delayMs: 0
    })
  })

  it('bounds the application delay and rejects a non-numeric one', () => {
    expect(
      applicationConfigurationSchema.safeParse({
        exePath: 'C:/Windows/System32/notepad.exe',
        delayMs: 10001
      }).success
    ).toBe(false)
    expect(
      applicationConfigurationSchema.safeParse({
        exePath: 'C:/Windows/System32/notepad.exe',
        delayMs: -1
      }).success
    ).toBe(false)
  })

  it('rejects an empty command script and fills command defaults', () => {
    expect(
      commandConfigurationSchema.safeParse({ shell: 'cmd', script: '' }).success
    ).toBe(false)
    expect(
      commandConfigurationSchema.safeParse({ shell: 'cmd', script: '   ' }).success
    ).toBe(false)
    expect(
      commandConfigurationSchema.safeParse({ shell: 'bash', script: 'npm run dev' }).success
    ).toBe(false)

    const parsed = commandConfigurationSchema.parse({
      shell: 'powershell',
      script: '  npm run dev  '
    })
    expect(parsed).toEqual({
      shell: 'powershell',
      script: 'npm run dev',
      workingDirectory: '',
      autoRun: false,
      keepRunning: true,
      timeoutMs: null
    })
  })

  it('validates folders and websites', () => {
    expect(
      folderConfigurationSchema.safeParse({ path: 'C:/Users/USER/Documents' }).success
    ).toBe(true)
    expect(folderConfigurationSchema.safeParse({ path: 'Documents' }).success).toBe(false)

    const site = websiteConfigurationSchema.parse({ url: 'https://tryhackme.com' })
    expect(site).toEqual({ url: 'https://tryhackme.com', browser: 'default' })
    expect(
      websiteConfigurationSchema.safeParse({ url: 'javascript:alert(1)' }).success
    ).toBe(false)
    expect(
      websiteConfigurationSchema.safeParse({ url: 'https://x.test', browser: 'firefox' }).success
    ).toBe(false)
  })

  it('reports problems through validateItemConfiguration instead of throwing', () => {
    const bad = validateItemConfiguration('application', { exePath: 'notepad.exe' })
    expect(bad.valid).toBe(false)
    expect(bad.problems.length).toBeGreaterThan(0)
    expect(bad.problems[0]?.path).toContain('configuration.exePath')

    const good = validateItemConfiguration('website', { url: 'https://github.com' })
    expect(good).toEqual({ valid: true, problems: [] })
  })

  it('discriminates the configuration on itemType', () => {
    expect(
      itemConfigurationSchema.safeParse({
        itemType: 'application',
        configuration: { exePath: 'C:/Windows/System32/notepad.exe' }
      }).success
    ).toBe(true)
    // A folder configuration is not a valid application configuration.
    expect(
      itemConfigurationSchema.safeParse({
        itemType: 'application',
        configuration: { path: 'C:/Users/USER' }
      }).success
    ).toBe(false)
  })

  it('rejects items:create input whose configuration does not match its itemType', () => {
    expect(
      itemCreateSchema.safeParse({
        workspaceId: 'ws-1',
        itemType: 'website',
        name: 'GitHub',
        configuration: { path: 'C:/Users/USER' }
      }).success
    ).toBe(false)
    expect(
      itemCreateSchema.safeParse({
        workspaceId: 'ws-1',
        itemType: 'website',
        name: 'GitHub',
        configuration: { url: 'https://github.com' }
      }).success
    ).toBe(true)
  })
})

describe('other IPC inputs', () => {
  it('validates preference values per key', () => {
    expect(preferenceSetSchema.safeParse({ key: 'theme', value: 'dark' }).success).toBe(true)
    expect(preferenceSetSchema.safeParse({ key: 'theme', value: 'neon' }).success).toBe(false)
    expect(
      preferenceSetSchema.safeParse({ key: 'defaultLaunchMode', value: 'parallel' }).success
    ).toBe(true)
    expect(
      preferenceSetSchema.safeParse({ key: 'defaultLaunchMode', value: 'turbo' }).success
    ).toBe(false)
    expect(preferenceSetSchema.safeParse({ key: 'startWithWindows', value: 'yes' }).success).toBe(
      false
    )
    expect(preferenceSetSchema.safeParse({ key: 'startWithWindows', value: true }).success).toBe(
      true
    )
    expect(preferenceSetSchema.safeParse({ key: 'unknownKey', value: 1 }).success).toBe(false)
  })

  it('validates launch inputs', () => {
    expect(launchStartSchema.safeParse({ workspaceId: 'ws-1' }).success).toBe(true)
    expect(launchStartSchema.safeParse({ workspaceId: 'ws-1', mode: 'parallel' }).success).toBe(
      true
    )
    expect(launchStartSchema.safeParse({ workspaceId: 'ws-1', mode: 'turbo' }).success).toBe(false)
    expect(launchStartSchema.safeParse({}).success).toBe(false)
  })

  it('requires all three Note fields on save', () => {
    expect(
      noteSaveSchema.safeParse({
        workspaceId: 'ws-1',
        current_objective: 'Finish P2',
        next_action: 'Run the tests',
        content: '# Notes'
      }).success
    ).toBe(true)
    expect(noteSaveSchema.safeParse({ workspaceId: 'ws-1', content: 'x' }).success).toBe(false)
  })
})
