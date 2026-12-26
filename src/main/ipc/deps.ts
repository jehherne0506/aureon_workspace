import type { DatabaseSync } from 'node:sqlite'
import type { InstalledApp, LaunchProgressEvent, LaunchResult } from '@shared/types'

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
}

const NOOP_EVENT_SINK: IpcEventSink = {
  launchProgress: () => {},
  launchResult: () => {}
}

export function eventSink(deps: IpcDeps): IpcEventSink {
  return deps.events ?? NOOP_EVENT_SINK
}
