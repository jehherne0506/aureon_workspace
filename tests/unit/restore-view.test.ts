import { describe, expect, it } from 'vitest'
import type { RestorePreview, Session } from '@shared/types'
import {
  groupPreviewSteps,
  hasSessionNote,
  previewProblemReason
} from '../../src/renderer/src/services/restoreView'

function makeSession(): Session {
  return {
    id: 'session-1',
    workspaceId: 'ws-1',
    name: 'Dev — 29 Dec',
    description: '',
    note: { currentObjective: 'Ship P11', nextAction: '', content: '' },
    snapshot: {
      v: 1,
      items: [
        {
          itemId: 'app-1',
          itemType: 'application',
          name: 'Notepad',
          sortOrder: 0,
          enabled: true,
          configuration: { exePath: 'C:/Windows/System32/notepad.exe', args: [], workingDir: '', delayMs: 0 }
        },
        {
          itemId: 'app-2',
          itemType: 'application',
          name: 'Missing App',
          sortOrder: 1,
          enabled: true,
          configuration: { exePath: 'C:/Missing/app.exe', args: [], workingDir: '', delayMs: 0 }
        },
        {
          itemId: 'cmd-1',
          itemType: 'command',
          name: 'Dev Server',
          sortOrder: 0,
          enabled: true,
          configuration: {
            shell: 'cmd',
            script: 'npm run dev',
            workingDirectory: '',
            autoRun: true,
            keepRunning: true,
            timeoutMs: null
          }
        },
        {
          itemId: 'cmd-2',
          itemType: 'command',
          name: 'Audit',
          sortOrder: 1,
          enabled: true,
          configuration: {
            shell: 'powershell',
            script: 'npm test',
            workingDirectory: '',
            autoRun: false,
            keepRunning: false,
            timeoutMs: null
          }
        },
        {
          itemId: 'disabled-1',
          itemType: 'folder',
          name: 'Old Folder',
          sortOrder: 2,
          enabled: false,
          configuration: { path: 'C:/Old', description: '' }
        }
      ]
    },
    pinned: false,
    createdAt: '2026-12-29T10:00:00.000Z'
  }
}

describe('restoreView helpers', () => {
  it('groups preview steps into willOpen, willRun, willAsk, and missing with disabled count', () => {
    const preview: RestorePreview = {
      session: makeSession(),
      steps: [
        { index: 0, kind: 'application', name: 'Notepad', willRun: true },
        { index: 1, kind: 'application', name: 'Missing App', willRun: false, problem: 'missing-exe' },
        { index: 2, kind: 'command', name: 'Dev Server', willRun: true },
        {
          index: 3,
          kind: 'command',
          name: 'Audit',
          willRun: false,
          problem: 'unapproved-command'
        }
      ]
    }

    const groups = groupPreviewSteps(preview)
    expect(groups.willOpen.map((e) => e.step.name)).toEqual(['Notepad'])
    expect(groups.willRun.map((e) => e.step.name)).toEqual(['Dev Server'])
    expect(groups.willRun[0]?.shellLabel).toBe('cmd.exe')
    expect(groups.willAsk.map((e) => e.step.name)).toEqual(['Audit'])
    expect(groups.willAsk[0]?.shellLabel).toBe('Windows PowerShell')
    expect(groups.missing.map((e) => e.step.name)).toEqual(['Missing App'])
    expect(groups.missing[0]?.reason).toBe(previewProblemReason('missing-exe'))
    expect(groups.disabledCount).toBe(1)
    expect(groups.totalPlanned).toBe(4)
  })

  it('routes a step with willRun=false and no problem into missing with a fallback reason', () => {
    const preview: RestorePreview = {
      session: makeSession(),
      steps: [{ index: 0, kind: 'website', name: 'Bad URL', willRun: false }]
    }
    const groups = groupPreviewSteps(preview)
    expect(groups.willOpen).toHaveLength(0)
    expect(groups.missing).toHaveLength(1)
    expect(groups.missing[0]?.reason).toContain('invalid settings')
  })

  it('detects whether a session note has content', () => {
    expect(hasSessionNote({ currentObjective: '', nextAction: '   ', content: '\n' })).toBe(false)
    expect(hasSessionNote({ currentObjective: 'Ship P11', nextAction: '', content: '' })).toBe(true)
  })
})
