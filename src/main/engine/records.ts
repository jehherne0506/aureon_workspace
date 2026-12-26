/**
 * In-memory records of the Launches started in this session.
 * Nothing is persisted: v0.1 has no activity table (ADR 0007).
 */

import type { LaunchMode, LaunchStatus, StepResult } from '@shared/types'

export interface LaunchRecord {
  launchId: string
  workspaceId: string
  startedAt: string
  mode: LaunchMode
  status: LaunchStatus | 'running'
  /** Every step that has settled so far, in stepIndex order. */
  steps: StepResult[]
  /** How long the Launch took; 0 until it finishes. */
  durationMs: number
  /** True while the engine is still stepping (or re-running one step). */
  running: boolean
}

export class LaunchRecords {
  private readonly byId = new Map<string, LaunchRecord>()

  /** Creates a record for a Launch that is about to run. */
  start(launchId: string, workspaceId: string, mode: LaunchMode = 'sequential'): LaunchRecord {
    const record: LaunchRecord = {
      launchId,
      workspaceId,
      startedAt: new Date().toISOString(),
      mode,
      status: 'running',
      steps: [],
      durationMs: 0,
      running: true
    }
    this.byId.set(launchId, record)
    return record
  }

  get(launchId: string): LaunchRecord | null {
    return this.byId.get(launchId) ?? null
  }

  list(): LaunchRecord[] {
    return [...this.byId.values()]
  }

  remove(launchId: string): boolean {
    return this.byId.delete(launchId)
  }
}
