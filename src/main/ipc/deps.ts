import type { DatabaseSync } from 'node:sqlite'
import type {
  InstalledApp,
  LaunchProgressEvent,
  LaunchResult,
  ShortcutStatus
} from '@shared/types'
import type { CommandRuntime } from '../engine/processes'
import type { StepDeps } from '../engine/steps'
import type { ItemPathDeps } from '../security/itemPaths'
import type { ShortcutService } from '../services/shortcuts'
import type { StartupService } from '../services/startup'

/** Events the main process pushes to the renderer windows. */
export interface IpcEventSink {
  launchProgress(event: LaunchProgressEvent): void
  launchResult(result: LaunchResult): void
  shortcutConflict?(status: ShortcutStatus): void
}

export interface IpcDeps {
  db: DatabaseSync
  dataDir: string
  /**
   * Where main -> renderer events go. Optional so tests can register the
   * handlers without a window; a missing sink drops the events.
   */
  events?: IpcEventSink
  /** Overrides the Start Menu scan behind items:installedApps in tests. */
  installedApps?: () => Promise<InstalledApp[]>
  /**
   * Overrides the spawn, shell and browser lookup behind items:testLaunch so
   * unit tests never open a real window or browser.
   */
  stepDeps?: Partial<StepDeps>
  /** Overrides the command spawn, taskkill, settle window and registry. */
  commandRuntime?: Partial<CommandRuntime>
  /** Overrides the disk checks behind items:validate in tests. */
  itemPathDeps?: ItemPathDeps
  /** Global shortcut manager behind app:setShortcut (P12). */
  shortcuts?: ShortcutService
  /** Start-with-Windows login item manager behind startWithWindows pref (P12). */
  startup?: StartupService
  /** Quits the app (honouring confirmOnExit) behind app:quit (P12). */
  quitApp?: () => Promise<boolean> | void
  /** Hides the Quick Launcher window behind app:hideLauncher (P12). */
  hideLauncher?: () => void
  /** Shows the main window and optionally navigates to a route behind app:openMain (P12). */
  openMain?: (route?: string) => void
  /** Overrides app.getVersion() behind app:info in tests (P13). */
  appVersion?: string
  /** Overrides shell.openPath behind app:openDataFolder in tests (P13). */
  openPath?: (target: string) => Promise<string>
}

const NOOP_EVENT_SINK: IpcEventSink = {
  launchProgress: () => {},
  launchResult: () => {}
}

export function eventSink(deps: IpcDeps): IpcEventSink {
  return deps.events ?? NOOP_EVENT_SINK
}
