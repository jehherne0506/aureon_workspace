import type { DatabaseSync } from 'node:sqlite'
import type { InstalledApp, LaunchProgressEvent, LaunchResult } from '@shared/types'
import type { CommandRuntime } from '../engine/processes'
import type { StepDeps } from '../engine/steps'
import type { ItemPathDeps } from '../security/itemPaths'

/** Events the main process pushes to the renderer windows. */
export interface IpcEventSink {
  launchProgress(event: LaunchProgressEvent): void
  launchResult(result: LaunchResult): void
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
}

const NOOP_EVENT_SINK: IpcEventSink = {
  launchProgress: () => {},
  launchResult: () => {}
}

export function eventSink(deps: IpcDeps): IpcEventSink {
  return deps.events ?? NOOP_EVENT_SINK
}
