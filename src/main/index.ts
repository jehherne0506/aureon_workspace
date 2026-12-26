import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain } from 'electron'
import {
  APP_ID,
  APP_NAME,
  DATA_FOLDER_NAME,
  DATA_SUBFOLDERS,
  MAIN_WINDOW
} from '@shared/constants'
import { initDatabase, type AppDatabase } from './db'
import { registerAllHandlers } from './ipc'
import { windowEventSink } from './ipc/windowEvents'

const isWindows = process.platform === 'win32'

if (!isWindows) {
  console.warn(`[aureon] Aureon is built for Windows 11; continuing on ${process.platform} (unsupported).`)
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

let mainWindow: BrowserWindow | null = null
let appDb: AppDatabase | null = null

/**
 * The window icon: the same logo the sidebar shows, at 256 px.
 * It ships in resources/ beside the app, so a missing file must not stop the window.
 */
function resolveWindowIcon(): string | undefined {
  const candidates = [
    join(process.resourcesPath, 'icon.png'),
    join(__dirname, '../../resources/icon.png')
  ]
  return candidates.find((path) => existsSync(path))
}

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: MAIN_WINDOW.width,
    height: MAIN_WINDOW.height,
    minWidth: MAIN_WINDOW.minWidth,
    minHeight: MAIN_WINDOW.minHeight,
    show: false,
    title: APP_NAME,
    icon: resolveWindowIcon(),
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
  window.on('ready-to-show', () => window.show())
  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null
    }
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && rendererUrl !== undefined && rendererUrl !== '') {
    void window.loadURL(rendererUrl)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return window
}

function focusMainWindow(): void {
  if (mainWindow === null) {
    createMainWindow()
    return
  }
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

// Only one copy of Aureon runs at a time. A second launch asks the first one
// for its window and then quits.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => focusMainWindow())

  void app.whenReady().then(() => {
    if (isWindows) app.setAppUserModelId(APP_ID)
    // Open after the single-instance check so a second copy never touches the
    // database. Migrations run here, before any window needs data.
    appDb = initDatabase(dataDir)
    // Every IPC channel is registered before the window loads, so the
    // renderer never calls a channel that does not exist.
    registerAllHandlers(ipcMain, { db: appDb.db, dataDir, events: windowEventSink() })
    createMainWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('will-quit', () => {
    appDb?.close()
    appDb = null
  })
}
