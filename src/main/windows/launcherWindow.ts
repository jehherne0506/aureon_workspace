/**
 * Quick Launcher window: frameless, always-on-top, skipTaskbar, centered on
 * the display under the user's cursor. Shown by the global shortcut
 * (Ctrl+Alt+K) or tray menu, and hidden immediately on blur or Esc.
 */

import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { BrowserWindow, nativeTheme, screen } from 'electron'
import { APP_NAME, LAUNCHER_WINDOW } from '@shared/constants'
import { IPC } from '@shared/ipc-contract'
import { getPreference } from '../db/repositories/preferences'
import { loadWindowRoute, sendWhenReady } from './windowHelpers'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface WindowSize {
  width: number
  height: number
}

/**
 * Places the launcher centered horizontally on `workArea` and in the upper
 * third vertically (like Spotlight/Raycast), clamped inside `workArea` so it
 * never clips off-screen on small or portrait monitors.
 */
export function computeLauncherBounds(workArea: Rect, size: WindowSize): Rect {
  const width = Math.min(size.width, workArea.width)
  const height = Math.min(size.height, workArea.height)
  const rawX = workArea.x + Math.round((workArea.width - width) / 2)
  const rawY = workArea.y + Math.round((workArea.height - height) * 0.28)
  const maxX = workArea.x + workArea.width - width
  const maxY = workArea.y + workArea.height - height
  return {
    x: Math.max(workArea.x, Math.min(rawX, maxX)),
    y: Math.max(workArea.y, Math.min(rawY, maxY)),
    width,
    height
  }
}

export interface LauncherWindowController {
  /** Pre-creates the hidden launcher window so first toggle is instant. */
  prepare(): BrowserWindow
  /** Shows if hidden, hides if visible. */
  toggle(): void
  show(): void
  hide(): void
  isVisible(): boolean
  get(): BrowserWindow | null
  destroy(): void
}

export interface LauncherWindowDeps {
  getDb?: () => DatabaseSync | null
}

export function createLauncherWindowController(
  deps: LauncherWindowDeps = {}
): LauncherWindowController {
  let launcherWindow: BrowserWindow | null = null
  let allowClose = false
  let lastShownAt = 0
  let pendingHide: ReturnType<typeof setTimeout> | null = null

  function resolveBackgroundColor(): string {
    const db = deps.getDb?.() ?? null
    const pref = db !== null ? getPreference<string>(db, 'theme', 'system') : 'system'
    const isLight =
      pref === 'light' || (pref !== 'dark' && !nativeTheme.shouldUseDarkColors)
    return isLight ? '#f8fafc' : '#0f172a'
  }

  function clearPendingHide(): void {
    if (pendingHide !== null) {
      clearTimeout(pendingHide)
      pendingHide = null
    }
  }

  function create(): BrowserWindow {
    const window = new BrowserWindow({
      width: LAUNCHER_WINDOW.width,
      height: LAUNCHER_WINDOW.height,
      frame: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      title: `${APP_NAME} Launcher`,
      backgroundColor: resolveBackgroundColor(),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    })

    launcherWindow = window
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

    // Hide instead of closing if the user presses Alt+F4 on the launcher.
    window.on('close', (event) => {
      if (allowClose) return
      event.preventDefault()
      window.hide()
    })

    window.on('blur', () => {
      // Ignore spurious Windows focus-transition blurs right after show().
      if (Date.now() - lastShownAt < 150) return
      if (!window.isDestroyed() && window.isVisible()) {
        window.hide()
      }
    })

    // Safety net: Esc hides even if focus left the search input.
    window.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault()
        if (!window.isDestroyed()) window.hide()
      }
    })

    window.on('closed', () => {
      if (launcherWindow === window) {
        launcherWindow = null
      }
    })

    loadWindowRoute(window, '/launcher')
    return window
  }

  function ensure(): BrowserWindow {
    if (launcherWindow !== null && !launcherWindow.isDestroyed()) {
      return launcherWindow
    }
    return create()
  }

  function show(): void {
    clearPendingHide()
    const window = ensure()
    const cursor = screen.getCursorScreenPoint()
    const display = screen.getDisplayNearestPoint(cursor)
    const bounds = computeLauncherBounds(display.workArea, LAUNCHER_WINDOW)
    lastShownAt = Date.now()
    window.setBounds(bounds)
    window.show()
    window.focus()
    sendWhenReady(window, IPC.events.launcherToggle, null)
  }

  function hide(): void {
    const target = launcherWindow
    if (target === null || target.isDestroyed() || !target.isVisible()) return
    clearPendingHide()
    // Short defer lets Chromium finish in-flight keyUp/click compositor acks
    // before the window hides (imperceptible visually, avoids CDP/input stalls).
    pendingHide = setTimeout(() => {
      pendingHide = null
      if (!target.isDestroyed() && target.isVisible()) {
        target.hide()
      }
    }, 40)
  }

  function toggle(): void {
    if (launcherWindow !== null && !launcherWindow.isDestroyed() && launcherWindow.isVisible()) {
      hide()
    } else {
      show()
    }
  }

  function destroy(): void {
    clearPendingHide()
    allowClose = true
    if (launcherWindow !== null && !launcherWindow.isDestroyed()) {
      launcherWindow.destroy()
    }
    launcherWindow = null
  }

  return {
    prepare: ensure,
    toggle,
    show,
    hide,
    isVisible: () =>
      launcherWindow !== null && !launcherWindow.isDestroyed() && launcherWindow.isVisible(),
    get: () => (launcherWindow !== null && !launcherWindow.isDestroyed() ? launcherWindow : null),
    destroy
  }
}
