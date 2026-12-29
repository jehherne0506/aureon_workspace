/**
 * System tray icon and menu.
 *
 * The menu is rebuilt right before it opens so Favourite workspaces, Recent
 * sessions and any running Owned processes are always current without hooking
 * every repository write.
 */

import type { DatabaseSync } from 'node:sqlite'
import { Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron'
import { APP_NAME } from '@shared/constants'
import type { OwnedProcess, SessionSummary, Workspace } from '@shared/types'
import { listSessions } from '../db/repositories/sessions'
import { listWorkspaces } from '../db/repositories/workspaces'
import { resolveAppIconPath } from '../windows/icon'

/** Maximum number of recent Sessions shown in the tray submenu. */
export const TRAY_RECENT_SESSION_LIMIT = 5

export interface TrayMenuInput {
  favourites: readonly Workspace[]
  recentSessions: readonly SessionSummary[]
  workspaceNames: Readonly<Record<string, string>>
  runningProcesses: readonly OwnedProcess[]
  shortcutLabel: string
  onOpen: () => void
  onToggleLauncher: () => void
  onLaunchWorkspace: (workspaceId: string) => void
  onOpenSession: (sessionId: string) => void
  onStopProcess: (pid: number) => void
  onExit: () => void
}

/**
 * Pure menu template builder so the tray structure can be tested without
 * spawning a real OS tray icon.
 */
export function buildTrayMenuTemplate(input: TrayMenuInput): MenuItemConstructorOptions[] {
  const favouriteItems: MenuItemConstructorOptions[] =
    input.favourites.length === 0
      ? [{ label: 'No favourite workspaces', enabled: false }]
      : input.favourites.map((workspace) => ({
          label: workspace.name,
          click: () => input.onLaunchWorkspace(workspace.id)
        }))

  const sortedRecent = [...input.recentSessions]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, TRAY_RECENT_SESSION_LIMIT)

  const recentSessionItems: MenuItemConstructorOptions[] =
    sortedRecent.length === 0
      ? [{ label: 'No saved sessions', enabled: false }]
      : sortedRecent.map((session) => {
          const wsName = input.workspaceNames[session.workspaceId]
          const label = wsName ? `${session.name} — ${wsName}` : session.name
          return {
            label,
            click: () => input.onOpenSession(session.id)
          }
        })

  const template: MenuItemConstructorOptions[] = [
    {
      label: `Open ${APP_NAME}`,
      click: () => input.onOpen()
    },
    {
      label: input.shortcutLabel ? `Quick Launcher (${input.shortcutLabel})` : 'Quick Launcher',
      click: () => input.onToggleLauncher()
    },
    { type: 'separator' },
    {
      label: 'Favourite workspaces',
      submenu: favouriteItems
    },
    {
      label: 'Recent sessions',
      submenu: recentSessionItems
    }
  ]

  if (input.runningProcesses.length > 0) {
    template.push({
      label: `Running commands (${input.runningProcesses.length})`,
      submenu: input.runningProcesses.map((proc) => ({
        label: `Stop ${proc.name}`,
        click: () => input.onStopProcess(proc.pid)
      }))
    })
  }

  template.push(
    { type: 'separator' },
    {
      label: 'Exit',
      click: () => input.onExit()
    }
  )

  return template
}

export interface TrayServiceDeps {
  getDb: () => DatabaseSync | null
  getRunningProcesses: () => OwnedProcess[]
  getShortcutLabel: () => string
  onOpen: () => void
  onToggleLauncher: () => void
  onLaunchWorkspace: (workspaceId: string) => void
  onOpenSession: (sessionId: string) => void
  onStopProcess: (pid: number) => void
  onExit: () => void
}

export interface TrayService {
  refresh(): void
  destroy(): void
}

function formatShortcutHint(accelerator: string): string {
  return accelerator.replace(/Control/g, 'Ctrl')
}

function createTrayIcon() {
  const iconPath = resolveAppIconPath()
  if (iconPath === undefined) return nativeImage.createEmpty()
  const image = nativeImage.createFromPath(iconPath)
  if (image.isEmpty()) return image
  // 16px on Windows taskbar stays sharp; Electron picks up DPI scaling cleanly.
  return image.resize({ width: 16, height: 16 })
}

export function createTrayService(deps: TrayServiceDeps): TrayService {
  const tray = new Tray(createTrayIcon())
  tray.setToolTip(APP_NAME)

  function buildMenu(): Menu {
    const db = deps.getDb()
    const allWorkspaces = db !== null ? listWorkspaces(db, { includeArchived: false }) : []
    const favourites = allWorkspaces.filter((workspace) => workspace.favourite)
    const workspaceNames: Record<string, string> = {}
    for (const workspace of allWorkspaces) {
      workspaceNames[workspace.id] = workspace.name
    }
    const recentSessions = db !== null ? listSessions(db) : []

    const template = buildTrayMenuTemplate({
      favourites,
      recentSessions,
      workspaceNames,
      runningProcesses: deps.getRunningProcesses(),
      shortcutLabel: formatShortcutHint(deps.getShortcutLabel()),
      onOpen: deps.onOpen,
      onToggleLauncher: deps.onToggleLauncher,
      onLaunchWorkspace: deps.onLaunchWorkspace,
      onOpenSession: deps.onOpenSession,
      onStopProcess: deps.onStopProcess,
      onExit: deps.onExit
    })
    return Menu.buildFromTemplate(template)
  }

  function refresh(): void {
    if (tray.isDestroyed()) return
    tray.setContextMenu(buildMenu())
  }

  tray.on('click', () => deps.onOpen())
  tray.on('right-click', () => {
    if (tray.isDestroyed()) return
    const menu = buildMenu()
    tray.popUpContextMenu(menu)
  })

  refresh()

  return {
    refresh,
    destroy(): void {
      if (!tray.isDestroyed()) tray.destroy()
    }
  }
}
