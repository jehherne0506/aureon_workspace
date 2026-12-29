/**
 * Domain types shared by the main process, the preload bridge and the renderer.
 * The IPC contract (channels plus request/response shapes) lives in
 * `ipc-contract.ts`; the runtime validation lives in `schemas.ts`.
 *
 * Timestamps are ISO-8601 UTC strings; the renderer formats them in local time.
 */

export type ItemType = 'application' | 'folder' | 'website' | 'command'

export type BrowserChoice = 'default' | 'chrome' | 'edge'

export type CommandShell = 'cmd' | 'powershell'

/** Per-type settings kept in workspace_items.configuration_json. */
export type ApplicationConfiguration = {
  exePath: string
  args: string[]
  workingDir: string
  delayMs: number
}

export type FolderConfiguration = {
  path: string
  description: string
}

export type WebsiteConfiguration = {
  url: string
  browser: BrowserChoice
}

export type CommandConfiguration = {
  shell: CommandShell
  script: string
  workingDirectory: string
  autoRun: boolean
  keepRunning: boolean
  /** null means the command has no timeout. */
  timeoutMs: number | null
}

/** The validated configuration of one item, chosen by its itemType. */
export type TypedItemConfiguration =
  | ApplicationConfiguration
  | FolderConfiguration
  | WebsiteConfiguration
  | CommandConfiguration

/**
 * The stored JSON of an item. Repositories keep whatever JSON they are given;
 * the shape is validated against the per-type schemas when it comes in
 * through IPC.
 */
export type ItemConfiguration = Record<string, unknown>

export interface Workspace {
  id: string
  name: string
  description: string
  /** A key such as "folder", never a path. */
  icon: string
  /** A key such as "slate", never a colour value. */
  accent: string
  favourite: boolean
  sortOrder: number
  /** null means active. */
  archivedAt: string | null
  lastOpenedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface WorkspaceItem {
  id: string
  workspaceId: string
  itemType: ItemType
  name: string
  configuration: ItemConfiguration
  sortOrder: number
  enabled: boolean
  createdAt: string
  updatedAt: string
}

export interface Note {
  workspaceId: string
  currentObjective: string
  nextAction: string
  content: string
  updatedAt: string
}

/** One item as it was frozen inside a Session. */
export interface SnapshotItem {
  itemId: string
  itemType: ItemType
  name: string
  sortOrder: number
  enabled: boolean
  configuration: ItemConfiguration
}

export interface SessionSnapshot {
  v: 1
  items: SnapshotItem[]
}

/** The copy of the Note a Session holds. */
export interface SessionNote {
  currentObjective: string
  nextAction: string
  content: string
}

export interface Session {
  id: string
  workspaceId: string
  name: string
  description: string
  note: SessionNote
  snapshot: SessionSnapshot
  pinned: boolean
  createdAt: string
}

export interface SessionSummary {
  id: string
  workspaceId: string
  name: string
  description: string
  pinned: boolean
  createdAt: string
  itemCount: number
}

export const EMPTY_SESSION_NOTE: SessionNote = {
  currentObjective: '',
  nextAction: '',
  content: ''
}

/** A Workspace with everything the detail view needs. */
export interface WorkspaceDetail extends Workspace {
  items: WorkspaceItem[]
  /** null when the Workspace has never saved a Note. */
  note: Note | null
}

/** A Session with its frozen items flattened for the detail view. */
export interface SessionDetail extends Session {
  items: SnapshotItem[]
}

export type LaunchMode = 'sequential' | 'parallel'

export type StepState =
  | 'pending'
  | 'running'
  | 'awaiting'
  | 'opened'
  | 'failed'
  | 'skipped'
  | 'cancelled'
  | 'stillRunning'

export interface StepError {
  code: string
  message: string
}

/** What actually happened to one item in one Launch. */
export interface StepResult {
  stepIndex: number
  itemId: string
  itemType: ItemType
  name: string
  state: StepState
  message?: string
  error?: StepError
  pid?: number
}

export interface LaunchCounts {
  opened: number
  failed: number
  skipped: number
  stillRunning: number
}

export type LaunchStatus = 'completed' | 'partially-completed' | 'failed' | 'cancelled'

export interface LaunchResult {
  launchId: string
  /** Set on Workspace Launches so the main window can display results started from Quick Launcher or tray. */
  workspaceId?: string
  mode?: LaunchMode
  status: LaunchStatus
  steps: StepResult[]
  counts: LaunchCounts
  durationMs: number
}

/**
 * A Command that is about to run and needs the user's answer first
 * (ADR 0008). It carries the exact text that will run, straight from the
 * item the main process is stepping, so the dialog never shows renderer
 * state that could differ from what the shell receives.
 */
export interface CommandApprovalRequest {
  itemId: string
  name: string
  shell: CommandShell
  script: string
  workingDirectory: string
  /**
   * False during Session Restore, which never edits the Workspace (GLOSSARY).
   * Defaults to true for Workspace Launch.
   */
  canAlwaysAllow?: boolean
}

export interface LaunchProgressEvent {
  launchId: string
  stepIndex: number
  state: StepState
  message?: string
  /** The item this step is about, so a view can find it without guessing. */
  itemId?: string
  /** Set when state is 'awaiting': the command the user is asked to approve. */
  approval?: CommandApprovalRequest
}

export type PreviewProblem =
  | 'missing-exe'
  | 'missing-folder'
  | 'unapproved-command'
  | 'empty-command'

export interface PreviewStep {
  index: number
  kind: ItemType
  name: string
  willRun: boolean
  problem?: PreviewProblem
}

export interface RestorePreview {
  session: Session
  steps: PreviewStep[]
}

/** A process Aureon started itself and may therefore stop. */
export interface OwnedProcess {
  pid: number
  itemId: string
  name: string
  cwd: string
  startedAt: string
  keepRunning: boolean
}

export interface AppInfo {
  version: string
  electron: string
  chrome: string
  node: string
  sqlite: string
  dataDir: string
  dbPath: string
  shortcutOk: boolean
}

/** Result of registering the global shortcut. */
export interface ShortcutStatus {
  ok: boolean
  conflict: boolean
}

export interface BackupResult {
  path: string
}

/** A file or folder chosen in a native dialog; null when cancelled. */
export interface SelectionResult {
  path: string
}

/** One installed Win32 application offered by the application picker. */
export interface InstalledApp {
  name: string
  /** Absolute path of the .exe the Start Menu shortcut points at. */
  exePath: string
}
