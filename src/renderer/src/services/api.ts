/**
 * The renderer's typed client for the main process.
 *
 * `window.aureon` (exposed by the preload) resolves every call to an envelope:
 * `{ ok: true, data }` or `{ ok: false, error }`. This module unwraps the
 * envelope and throws `AureonError` on failure, so views can simply `await`
 * and `try/catch`.
 */

import type {
  AureonApi,
  IpcChannel,
  IpcEnvelope,
  IpcEvents,
  IpcRequests,
  IpcResponses
} from '@shared/ipc-contract'
import type { ValidationProblem } from '@shared/schemas'
import type {
  AppInfo,
  BackupResult,
  InstalledApp,
  LaunchProgressEvent,
  LaunchResult,
  Note,
  OwnedProcess,
  RestorePreview,
  ShortcutStatus,
  StepResult,
  Workspace,
  WorkspaceDetail,
  WorkspaceItem
} from '@shared/types'

/** A failure returned by the main process. `code` is stable; `message` is safe to show. */
export class AureonError extends Error {
  readonly code: string
  readonly details?: unknown

  constructor(code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'AureonError'
    this.code = code
    this.details = details
  }
}

function bridge(): AureonApi {
  const api = window.aureon
  if (api === undefined) {
    throw new AureonError('BRIDGE_UNAVAILABLE', 'The Aureon bridge is not available.')
  }
  return api
}

function unwrap<T>(envelope: IpcEnvelope<T>): T {
  if (envelope.ok) return envelope.data
  throw new AureonError(envelope.error.code, envelope.error.message, envelope.error.details)
}

async function invoke<K extends IpcChannel>(
  call: Promise<IpcEnvelope<IpcResponses[K]>>
): Promise<IpcResponses[K]> {
  return unwrap(await call)
}

async function invokeVoid<K extends IpcChannel>(
  call: Promise<IpcEnvelope<IpcResponses[K]>>
): Promise<void> {
  unwrap(await call)
}

export const api = {
  workspaces: {
    list: (input: IpcRequests['workspaces:list'] = {}): Promise<Workspace[]> =>
      invoke<'workspaces:list'>(bridge().workspaces.list(input)),

    get: (id: string): Promise<WorkspaceDetail> =>
      invoke<'workspaces:get'>(bridge().workspaces.get({ id })),

    create: (input: IpcRequests['workspaces:create']): Promise<Workspace> =>
      invoke<'workspaces:create'>(bridge().workspaces.create(input)),

    update: (id: string, patch: IpcRequests['workspaces:update']['patch']): Promise<Workspace> =>
      invoke<'workspaces:update'>(bridge().workspaces.update({ id, patch })),

    delete: (id: string): Promise<void> =>
      invokeVoid<'workspaces:delete'>(bridge().workspaces.delete({ id })),

    duplicate: (id: string): Promise<Workspace> =>
      invoke<'workspaces:duplicate'>(bridge().workspaces.duplicate({ id })),

    archive: (id: string, archived: boolean): Promise<Workspace> =>
      invoke<'workspaces:archive'>(bridge().workspaces.archive({ id, archived })),

    favourite: (id: string, favourite: boolean): Promise<Workspace> =>
      invoke<'workspaces:favourite'>(bridge().workspaces.favourite({ id, favourite })),

    reorder: (ids: string[]): Promise<void> =>
      invokeVoid<'workspaces:reorder'>(bridge().workspaces.reorder({ ids }))
  },

  items: {
    create: (input: IpcRequests['items:create']): Promise<WorkspaceItem> =>
      invoke<'items:create'>(bridge().items.create(input)),

    update: (id: string, patch: IpcRequests['items:update']['patch']): Promise<WorkspaceItem> =>
      invoke<'items:update'>(bridge().items.update({ id, patch })),

    delete: (id: string): Promise<void> =>
      invokeVoid<'items:delete'>(bridge().items.delete({ id })),

    reorder: (workspaceId: string, ids: string[]): Promise<void> =>
      invokeVoid<'items:reorder'>(bridge().items.reorder({ workspaceId, ids })),

    testLaunch: (id: string, approved?: boolean): Promise<StepResult> =>
      invoke<'items:testLaunch'>(bridge().items.testLaunch({ id, approved })),

    pickExecutable: () =>
      invoke<'items:pickExecutable'>(bridge().items.pickExecutable({})),

    pickFolder: () => invoke<'items:pickFolder'>(bridge().items.pickFolder({})),

    installedApps: (): Promise<InstalledApp[]> =>
      invoke<'items:installedApps'>(bridge().items.installedApps({})),

    validate: (
      itemType: WorkspaceItem['itemType'],
      configuration: unknown
    ): Promise<{ valid: boolean; problems: ValidationProblem[] }> =>
      invoke<'items:validate'>(bridge().items.validate({ itemType, configuration }))
  },

  notes: {
    get: (workspaceId: string): Promise<Note | null> =>
      invoke<'notes:get'>(bridge().notes.get({ workspaceId })),

    save: (
      input: { workspaceId: string } & Omit<IpcRequests['notes:save'], 'workspaceId'>
    ): Promise<Note> => invoke<'notes:save'>(bridge().notes.save(input))
  },

  launch: {
    start: (input: IpcRequests['launch:start']): Promise<{ launchId: string }> =>
      invoke<'launch:start'>(bridge().launch.start(input)),

    restore: (sessionId: string): Promise<{ launchId: string }> =>
      invoke<'launch:restore'>(bridge().launch.restore({ sessionId })),

    cancel: (launchId: string): Promise<void> =>
      invokeVoid<'launch:cancel'>(bridge().launch.cancel({ launchId })),

    retry: (launchId: string, stepIndex: number): Promise<void> =>
      invokeVoid<'launch:retry'>(bridge().launch.retry({ launchId, stepIndex })),

    skip: (launchId: string, stepIndex: number): Promise<void> =>
      invokeVoid<'launch:skip'>(bridge().launch.skip({ launchId, stepIndex })),

    respond: (
      launchId: string,
      stepIndex: number,
      allow: boolean,
      always?: boolean
    ): Promise<void> =>
      invokeVoid<'launch:respond'>(
        bridge().launch.respond({ launchId, stepIndex, allow, always })
      )
  },

  commands: {
    running: (): Promise<OwnedProcess[]> =>
      invoke<'commands:running'>(bridge().commands.running({})),

    stop: (pid: number): Promise<void> =>
      invokeVoid<'commands:stop'>(bridge().commands.stop({ pid }))
  },

  sessions: {
    list: (input: IpcRequests['sessions:list'] = {}) =>
      invoke<'sessions:list'>(bridge().sessions.list(input)),

    create: (input: IpcRequests['sessions:create']) =>
      invoke<'sessions:create'>(bridge().sessions.create(input)),

    rename: (id: string, name: string) =>
      invoke<'sessions:rename'>(bridge().sessions.rename({ id, name })),

    delete: (id: string): Promise<void> =>
      invokeVoid<'sessions:delete'>(bridge().sessions.delete({ id })),

    pin: (id: string, pinned: boolean) =>
      invoke<'sessions:pin'>(bridge().sessions.pin({ id, pinned })),

    get: (id: string) => invoke<'sessions:get'>(bridge().sessions.get({ id })),

    restorePreview: (id: string): Promise<RestorePreview> =>
      invoke<'sessions:restorePreview'>(bridge().sessions.restorePreview({ id }))
  },

  prefs: {
    getAll: (): Promise<Record<string, unknown>> =>
      invoke<'prefs:getAll'>(bridge().prefs.getAll({})),

    set: (key: string, value: unknown): Promise<void> =>
      invokeVoid<'prefs:set'>(bridge().prefs.set({ key, value }))
  },

  app: {
    info: (): Promise<AppInfo> => invoke<'app:info'>(bridge().app.info({})),

    openDataFolder: (): Promise<void> =>
      invokeVoid<'app:openDataFolder'>(bridge().app.openDataFolder({})),

    backup: (): Promise<BackupResult> => invoke<'app:backup'>(bridge().app.backup({})),

    setShortcut: (accelerator: string): Promise<ShortcutStatus> =>
      invoke<'app:setShortcut'>(bridge().app.setShortcut({ accelerator })),

    quit: (): Promise<void> => invokeVoid<'app:quit'>(bridge().app.quit({})),

    hideLauncher: (): Promise<void> =>
      invokeVoid<'app:hideLauncher'>(bridge().app.hideLauncher({})),

    openMain: (route?: string): Promise<void> =>
      invokeVoid<'app:openMain'>(bridge().app.openMain(route === undefined ? {} : { route }))
  },

  events: {
    onLaunchProgress: (listener: (event: LaunchProgressEvent) => void): (() => void) =>
      bridge().events.onLaunchProgress(listener),

    onLaunchResult: (listener: (event: LaunchResult) => void): (() => void) =>
      bridge().events.onLaunchResult(listener),

    onLauncherToggle: (listener: () => void): (() => void) =>
      bridge().events.onLauncherToggle(() => listener()),

    onShortcutConflict: (listener: (event: ShortcutStatus) => void): (() => void) =>
      bridge().events.onShortcutConflict(listener),

    onAppNavigate: (listener: (event: { path: string }) => void): (() => void) =>
      bridge().events.onAppNavigate(listener)
  }
} satisfies Record<string, unknown>

export type ApiClient = typeof api

/** Re-exported so views can type these without reaching into shared. */
export type { IpcEvents }

/** A message that is safe to show for any thrown value. */
export function describeError(error: unknown): string {
  if (error instanceof AureonError) return error.message
  if (error instanceof Error) return error.message
  return 'Something went wrong.'
}

export default api
