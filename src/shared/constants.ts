/** Names and numbers the whole app agrees on. */

/** The product name shown in the window title, the tray and the installer. */
export const APP_NAME = 'Aureon'

/** Windows application id used by the installer and the taskbar grouping. */
export const APP_ID = 'com.aureon.app'

/** Default launcher hotkey (Electron accelerator syntax). */
export const DEFAULT_HOTKEY = 'Control+Alt+K'

/** Folder name under %LOCALAPPDATA% that holds the database and its backups. */
export const DATA_FOLDER_NAME = 'Aureon'

/** File name of the SQLite database inside the data folder. */
export const DB_FILE_NAME = 'context.db'

/** Sub-folders created inside the data folder at startup. */
export const DATA_SUBFOLDERS = ['backups', 'logs'] as const

/** Main window size rules. */
export const MAIN_WINDOW = {
  width: 1200,
  height: 800,
  minWidth: 960,
  minHeight: 640
} as const

/** Quick Launcher window size (frameless, always-on-top, skipTaskbar). */
export const LAUNCHER_WINDOW = {
  width: 540,
  height: 420
} as const

/** The keys and default values of every preference (plan section 4). */
export const PREFERENCE_DEFAULTS = {
  theme: 'system',
  accent: 'slate',
  density: 'comfortable',
  sidebarCollapsed: false,
  landingScreen: 'home',
  closeToTray: true,
  confirmOnExit: false,
  defaultLaunchMode: 'sequential',
  globalShortcut: DEFAULT_HOTKEY,
  startWithWindows: false
} as const

export type PreferenceKey = keyof typeof PREFERENCE_DEFAULTS

/** Every preference key, in the order the Settings screen shows them. */
export const PREFERENCE_KEYS = Object.keys(PREFERENCE_DEFAULTS) as PreferenceKey[]
