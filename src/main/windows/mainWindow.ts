/**
 * Main window lifecycle: creation, focus, close-to-tray, confirm-on-exit,
 * and navigation requests from the tray or Quick Launcher.
 */

import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { app, BrowserWindow, dialog, nativeTheme } from 'electron'
import { APP_NAME, MAIN_WINDOW } from '@shared/constants'
import { IPC } from '@shared/ipc-contract'
import { getPreference } from '../db/repositories/preferences'
import { resolveAppIconPath } from './icon'
import { loadWindowRoute, sendWhenReady } from './windowHelpers'

export interface MainWindowDeps {
  getDb: () => DatabaseSync | null
  getRunningCount: () => number
  onBeforeQuitApp: () => void
}

export interface MainWindowController {
  create(): BrowserWindow
  get(): BrowserWindow | null
  showAndFocus(): BrowserWindow
  navigate(path: string): void
  markQuitting(): void
  requestQuit(): Promise<boolean>
}

export function createMainWindowController(deps: MainWindowDeps): MainWindowController {
  let mainWindow: BrowserWindow | null = null
  let quitting = false

  function readBoolPref(key: 'closeToTray' | 'confirmOnExit', fallback: boolean): boolean {
    const db = deps.getDb()
    if (db === null) return fallback
    const value = getPreference<boolean>(db, key, fallback)
    return typeof value === 'boolean' ? value : fallback
  }

  async function confirmExitIfNeeded(): Promise<boolean> {
    if (!readBoolPref('confirmOnExit', false)) return true

    const running = deps.getRunningCount()
    const detail =
      running > 0
        ? `Aureon has ${running} running ${running === 1 ? 'command' : 'commands'}. Commands set to stay after exit will keep running; short commands will stop.`
        : 'Commands set to stay after exit will keep running in the background.'

    const options = {
      type: 'question' as const,
      buttons: ['Exit Aureon', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      title: `Exit ${APP_NAME}`,
      message: `Exit ${APP_NAME}?`,
      detail,
      noLink: true
    }

    // Only parent to mainWindow when it is visible; parenting to a hidden
    // window on Windows can prevent the dialog from surfacing on Tray -> Exit.
    const result =
      mainWindow !== null && !mainWindow.isDestroyed() && mainWindow.isVisible()
        ? await dialog.showMessageBox(mainWindow, options)
        : await dialog.showMessageBox(options)

    return result.response === 0
  }

  async function requestQuit(): Promise<boolean> {
    if (quitting) return true
    const confirmed = await confirmExitIfNeeded()
    if (!confirmed) return false
    quitting = true
    deps.onBeforeQuitApp()
    app.quit()
    return true
  }

  function resolveBackgroundColor(): string {
    const db = deps.getDb()
    const pref = db !== null ? getPreference<string>(db, 'theme', 'system') : 'system'
    const isLight =
      pref === 'light' || (pref !== 'dark' && !nativeTheme.shouldUseDarkColors)
    return isLight ? '#f4f5f8' : '#090b10'
  }

  function create(): BrowserWindow {
    const window = new BrowserWindow({
      width: MAIN_WINDOW.width,
      height: MAIN_WINDOW.height,
      minWidth: MAIN_WINDOW.minWidth,
      minHeight: MAIN_WINDOW.minHeight,
      show: false,
      title: APP_NAME,
      icon: resolveAppIconPath(),
      backgroundColor: resolveBackgroundColor(),
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false
      }
    })

    mainWindow = window
    window.on('ready-to-show', () => {
      if (!window.isDestroyed()) window.show()
    })

    window.on('close', (event) => {
      if (quitting) return

      if (readBoolPref('closeToTray', true)) {
        event.preventDefault()
        window.hide()
        return
      }

      if (readBoolPref('confirmOnExit', false)) {
        event.preventDefault()
        void requestQuit()
        return
      }

      // Close-to-tray is off and no confirmation is needed: tear down any
      // hidden auxiliary windows (such as the pre-warmed launcher) so the app
      // really exits instead of lingering in the background.
      quitting = true
      deps.onBeforeQuitApp()
    })

    window.on('closed', () => {
      if (mainWindow === window) {
        mainWindow = null
      }
    })

    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    loadWindowRoute(window)

    return window
  }

  function showAndFocus(): BrowserWindow {
    if (mainWindow === null || mainWindow.isDestroyed()) {
      return create()
    }
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
    return mainWindow
  }

  function navigate(path: string): void {
    const window = showAndFocus()
    sendWhenReady(window, IPC.events.appNavigate, { path })
  }

  return {
    create,
    get: () => (mainWindow !== null && !mainWindow.isDestroyed() ? mainWindow : null),
    showAndFocus,
    navigate,
    markQuitting: () => {
      quitting = true
    },
    requestQuit
  }
}
