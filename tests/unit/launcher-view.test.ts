import { describe, expect, it, vi } from 'vitest'
import type { SessionSummary, Workspace } from '@shared/types'

vi.mock('electron', () => ({
  app: { isPackaged: false },
  BrowserWindow: vi.fn(),
  screen: {
    getCursorScreenPoint: vi.fn(),
    getDisplayNearestPoint: vi.fn()
  }
}))

import { computeLauncherBounds } from '../../src/main/windows/launcherWindow'
import {
  buildLauncherEntries,
  filterLauncherSessions,
  filterLauncherWorkspaces
} from '../../src/renderer/src/services/launcherView'

function makeWorkspace(overrides: Partial<Workspace> & { id: string; name: string }): Workspace {
  return {
    description: '',
    icon: 'folder',
    accent: 'slate',
    favourite: false,
    sortOrder: 0,
    archivedAt: null,
    lastOpenedAt: null,
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z',
    ...overrides
  }
}

function makeSession(overrides: Partial<SessionSummary> & { id: string; name: string }): SessionSummary {
  return {
    workspaceId: 'w1',
    description: '',
    pinned: false,
    createdAt: '2026-12-26T00:00:00.000Z',
    itemCount: 1,
    ...overrides
  }
}

describe('computeLauncherBounds', () => {
  it('centers horizontally and places in the upper third on primary and negative-x monitors', () => {
    const primary = computeLauncherBounds(
      { x: 0, y: 0, width: 1536, height: 920 },
      { width: 540, height: 420 }
    )
    expect(primary).toEqual({ x: 498, y: 140, width: 540, height: 420 })

    // Secondary monitor on the left (e.g. x = -1920).
    const secondary = computeLauncherBounds(
      { x: -1920, y: 0, width: 1920, height: 1040 },
      { width: 540, height: 420 }
    )
    expect(secondary.x).toBe(-1920 + Math.round((1920 - 540) / 2))
    expect(secondary.y).toBeGreaterThanOrEqual(0)
    expect(secondary.y + secondary.height).toBeLessThanOrEqual(1040)
  })

  it('clamps cleanly inside a smaller display workArea', () => {
    const tiny = computeLauncherBounds(
      { x: 10, y: 20, width: 400, height: 300 },
      { width: 540, height: 420 }
    )
    expect(tiny).toEqual({ x: 10, y: 20, width: 400, height: 300 })
  })
})

describe('launcher filtering and ranking', () => {
  const workspaces = [
    makeWorkspace({ id: 'w1', name: 'Development', sortOrder: 1 }),
    makeWorkspace({ id: 'w2', name: 'Cybersecurity', favourite: true, sortOrder: 2 }),
    makeWorkspace({ id: 'w3', name: 'University', description: 'Cyber law course', sortOrder: 3 }),
    makeWorkspace({ id: 'w4', name: 'Archived', archivedAt: '2026-12-20T00:00:00.000Z', sortOrder: 0 })
  ]

  it('puts favourites first and excludes archived workspaces when query is empty', () => {
    const result = filterLauncherWorkspaces(workspaces, '')
    expect(result.map((w) => w.name)).toEqual(['Cybersecurity', 'Development', 'University'])
  })

  it('ranks name prefix matches ahead of description matches', () => {
    const result = filterLauncherWorkspaces(workspaces, 'cy')
    expect(result.map((w) => w.name)).toEqual(['Cybersecurity', 'University'])
  })

  it('returns the 3 newest sessions and filters them by session or workspace name', () => {
    const sessions = [
      makeSession({ id: 's1', workspaceId: 'w1', name: 'Oldest', createdAt: '2026-12-20T10:00:00.000Z' }),
      makeSession({ id: 's2', workspaceId: 'w2', name: 'Lab run', createdAt: '2026-12-24T10:00:00.000Z' }),
      makeSession({ id: 's3', workspaceId: 'w1', name: 'Portfolio', createdAt: '2026-12-25T10:00:00.000Z' }),
      makeSession({ id: 's4', workspaceId: 'w3', name: 'Exam prep', createdAt: '2026-12-26T10:00:00.000Z' })
    ]
    const names = { w1: 'Development', w2: 'Cybersecurity', w3: 'University' }

    const top3 = filterLauncherSessions(sessions, names, '')
    expect(top3.map((s) => s.id)).toEqual(['s4', 's3', 's2'])

    const byWorkspace = filterLauncherSessions(sessions, names, 'cyber')
    expect(byWorkspace.map((s) => s.id)).toEqual(['s2'])

    const entries = buildLauncherEntries(workspaces, sessions, names, 'cy')
    expect(entries.map((e) => `${e.kind}:${e.id}`)).toEqual([
      'workspace:w2',
      'workspace:w3',
      'session:s2'
    ])
  })
})
