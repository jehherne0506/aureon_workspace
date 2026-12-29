/**
 * Main window lifecycle: creation, focus, close-to-tray, confirm-on-exit,
 * and navigation requests from the tray or Quick Launcher.
 */

import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { app, BrowserWindow, dialog } from 'electron'
import { APP_NAME, MAIN_WINDOW } from '@shared/constants'
import { IPC } from '@shared/ipc-contract'
import { getPreference } from '../db/repositories/preferences'
import { resolveAppIconPath } from './icon'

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

function loadRendererRoute(window: BrowserWindow, hashRoute?: string): void {
  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && rendererUrl !== undefined && rendererUrl !== '') {
    const target = hashRoute ? `${rendererUrl}#${hashRoute}` : rendererUrl
    void window.loadURL(target)
  } else {
    const filePath = join(__dirname, '../renderer/index.html')
    if (hashRoute) {
      void window.loadFile(filePath, { hash: hashRoute })
    } else {
      void window.loadFile(filePath)
    }
  }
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

    const result =
      mainWindow !== null && !mainWindow.isDestroyed()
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

  function create(): BrowserWindow {
    const window = new BrowserWindow({
      width: MAIN_WINDOW.width,
      height: MAIN_WINDOW.height,
      minWidth: MAIN_WINDOW.minWidth,
      minHeight: MAIN_WINDOW.minHeight,
      show: false,
      title: APP_NAME,
      icon: resolveAppIconPath(),
      backgroundColor: '#0b1120',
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
      }
    })

    window.on('closed', () => {
      if (mainWindow === window) {
        mainWindow = null
      }
    })

    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    loadRendererRoute(window)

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
    const send = (): void => {
      if (!window.isDestroyed()) {
        window.webContents.send(IPC.events.appNavigate, { path })
      }
    }
    if (window.webContents.isLoading()) {
      window.webContents.once('did-finish-load', send)
    } else {
      send()
    }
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
