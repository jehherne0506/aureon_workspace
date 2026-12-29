/**
 * Sends main -> renderer events to every open Aureon window.
 * Only the app entry point imports this (it needs Electron's BrowserWindow);
 * unit tests register the handlers without it.
 */

import { BrowserWindow } from 'electron'
import { IPC } from '@shared/ipc-contract'
import type { IpcEventSink } from './deps'

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(channel, payload)
    }
  }
}

export interface WindowEventOptions {
  /** Called when a Launch pauses for command approval, so a hidden main window can surface. */
  onAwaitingApproval?: () => void
}

/** The real sink: every window's webContents receives the event. */
export function windowEventSink(options: WindowEventOptions = {}): IpcEventSink {
  return {
    launchProgress: (event) => {
      if (event.state === 'awaiting') {
        options.onAwaitingApproval?.()
      }
      broadcast(IPC.events.launchProgress, event)
    },
    launchResult: (result) => broadcast(IPC.events.launchResult, result),
    shortcutConflict: (status) => broadcast(IPC.events.shortcutConflict, status),
    launcherToggle: () => broadcast(IPC.events.launcherToggle, null)
  }
}
