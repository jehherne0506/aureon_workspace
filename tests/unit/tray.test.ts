import { describe, expect, it, vi } from 'vitest'
import type { MenuItemConstructorOptions } from 'electron'
import type { OwnedProcess, SessionSummary, Workspace } from '@shared/types'

vi.mock('electron', () => ({
  Menu: { buildFromTemplate: vi.fn() },
  nativeImage: { createEmpty: vi.fn(), createFromPath: vi.fn() },
  Tray: vi.fn()
}))

import { buildTrayMenuTemplate, TRAY_RECENT_SESSION_LIMIT } from '../../src/main/services/tray'

function makeWorkspace(id: string, name: string, favourite = true): Workspace {
  return {
    id,
    name,
    description: '',
    icon: 'folder',
    accent: 'slate',
    favourite,
    sortOrder: 0,
    archivedAt: null,
    lastOpenedAt: null,
    createdAt: '2026-12-26T00:00:00.000Z',
    updatedAt: '2026-12-26T00:00:00.000Z'
  }
}

function makeSession(id: string, workspaceId: string, name: string, createdAt: string): SessionSummary {
  return {
    id,
    workspaceId,
    name,
    description: '',
    pinned: false,
    createdAt,
    itemCount: 2
  }
}

describe('tray menu template', () => {
  it('includes Open Aureon, Quick Launcher, empty submenus, and Exit when there are no items', () => {
    const onOpen = vi.fn()
    const onToggleLauncher = vi.fn()
    const onExit = vi.fn()

    const template = buildTrayMenuTemplate({
      favourites: [],
      recentSessions: [],
      workspaceNames: {},
      runningProcesses: [],
      shortcutLabel: 'Ctrl+Alt+K',
      onOpen,
      onToggleLauncher,
      onLaunchWorkspace: vi.fn(),
      onOpenSession: vi.fn(),
      onStopProcess: vi.fn(),
      onExit
    })

    const labels = template.map((item) => item.label ?? item.type)
    expect(labels).toEqual([
      'Open Aureon',
      'Quick Launcher (Ctrl+Alt+K)',
      'separator',
      'Favourite workspaces',
      'Recent sessions',
      'separator',
      'Exit'
    ])

    const favSub = template[3]?.submenu as MenuItemConstructorOptions[]
    expect(favSub).toEqual([{ label: 'No favourite workspaces', enabled: false }])

    const recentSub = template[4]?.submenu as MenuItemConstructorOptions[]
    expect(recentSub).toEqual([{ label: 'No saved sessions', enabled: false }])
  })

  it('lists favourite workspaces, newest recent sessions capped at 5, and running commands', () => {
    const onLaunchWorkspace = vi.fn()
    const onOpenSession = vi.fn()
    const onStopProcess = vi.fn()

    const favourites = [makeWorkspace('w1', 'Development'), makeWorkspace('w2', 'Cybersecurity')]
    const sessions = Array.from({ length: 7 }, (_, i) =>
      makeSession(`s${i}`, 'w1', `Session ${i}`, `2026-12-2${i}T10:00:00.000Z`)
    )
    const running: OwnedProcess[] = [
      {
        pid: 4321,
        itemId: 'cmd-1',
        name: 'npm run dev',
        cwd: 'C:/proj',
        startedAt: '2026-12-26T10:00:00.000Z',
        keepRunning: true
      }
    ]

    const template = buildTrayMenuTemplate({
      favourites,
      recentSessions: sessions,
      workspaceNames: { w1: 'Development', w2: 'Cybersecurity' },
      runningProcesses: running,
      shortcutLabel: 'Ctrl+Alt+K',
      onOpen: vi.fn(),
      onToggleLauncher: vi.fn(),
      onLaunchWorkspace,
      onOpenSession,
      onStopProcess,
      onExit: vi.fn()
    })

    const favSub = template[3]?.submenu as MenuItemConstructorOptions[]
    expect(favSub.map((item) => item.label)).toEqual(['Development', 'Cybersecurity'])
    ;(favSub[1]?.click as (() => void) | undefined)?.()
    expect(onLaunchWorkspace).toHaveBeenCalledWith('w2')

    const recentSub = template[4]?.submenu as MenuItemConstructorOptions[]
    expect(recentSub).toHaveLength(TRAY_RECENT_SESSION_LIMIT)
    expect(recentSub[0]?.label).toBe('Session 6 — Development')
    ;(recentSub[0]?.click as (() => void) | undefined)?.()
    expect(onOpenSession).toHaveBeenCalledWith('s6')

    const runningMenu = template.find((item) => item.label === 'Running commands (1)')
    expect(runningMenu).toBeDefined()
    const runningSub = runningMenu?.submenu as MenuItemConstructorOptions[]
    expect(runningSub[0]?.label).toBe('Stop npm run dev')
    ;(runningSub[0]?.click as (() => void) | undefined)?.()
    expect(onStopProcess).toHaveBeenCalledWith(4321)
  })
})
