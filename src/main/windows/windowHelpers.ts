/**
 * Shared helpers for Electron BrowserWindows (main window and Quick Launcher):
 * loading the renderer entry and safely sending an IPC event once loaded.
 */

import { join } from 'node:path'
import { app, type BrowserWindow } from 'electron'

/** Loads the dev server URL or packaged renderer HTML, with an optional hash route. */
export function loadWindowRoute(window: BrowserWindow, hashRoute?: string): void {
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

/** Sends an IPC message to `window`, deferring until `did-finish-load` if still loading. */
export function sendWhenReady(window: BrowserWindow, channel: string, payload: unknown): void {
  const send = (): void => {
    if (!window.isDestroyed()) {
      window.webContents.send(channel, payload)
    }
  }
  if (window.webContents.isLoading()) {
    window.webContents.once('did-finish-load', send)
  } else {
    send()
  }
}
