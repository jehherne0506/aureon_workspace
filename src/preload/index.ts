import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import {
  IPC,
  type AureonApi,
  type IpcEventChannel,
  type IpcEvents
} from '@shared/ipc-contract'

/** Subscribes to one main -> renderer event; the returned function unsubscribes. */
function subscribe<K extends IpcEventChannel>(
  channel: string,
  listener: (payload: IpcEvents[K]) => void
): () => void {
  const wrapped = (_event: IpcRendererEvent, payload: IpcEvents[K]): void => {
    listener(payload)
  }
  ipcRenderer.on(channel, wrapped)
  return () => {
    ipcRenderer.removeListener(channel, wrapped)
  }
}

// The bridge has no logic of its own: each method is one invoke on a fixed
// channel, and each event subscription is one listener. Validation and
// behaviour live in the main process.
const api: AureonApi = {
  ready: true,

  workspaces: {
    list: (input) => ipcRenderer.invoke(IPC.workspaces.list, input),
    get: (input) => ipcRenderer.invoke(IPC.workspaces.get, input),
    create: (input) => ipcRenderer.invoke(IPC.workspaces.create, input),
    update: (input) => ipcRenderer.invoke(IPC.workspaces.update, input),
    delete: (input) => ipcRenderer.invoke(IPC.workspaces.delete, input),
    duplicate: (input) => ipcRenderer.invoke(IPC.workspaces.duplicate, input),
    archive: (input) => ipcRenderer.invoke(IPC.workspaces.archive, input),
    favourite: (input) => ipcRenderer.invoke(IPC.workspaces.favourite, input),
    reorder: (input) => ipcRenderer.invoke(IPC.workspaces.reorder, input)
  },

  items: {
    create: (input) => ipcRenderer.invoke(IPC.items.create, input),
    update: (input) => ipcRenderer.invoke(IPC.items.update, input),
    delete: (input) => ipcRenderer.invoke(IPC.items.delete, input),
    reorder: (input) => ipcRenderer.invoke(IPC.items.reorder, input),
    testLaunch: (input) => ipcRenderer.invoke(IPC.items.testLaunch, input),
    pickExecutable: (input) => ipcRenderer.invoke(IPC.items.pickExecutable, input),
    pickFolder: (input) => ipcRenderer.invoke(IPC.items.pickFolder, input),
    installedApps: (input) => ipcRenderer.invoke(IPC.items.installedApps, input),
    validate: (input) => ipcRenderer.invoke(IPC.items.validate, input)
  },

  notes: {
    get: (input) => ipcRenderer.invoke(IPC.notes.get, input),
    save: (input) => ipcRenderer.invoke(IPC.notes.save, input)
  },

  launch: {
    start: (input) => ipcRenderer.invoke(IPC.launch.start, input),
    restore: (input) => ipcRenderer.invoke(IPC.launch.restore, input),
    cancel: (input) => ipcRenderer.invoke(IPC.launch.cancel, input),
    retry: (input) => ipcRenderer.invoke(IPC.launch.retry, input),
    skip: (input) => ipcRenderer.invoke(IPC.launch.skip, input),
    respond: (input) => ipcRenderer.invoke(IPC.launch.respond, input)
  },

  commands: {
    running: (input) => ipcRenderer.invoke(IPC.commands.running, input),
    stop: (input) => ipcRenderer.invoke(IPC.commands.stop, input)
  },

  sessions: {
    list: (input) => ipcRenderer.invoke(IPC.sessions.list, input),
    create: (input) => ipcRenderer.invoke(IPC.sessions.create, input),
    rename: (input) => ipcRenderer.invoke(IPC.sessions.rename, input),
    delete: (input) => ipcRenderer.invoke(IPC.sessions.delete, input),
    pin: (input) => ipcRenderer.invoke(IPC.sessions.pin, input),
    get: (input) => ipcRenderer.invoke(IPC.sessions.get, input),
    restorePreview: (input) => ipcRenderer.invoke(IPC.sessions.restorePreview, input)
  },

  prefs: {
    getAll: (input) => ipcRenderer.invoke(IPC.prefs.getAll, input),
    set: (input) => ipcRenderer.invoke(IPC.prefs.set, input)
  },

  app: {
    info: (input) => ipcRenderer.invoke(IPC.app.info, input),
    openDataFolder: (input) => ipcRenderer.invoke(IPC.app.openDataFolder, input),
    backup: (input) => ipcRenderer.invoke(IPC.app.backup, input),
    setShortcut: (input) => ipcRenderer.invoke(IPC.app.setShortcut, input),
    quit: (input) => ipcRenderer.invoke(IPC.app.quit, input),
    hideLauncher: (input) => ipcRenderer.invoke(IPC.app.hideLauncher, input),
    openMain: (input) => ipcRenderer.invoke(IPC.app.openMain, input)
  },

  events: {
    onLaunchProgress: (listener) => subscribe<'launch:progress'>(IPC.events.launchProgress, listener),
    onLaunchResult: (listener) => subscribe<'launch:result'>(IPC.events.launchResult, listener),
    onLauncherToggle: (listener) =>
      subscribe<'launcher:toggle'>(IPC.events.launcherToggle, () => listener(null)),
    onShortcutConflict: (listener) =>
      subscribe<'shortcut:conflict'>(IPC.events.shortcutConflict, listener),
    onAppNavigate: (listener) => subscribe<'app:navigate'>(IPC.events.appNavigate, listener)
  }
}

contextBridge.exposeInMainWorld('aureon', api)
