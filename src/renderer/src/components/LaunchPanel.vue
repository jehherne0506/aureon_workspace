<script setup lang="ts">
/**
 * The Launch panel: every step of the current Launch with its state, the
 * message the engine sent, an expandable error for a failed step, Cancel
 * while it runs, Retry / Skip on a failed step, Stop on a Command that is
 * still running, and one summary line when it is over.
 *
 * The Launch itself lives in the launch store (stores/launch.ts), which is
 * fed by the main process's launch:progress and launch:result events. Give
 * the panel a workspaceId to show only that workspace's Launch; give it
 * nothing (a Session Restore in P11) to show whatever Launch is current.
 */
import { computed, ref, watch } from 'vue'
import type { StepState } from '@shared/types'
import {
  finishedStepCount,
  launchStatusLabel,
  stateIcon,
  stepStateLabel,
  summaryText,
  type LaunchStepView
} from '../services/launchView'
import { useLaunchStore } from '../stores/launch'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ workspaceId?: string; sessionId?: string; title?: string }>()

const launch = useLaunchStore()

/** Which failed steps have their error open, by step index. */
const openErrors = ref<Record<number, boolean>>({})

watch(
  () => launch.launchId,
  () => {
    openErrors.value = {}
  }
)

const visible = computed(() => {
  if (!launch.active) return false
  if (props.workspaceId !== undefined) return launch.workspaceId === props.workspaceId
  if (props.sessionId !== undefined) return launch.sessionId === props.sessionId
  return true
})

/** The status word, and a stable key for the chip's colour. */
const status = computed<{ word: string; key: string }>(() => {
  if (launch.running) {
    return launch.cancelling
      ? { word: 'Cancelling…', key: 'cancelling' }
      : { word: 'Launching…', key: 'running' }
  }
  const result = launch.result
  if (result === null) return { word: 'Ready', key: 'idle' }
  const word = launchStatusLabel(result)
  // A part-done Launch is never shown as completed, so its chip follows the word.
  const key = word === 'Completed' ? 'completed' : (result.status === 'completed' ? 'partially-completed' : result.status)
  return { word, key }
})

const statusClass = computed(() => {
  switch (status.value.key) {
    case 'completed':
      return 'bg-emerald-400/10 text-emerald-300'
    case 'partially-completed':
      return 'bg-amber-400/10 text-amber-300'
    case 'failed':
      return 'bg-red-400/10 text-red-300'
    case 'cancelled':
      return 'bg-slate-700 text-slate-300'
    case 'cancelling':
      return 'bg-amber-400/10 text-amber-300'
    default:
      return 'bg-sky-400/10 text-sky-300'
  }
})

const progressLine = computed(() => {
  const done = finishedStepCount(launch.steps)
  const total = launch.steps.length
  return `${done} of ${total} ${total === 1 ? 'step' : 'steps'} done`
})

/** The result's own status word, for the summary line. */
const resultWord = computed(() => (launch.result === null ? '' : launchStatusLabel(launch.result)))

function isSpinner(state: StepState): boolean {
  return state === 'running' || state === 'awaiting'
}

function iconClass(state: StepState): string {
  switch (state) {
    case 'pending':
      return 'text-slate-600'
    case 'running':
      return 'text-sky-400'
    case 'awaiting':
      return 'text-amber-400'
    case 'opened':
      return 'text-emerald-400'
    case 'failed':
      return 'text-red-400'
    case 'skipped':
      return 'text-slate-500'
    case 'cancelled':
      return 'text-slate-500'
    case 'stillRunning':
      return 'text-sky-300'
  }
}

function rowClass(state: StepState): string {
  return state === 'failed'
    ? 'border-red-500/40 bg-red-500/5'
    : 'border-slate-800 bg-slate-950/40'
}

function labelClass(state: StepState): string {
  if (state === 'failed') return 'text-red-300'
  if (state === 'pending' || state === 'cancelled' || state === 'skipped') return 'text-slate-400'
  return 'text-slate-200'
}

function stepText(step: LaunchStepView): string {
  if (step.state === 'awaiting' && step.approval !== null) {
    return `Waiting for your answer on “${step.approval.name}”.`
  }
  return step.message
}

function toggleError(index: number): void {
  openErrors.value = { ...openErrors.value, [index]: openErrors.value[index] !== true }
}

function errorOpen(index: number): boolean {
  return openErrors.value[index] === true
}

function isStopped(step: LaunchStepView): boolean {
  return step.pid !== null && launch.stoppedPids.includes(step.pid)
}
</script>

<template>
  <section
    v-if="visible"
    data-testid="launch-panel"
    class="space-y-3 rounded-xl border border-slate-800 bg-slate-900/40 p-4"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="text-xs font-medium uppercase tracking-wider text-slate-500">
          {{ props.title ?? 'Launch' }}
        </h3>
        <span
          data-testid="launch-status"
          :data-status="status.key"
          class="rounded px-1.5 py-0.5 text-[11px] font-medium"
          :class="statusClass"
        >
          {{ status.word }}
        </span>
        <span
          data-testid="launch-mode-label"
          class="text-[11px] text-slate-500"
        >
          {{ launch.mode === 'parallel' ? 'Parallel' : 'Sequential' }}
        </span>
      </div>

      <button
        v-if="launch.running"
        type="button"
        data-testid="launch-cancel"
        :disabled="launch.cancelling"
        class="rounded-md border border-slate-600 px-2.5 py-1 text-xs text-slate-200 hover:border-slate-500 hover:bg-slate-800 disabled:opacity-50"
        @click="launch.cancel()"
      >
        {{ launch.cancelling ? 'Cancelling…' : 'Cancel' }}
      </button>
    </div>

    <p v-if="launch.error" data-testid="launch-panel-error" class="text-sm text-red-400">
      {{ launch.error }}
    </p>

    <ol data-testid="launch-result" class="space-y-1.5">
      <li
        v-for="step in launch.steps"
        :key="step.index"
        data-testid="launch-step"
        :data-step-index="step.index"
        :data-step-state="step.state"
        :data-step-name="step.name"
        class="rounded-lg border px-3 py-2"
        :class="rowClass(step.state)"
      >
        <div class="flex items-start gap-2.5">
          <span
            class="mt-0.5 grid h-5 w-5 shrink-0 place-items-center"
            :class="iconClass(step.state)"
            aria-hidden="true"
          >
            <span
              v-if="isSpinner(step.state)"
              class="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
            ></span>
            <AppIcon v-else :name="stateIcon(step.state)" class="h-4 w-4" />
          </span>

          <div class="min-w-0 flex-1">
            <p class="text-sm" :class="labelClass(step.state)">
              <span data-testid="launch-step-label">{{ step.name }} — {{ stepStateLabel(step.state) }}</span>
            </p>

            <p
              v-if="stepText(step) !== ''"
              data-testid="launch-step-message"
              class="mt-0.5 break-words text-xs text-slate-400"
              :class="step.state === 'failed' ? 'text-red-300/90' : ''"
            >
              {{ stepText(step) }}
            </p>

            <template v-if="step.error !== null">
              <button
                type="button"
                data-testid="launch-step-error-toggle"
                :aria-expanded="errorOpen(step.index) ? 'true' : 'false'"
                class="mt-1 text-xs text-red-300 underline decoration-red-400/40 underline-offset-2 hover:text-red-200"
                @click="toggleError(step.index)"
              >
                {{ errorOpen(step.index) ? 'Hide error' : 'Show error' }}
              </button>
              <p
                v-if="errorOpen(step.index)"
                data-testid="launch-step-error"
                class="mt-1 whitespace-pre-wrap break-words rounded bg-slate-950/70 px-2 py-1.5 font-mono text-xs text-red-200"
              >
                [{{ step.error.code }}] {{ step.error.message }}
              </p>
            </template>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <template v-if="!launch.running && step.state === 'failed'">
              <button
                type="button"
                data-testid="launch-step-retry"
                :disabled="launch.running"
                class="rounded-md border border-slate-600 px-2 py-0.5 text-xs text-slate-200 hover:border-slate-500 hover:bg-slate-800 disabled:opacity-50"
                @click="launch.retry(step.index)"
              >
                Retry
              </button>
              <button
                type="button"
                data-testid="launch-step-skip"
                :disabled="launch.running"
                class="rounded-md border border-slate-700 px-2 py-0.5 text-xs text-slate-400 hover:border-slate-600 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-50"
                @click="launch.skip(step.index)"
              >
                Skip
              </button>
            </template>

            <template v-if="step.state === 'stillRunning' && step.pid !== null">
              <span
                v-if="isStopped(step)"
                data-testid="launch-step-stopped"
                class="rounded px-1.5 py-0.5 text-[11px] text-slate-400"
              >
                Stopped
              </span>
              <button
                v-else
                type="button"
                data-testid="launch-step-stop"
                :disabled="launch.stopping === step.pid"
                class="rounded-md border border-red-500/40 px-2 py-0.5 text-xs text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                @click="launch.stopStep(step.pid)"
              >
                {{ launch.stopping === step.pid ? 'Stopping…' : 'Stop' }}
              </button>
            </template>
          </div>
        </div>
      </li>
    </ol>

    <p
      v-if="launch.result !== null"
      data-testid="launch-summary"
      class="text-sm text-slate-200"
    >
      {{ summaryText(launch.result) }} — {{ resultWord }}
    </p>
    <p
      v-else-if="launch.running"
      data-testid="launch-progress"
      class="text-xs text-slate-500"
    >
      {{ progressLine }}
    </p>

    <p
      v-if="launch.result !== null && launch.running"
      data-testid="launch-retrying"
      class="text-xs text-sky-300"
    >
      Retrying a step…
    </p>
  </section>
</template>
