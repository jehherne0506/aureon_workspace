/**
 * The IPC contract (plan section 5): channel names, the request and response
 * type of every request/response channel, the event payloads, and the shape
 * of the bridge the preload exposes as `window.aureon`.
 *
 * The names are fixed. Main registers them in `main/ipc`; the preload turns
 * each method into one `ipcRenderer.invoke`; the renderer calls them through
 * `renderer/src/services/api.ts`.
 */

import type {
  AppInfo,
  ApplicationConfiguration,
  BackupResult,
  CommandConfiguration,
  FolderConfiguration,
  InstalledApp,
  LaunchProgressEvent,
  LaunchResult,
  Note,
  OwnedProcess,
  RestorePreview,
  SelectionResult,
  Session,
  SessionDetail,
  SessionSummary,
  ShortcutStatus,
  StepResult,
  WebsiteConfiguration,
  Workspace,
  WorkspaceDetail,
  WorkspaceItem
} from './types'
import type { ValidationProblem } from './schemas'

// ---------------------------------------------------------------------------
// Channel names
// ---------------------------------------------------------------------------

export const IPC = {
  workspaces: {
    list: 'workspaces:list',
    get: 'workspaces:get',
    create: 'workspaces:create',
    update: 'workspaces:update',
    delete: 'workspaces:delete',
    duplicate: 'workspaces:duplicate',
    archive: 'workspaces:archive',
    favourite: 'workspaces:favourite',
    reorder: 'workspaces:reorder'
  },
  items: {
    create: 'items:create',
    update: 'items:update',
    delete: 'items:delete',
    reorder: 'items:reorder',
    testLaunch: 'items:testLaunch',
    pickExecutable: 'items:pickExecutable',
    pickFolder: 'items:pickFolder',
    installedApps: 'items:installedApps',
    validate: 'items:validate'
  },
  notes: {
    get: 'notes:get',
    save: 'notes:save'
  },
  launch: {
    start: 'launch:start',
    restore: 'launch:restore',
    cancel: 'launch:cancel',
    retry: 'launch:retry',
    skip: 'launch:skip',
    respond: 'launch:respond'
  },
  commands: {
    running: 'commands:running',
    stop: 'commands:stop'
  },
  sessions: {
    list: 'sessions:list',
    create: 'sessions:create',
    rename: 'sessions:rename',
    delete: 'sessions:delete',
    pin: 'sessions:pin',
    get: 'sessions:get',
    restorePreview: 'sessions:restorePreview'
  },
  prefs: {
    getAll: 'prefs:getAll',
    set: 'prefs:set'
  },
  app: {
    info: 'app:info',
    openDataFolder: 'app:openDataFolder',
    backup: 'app:backup',
    setShortcut: 'app:setShortcut',
    quit: 'app:quit',
    hideLauncher: 'app:hideLauncher',
    openMain: 'app:openMain'
  },
  events: {
    launchProgress: 'launch:progress',
    launchResult: 'launch:result',
    launcherToggle: 'launcher:toggle',
    shortcutConflict: 'shortcut:conflict',
    appNavigate: 'app:navigate'
  }
} as const

// ---------------------------------------------------------------------------
// Envelope
// ---------------------------------------------------------------------------

/** What a failed request carries; errors never throw across the bridge. */
export interface IpcErrorPayload {
  code: string
  message: string
  details?: unknown
}

/** Every invoke resolves to this envelope; the renderer unwraps it. */
export type IpcEnvelope<T> = { ok: true; data: T } | { ok: false; error: IpcErrorPayload }

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

/** The discriminated union of items:create, one branch per item type. */
export type ItemCreateRequest =
  | {
      workspaceId: string
      itemType: 'application'
      name: string
      configuration: ApplicationConfiguration
    }
  | {
      workspaceId: string
      itemType: 'folder'
      name: string
      configuration: FolderConfiguration
    }
  | {
      workspaceId: string
      itemType: 'website'
      name: string
      configuration: WebsiteConfiguration
    }
  | {
      workspaceId: string
      itemType: 'command'
      name: string
      configuration: CommandConfiguration
    }

export interface WorkspaceCreateRequest {
  name: string
  description?: string
  icon?: string
  accent?: string
}

export interface WorkspaceUpdatePatch {
  name?: string
  description?: string
  icon?: string
  accent?: string
}

export interface ItemUpdatePatch {
  name?: string
  configuration?: unknown
  enabled?: boolean
}

export interface IpcRequests {
  'workspaces:list': { includeArchived?: boolean }
  'workspaces:get': { id: string }
  'workspaces:create': WorkspaceCreateRequest
  'workspaces:update': { id: string; patch: WorkspaceUpdatePatch }
  'workspaces:delete': { id: string }
  'workspaces:duplicate': { id: string }
  'workspaces:archive': { id: string; archived: boolean }
  'workspaces:favourite': { id: string; favourite: boolean }
  'workspaces:reorder': { ids: string[] }

  'items:create': ItemCreateRequest
  'items:update': { id: string; patch: ItemUpdatePatch }
  'items:delete': { id: string }
  'items:reorder': { workspaceId: string; ids: string[] }
  /** `approved` is the user's "Run once" answer for an unapproved Command. */
  'items:testLaunch': { id: string; approved?: boolean }
  'items:pickExecutable': Record<string, never>
  'items:pickFolder': Record<string, never>
  'items:installedApps': Record<string, never>
  'items:validate': { itemType: WorkspaceItem['itemType']; configuration: unknown }

  'notes:get': { workspaceId: string }
  'notes:save': {
    workspaceId: string
    current_objective: string
    next_action: string
    content: string
  }

  'launch:start': { workspaceId: string; mode?: 'sequential' | 'parallel' }
  'launch:restore': { sessionId: string }
  'launch:cancel': { launchId: string }
  'launch:retry': { launchId: string; stepIndex: number }
  'launch:skip': { launchId: string; stepIndex: number }
  'launch:respond': { launchId: string; stepIndex: number; allow: boolean; always?: boolean }

  'commands:running': Record<string, never>
  'commands:stop': { pid: number }

  'sessions:list': { workspaceId?: string; query?: string }
  'sessions:create': { workspaceId: string; name: string; description?: string }
  'sessions:rename': { id: string; name: string }
  'sessions:delete': { id: string }
  'sessions:pin': { id: string; pinned: boolean }
  'sessions:get': { id: string }
  'sessions:restorePreview': { id: string }

  'prefs:getAll': Record<string, never>
  'prefs:set': { key: string; value: unknown }

  'app:info': Record<string, never>
  'app:openDataFolder': Record<string, never>
  'app:backup': Record<string, never>
  'app:setShortcut': { accelerator: string }
  'app:quit': Record<string, never>
  'app:hideLauncher': Record<string, never>
  'app:openMain': { route?: string }
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

/**
 * Responses of every channel. `null` stands for a channel that has no data
 * to return (`-> void` in the contract).
 */
export interface IpcResponses {
  'workspaces:list': Workspace[]
  'workspaces:get': WorkspaceDetail
  'workspaces:create': Workspace
  'workspaces:update': Workspace
  'workspaces:delete': null
  'workspaces:duplicate': Workspace
  'workspaces:archive': Workspace
  'workspaces:favourite': Workspace
  'workspaces:reorder': null

  'items:create': WorkspaceItem
  'items:update': WorkspaceItem
  'items:delete': null
  'items:reorder': null
  'items:testLaunch': StepResult
  'items:pickExecutable': SelectionResult | null
  'items:pickFolder': SelectionResult | null
  'items:installedApps': InstalledApp[]
  'items:validate': { valid: boolean; problems: ValidationProblem[] }

  'notes:get': Note | null
  'notes:save': Note

  'launch:start': { launchId: string }
  'launch:restore': { launchId: string }
  'launch:cancel': null
  'launch:retry': null
  'launch:skip': null
  'launch:respond': null

  'commands:running': OwnedProcess[]
  'commands:stop': null

  'sessions:list': SessionSummary[]
  'sessions:create': Session
  'sessions:rename': Session
  'sessions:delete': null
  'sessions:pin': Session
  'sessions:get': SessionDetail
  'sessions:restorePreview': RestorePreview

  'prefs:getAll': Record<string, unknown>
  'prefs:set': null

  'app:info': AppInfo
  'app:openDataFolder': null
  'app:backup': BackupResult
  'app:setShortcut': ShortcutStatus
  'app:quit': null
  'app:hideLauncher': null
  'app:openMain': null
}

export type IpcChannel = keyof IpcRequests

/** Every request/response channel name, for tests and completeness checks. */
export const IPC_CHANNELS: readonly IpcChannel[] = [
  ...Object.values(IPC.workspaces),
  ...Object.values(IPC.items),
  ...Object.values(IPC.notes),
  ...Object.values(IPC.launch),
  ...Object.values(IPC.commands),
  ...Object.values(IPC.sessions),
  ...Object.values(IPC.prefs),
  ...Object.values(IPC.app)
]

// ---------------------------------------------------------------------------
// Events (main -> renderer)
// ---------------------------------------------------------------------------

export interface IpcEvents {
  'launch:progress': LaunchProgressEvent
  'launch:result': LaunchResult
  'launcher:toggle': null
  'shortcut:conflict': ShortcutStatus
  'app:navigate': { path: string }
}

export type IpcEventChannel = keyof IpcEvents

// ---------------------------------------------------------------------------
// The bridge: window.aureon
// ---------------------------------------------------------------------------

/** One bridge method = one ipcRenderer.invoke on the given channel. */
export type AureonInvoke<K extends IpcChannel> = (
  input: IpcRequests[K]
) => Promise<IpcEnvelope<IpcResponses[K]>>

/** Subscribes main -> renderer events; the returned function unsubscribes. */
export type AureonSubscribe<K extends IpcEventChannel> = (
  listener: (payload: IpcEvents[K]) => void
) => () => void

/** The API the preload exposes to the renderer as `window.aureon`. */
export interface AureonApi {
  readonly ready: true
  workspaces: {
    list: AureonInvoke<'workspaces:list'>
    get: AureonInvoke<'workspaces:get'>
    create: AureonInvoke<'workspaces:create'>
    update: AureonInvoke<'workspaces:update'>
    delete: AureonInvoke<'workspaces:delete'>
    duplicate: AureonInvoke<'workspaces:duplicate'>
    archive: AureonInvoke<'workspaces:archive'>
    favourite: AureonInvoke<'workspaces:favourite'>
    reorder: AureonInvoke<'workspaces:reorder'>
  }
  items: {
    create: AureonInvoke<'items:create'>
    update: AureonInvoke<'items:update'>
    delete: AureonInvoke<'items:delete'>
    reorder: AureonInvoke<'items:reorder'>
    testLaunch: AureonInvoke<'items:testLaunch'>
    pickExecutable: AureonInvoke<'items:pickExecutable'>
    pickFolder: AureonInvoke<'items:pickFolder'>
    installedApps: AureonInvoke<'items:installedApps'>
    validate: AureonInvoke<'items:validate'>
  }
  notes: {
    get: AureonInvoke<'notes:get'>
    save: AureonInvoke<'notes:save'>
  }
  launch: {
    start: AureonInvoke<'launch:start'>
    restore: AureonInvoke<'launch:restore'>
    cancel: AureonInvoke<'launch:cancel'>
    retry: AureonInvoke<'launch:retry'>
    skip: AureonInvoke<'launch:skip'>
    respond: AureonInvoke<'launch:respond'>
  }
  commands: {
    running: AureonInvoke<'commands:running'>
    stop: AureonInvoke<'commands:stop'>
  }
  sessions: {
    list: AureonInvoke<'sessions:list'>
    create: AureonInvoke<'sessions:create'>
    rename: AureonInvoke<'sessions:rename'>
    delete: AureonInvoke<'sessions:delete'>
    pin: AureonInvoke<'sessions:pin'>
    get: AureonInvoke<'sessions:get'>
    restorePreview: AureonInvoke<'sessions:restorePreview'>
  }
  prefs: {
    getAll: AureonInvoke<'prefs:getAll'>
    set: AureonInvoke<'prefs:set'>
  }
  app: {
    info: AureonInvoke<'app:info'>
    openDataFolder: AureonInvoke<'app:openDataFolder'>
    backup: AureonInvoke<'app:backup'>
    setShortcut: AureonInvoke<'app:setShortcut'>
    quit: AureonInvoke<'app:quit'>
    hideLauncher: AureonInvoke<'app:hideLauncher'>
    openMain: AureonInvoke<'app:openMain'>
  }
  events: {
    onLaunchProgress: AureonSubscribe<'launch:progress'>
    onLaunchResult: AureonSubscribe<'launch:result'>
    onLauncherToggle: AureonSubscribe<'launcher:toggle'>
    onShortcutConflict: AureonSubscribe<'shortcut:conflict'>
    onAppNavigate: AureonSubscribe<'app:navigate'>
  }
}
