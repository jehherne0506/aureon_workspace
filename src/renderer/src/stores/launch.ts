/**
 * The Launch the screen is showing: its steps and their states, the final
 * result, and the three things a user can do to it (Cancel while it runs,
 * Retry or Skip a failed step, Stop a Command that is still running).
 *
 * One Launch is on screen at a time. The store remembers which workspace it
 * belongs to, so the Launch panel in a workspace view only shows the Launch
 * of that workspace (a Launch started from Home opens the workspace's view
 * and its panel picks the Launch up there).
 *
 * Order of events. The main process starts stepping as soon as
 * `launch:start` arrives, so the first `launch:progress` event can reach the
 * renderer BEFORE the reply with the launchId. Events that arrive while the
 * store does not know the launchId yet are kept in `pending` and replayed
 * the moment `launch:start` answers.
 */

import { defineStore } from 'pinia'
import type { PlanCandidate } from '@shared/plan'
import type { LaunchMode, LaunchProgressEvent, LaunchResult, Session } from '@shared/types'
import { api, describeError } from '../services/api'
import {
  applyProgress,
  applyResult,
  draftSteps,
  type LaunchStepView
} from '../services/launchView'

interface PendingLaunch {
  progress: LaunchProgressEvent[]
  result: LaunchResult | null
}

interface LaunchState {
  /** null while the launchId is still on its way back. */
  launchId: string | null
  /** The workspace this Launch belongs to, or null for a Session Restore. */
  workspaceId: string | null
  /** The session this Restore belongs to, or null for a Workspace Launch. */
  sessionId: string | null
  mode: LaunchMode
  steps: LaunchStepView[]
  running: boolean
  /** True once Cancel was asked for, until the result arrives. */
  cancelling: boolean
  startedAtMs: number
  result: LaunchResult | null
  error: string
  /** The pid whose Stop is in flight. */
  stopping: number | null
  /** Pids of still-running Commands the user stopped from the panel. */
  stoppedPids: number[]
  /** Events that arrived before `launch:start` answered, by launchId. */
  pending: Record<string, PendingLaunch>
}

function emptyPending(): PendingLaunch {
  return { progress: [], result: null }
}

export const useLaunchStore = defineStore('launch', {
  state: (): LaunchState => ({
    launchId: null,
    workspaceId: null,
    sessionId: null,
    mode: 'sequential',
    steps: [],
    running: false,
    cancelling: false,
    startedAtMs: 0,
    result: null,
    error: '',
    stopping: null,
    stoppedPids: [],
    pending: {}
  }),

  getters: {
    /** A Launch is on screen: one is running, or one has a result. */
    active(state): boolean {
      return state.running || state.result !== null
    }
  },

  actions: {
    /**
     * Listens for `launch:progress` and `launch:result`. Called once by the
     * app frame; the returned function stops listening.
     */
    attach(): () => void {
      const offProgress = api.events.onLaunchProgress((event) => this.handleProgress(event))
      const offResult = api.events.onLaunchResult((result) => this.handleResult(result))
      return () => {
        offProgress()
        offResult()
      }
    },

    /** Shared setup and early-event buffering for Workspace Launch and Session Restore. */
    async beginLaunch(
      config: {
        workspaceId: string | null
        sessionId: string | null
        mode: LaunchMode
        items: readonly (PlanCandidate & { name: string })[]
      },
      invoke: () => Promise<{ launchId: string }>
    ): Promise<void> {
      this.launchId = null
      this.workspaceId = config.workspaceId
      this.sessionId = config.sessionId
      this.mode = config.mode
      this.steps = draftSteps(config.items)
      this.result = null
      this.error = ''
      this.cancelling = false
      this.stopping = null
      this.stoppedPids = []
      this.pending = {}
      this.startedAtMs = Date.now()
      this.running = true

      try {
        const started = await invoke()
        this.claim(started.launchId)
      } catch (error) {
        this.running = false
        this.launchId = null
        this.pending = {}
        throw error
      }
    },

    /**
     * Starts a Launch of one workspace in the chosen mode. Throws when the
     * workspace cannot be read or `launch:start` fails (the caller shows the
     * message); a Launch that starts reports through the events instead.
     */
    async start(workspaceId: string, mode: LaunchMode): Promise<void> {
      if (this.running) return
      const detail = await api.workspaces.get(workspaceId)
      await this.beginLaunch(
        { workspaceId: detail.id, sessionId: null, mode, items: detail.items },
        () => api.launch.start({ workspaceId: detail.id, mode })
      )
    },

    /**
     * Restores one saved Session from its frozen snapshot. Throws if
     * `launch:restore` rejects; otherwise progress and result arrive through
     * the same events as a Workspace Launch.
     */
    async restore(session: Session, mode: LaunchMode = 'sequential'): Promise<void> {
      if (this.running) return
      await this.beginLaunch(
        { workspaceId: null, sessionId: session.id, mode, items: session.snapshot.items },
        () => api.launch.restore(session.id)
      )
    },

    /** Binds the launchId from `launch:start` and replays what arrived early. */
    claim(launchId: string): void {
      this.launchId = launchId
      const early = this.pending[launchId]
      if (early === undefined) return
      delete this.pending[launchId]
      for (const event of early.progress) {
        this.steps = applyProgress(this.steps, event)
      }
      if (early.result !== null) this.finish(early.result)
    },

    handleProgress(event: LaunchProgressEvent): void {
      if (this.launchId !== null && event.launchId === this.launchId) {
        this.steps = applyProgress(this.steps, event)
        return
      }
      // The launch we just asked for: its id is still on its way back.
      if (this.launchId === null && this.running) {
        const buffer = this.pending[event.launchId] ?? emptyPending()
        buffer.progress.push(event)
        this.pending[event.launchId] = buffer
      }
      // Any other launch is not the one this screen shows.
    },

    handleResult(result: LaunchResult): void {
      if (this.launchId !== null && result.launchId === this.launchId) {
        this.finish(result)
        return
      }
      if (this.launchId === null && this.running) {
        const buffer = this.pending[result.launchId] ?? emptyPending()
        buffer.result = result
        this.pending[result.launchId] = buffer
        return
      }
      // Adopt a Workspace Launch started outside the main window (Quick
      // Launcher or system tray) so the Launch panel displays its result.
      if (!this.running && result.workspaceId !== undefined) {
        this.launchId = result.launchId
        this.workspaceId = result.workspaceId
        this.sessionId = null
        this.mode = result.mode ?? 'sequential'
        this.steps = []
        this.error = ''
        this.stoppedPids = []
        this.finish(result)
      }
    },

    finish(result: LaunchResult): void {
      this.result = result
      this.steps = applyResult(this.steps, result)
      this.running = false
      this.cancelling = false
      this.stopping = null
    },

    /** Cancel: the steps that never started become cancelled; long Commands stay. */
    async cancel(): Promise<void> {
      const launchId = this.launchId
      if (launchId === null || !this.running || this.cancelling) return
      this.error = ''
      this.cancelling = true
      try {
        await api.launch.cancel(launchId)
      } catch (error) {
        this.cancelling = false
        this.error = describeError(error)
      }
    },

    /** Runs one failed step again. The result event reports how it went. */
    async retry(stepIndex: number): Promise<void> {
      const launchId = this.launchId
      if (launchId === null || this.running) return
      this.error = ''
      this.running = true
      this.cancelling = false
      try {
        await api.launch.retry(launchId, stepIndex)
      } catch (error) {
        this.running = false
        this.error = describeError(error)
      }
    },

    /** Leaves one failed step out of this Launch. */
    async skip(stepIndex: number): Promise<void> {
      const launchId = this.launchId
      if (launchId === null || this.running) return
      this.error = ''
      try {
        await api.launch.skip(launchId, stepIndex)
      } catch (error) {
        this.error = describeError(error)
      }
    },

    /** Stops one Command that is still running (only pids Aureon owns). */
    async stopStep(pid: number): Promise<void> {
      if (this.stopping !== null) return
      this.error = ''
      this.stopping = pid
      try {
        await api.commands.stop(pid)
        if (!this.stoppedPids.includes(pid)) this.stoppedPids = [...this.stoppedPids, pid]
      } catch (error) {
        this.error = describeError(error)
      } finally {
        this.stopping = null
      }
    }
  }
})
