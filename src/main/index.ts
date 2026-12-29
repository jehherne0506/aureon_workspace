import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, globalShortcut, ipcMain, shell } from 'electron'
import {
  APP_ID,
  APP_NAME,
  DATA_FOLDER_NAME,
  DATA_SUBFOLDERS,
  DEFAULT_HOTKEY
} from '@shared/constants'
import { initDatabase, type AppDatabase } from './db'
import { getPreference, setPreference } from './db/repositories/preferences'
import { registerAllHandlers, type LaunchHandlersApi } from './ipc'
import { windowEventSink } from './ipc/windowEvents'
import { createShortcutService, type ShortcutService } from './services/shortcuts'
import { createStartupService } from './services/startup'
import { createTrayService, type TrayService } from './services/tray'
import {
  createLauncherWindowController,
  type LauncherWindowController
} from './windows/launcherWindow'
import {
  createMainWindowController,
  type MainWindowController
} from './windows/mainWindow'

const isWindows = process.platform === 'win32'

if (!isWindows) {
  console.warn(
    `[aureon] Aureon is built for Windows 11; continuing on ${process.platform} (unsupported).`
  )
}

app.setName(APP_NAME)

/**
 * The data folder holds the database, its backups and the logs.
 * On Windows it is %LOCALAPPDATA%\Aureon, never the roaming profile.
 * AUREON_DATA_DIR overrides it so tests never touch the real folder.
 */
function resolveDataDir(): string {
  const override = process.env.AUREON_DATA_DIR
  if (override !== undefined && override.trim() !== '') {
    return override
  }
  if (isWindows) {
    const localAppData = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
    return join(localAppData, DATA_FOLDER_NAME)
  }
  return join(app.getPath('appData'), DATA_FOLDER_NAME)
}

const dataDir = resolveDataDir()
app.setPath('userData', dataDir)

for (const sub of DATA_SUBFOLDERS) {
  mkdirSync(join(dataDir, sub), { recursive: true })
}

let appDb: AppDatabase | null = null
let launchApi: LaunchHandlersApi | null = null
let shortcuts: ShortcutService | null = null
let tray: TrayService | null = null
let mainController: MainWindowController | null = null
let launcherController: LauncherWindowController | null = null

// Only one copy of Aureon runs at a time. A second launch asks the first one
// for its window and then quits.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    mainController?.showAndFocus()
  })

  void app.whenReady().then(() => {
    if (isWindows) app.setAppUserModelId(APP_ID)

    // Open after the single-instance check so a second copy never touches the
    // database. Migrations run here, before any window needs data.
    appDb = initDatabase(dataDir)

    launcherController = createLauncherWindowController({
      getDb: () => appDb?.db ?? null
    })
    mainController = createMainWindowController({
      getDb: () => appDb?.db ?? null,
      getRunningCount: () => launchApi?.listRunningProcesses().length ?? 0,
      onBeforeQuitApp: () => launcherController?.destroy()
    })

    const events = windowEventSink({
      onAwaitingApproval: () => {
        mainController?.showAndFocus()
      }
    })

    const startup = createStartupService(app)
    shortcuts = createShortcutService({
      registrar: globalShortcut,
      onTrigger: () => {
        launcherController?.toggle()
      },
      onStatus: (status) => {
        events.shortcutConflict?.(status)
      },
      onSave: (accelerator) => {
        if (appDb !== null) setPreference(appDb.db, 'globalShortcut', accelerator)
      }
    })

    // Every IPC channel is registered before any window loads, so the
    // renderer never calls a channel that does not exist.
    launchApi = registerAllHandlers(ipcMain, {
      db: appDb.db,
      dataDir,
      events,
      shortcuts,
      startup,
      quitApp: () => mainController?.requestQuit(),
      hideLauncher: () => launcherController?.hide(),
      openMain: (route) => {
        launcherController?.hide()
        if (route !== undefined) {
          mainController?.navigate(route)
        } else {
          mainController?.showAndFocus()
        }
      },
      appVersion: app.getVersion(),
      openPath: (target) => shell.openPath(target)
    })

    const initialShortcut = getPreference<string>(appDb.db, 'globalShortcut', DEFAULT_HOTKEY)
    shortcuts.init(typeof initialShortcut === 'string' ? initialShortcut : DEFAULT_HOTKEY)

    // Allows end-to-end tests to exercise the exact same toggle path as Ctrl+Alt+K.
    ;(app as NodeJS.EventEmitter).on('aureon:toggle-launcher', () => {
      launcherController?.toggle()
    })

    tray = createTrayService({
      getDb: () => appDb?.db ?? null,
      getRunningProcesses: () => launchApi?.listRunningProcesses() ?? [],
      getShortcutLabel: () => shortcuts?.accelerator() ?? DEFAULT_HOTKEY,
      onOpen: () => mainController?.showAndFocus(),
      onToggleLauncher: () => launcherController?.toggle(),
      onLaunchWorkspace: (workspaceId) => {
        const started = launchApi?.startWorkspaceLaunch(workspaceId)
        // If the workspace has no enabled items, open it so the user sees why.
        if (started === null) {
          mainController?.navigate(`/workspaces/${workspaceId}`)
        }
      },
      onOpenSession: (sessionId) => {
        mainController?.navigate(`/sessions/${sessionId}`)
      },
      onStopProcess: (pid) => {
        void launchApi?.stopRunningProcess(pid)
      },
      onExit: () => {
        void mainController?.requestQuit()
      }
    })

    const mainWindow = mainController.create()
    // Pre-warm the hidden launcher after the main window is ready so
    // Ctrl+Alt+K responds instantly without racing firstWindow() in tests.
    mainWindow.once('ready-to-show', () => {
      launcherController?.prepare()
    })
    // If initial shortcut registration failed before the main window loaded,
    // surface the conflict once the renderer is ready to listen.
    mainWindow.webContents.once('did-finish-load', () => {
      if (shortcuts !== null && !shortcuts.isOk()) {
        events.shortcutConflict?.({ ok: false, conflict: true })
      }
    })

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) mainController?.create()
    })
  })

  app.on('before-quit', () => {
    mainController?.markQuitting()
    launcherController?.destroy()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('will-quit', () => {
    shortcuts?.dispose()
    shortcuts = null
    tray?.destroy()
    tray = null
    appDb?.close()
    appDb = null
  })
}
