<script setup lang="ts">
/**
 * The Launch panel: every step of the current Launch with its state, the
 * message the engine sent, an expandable error for a failed step, Cancel
 * while it runs, Retry / Skip on a failed step, Stop on a Command that is
 * still running, and one summary line when it is over.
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

const status = computed<{ word: string; key: string }>(() => {
  if (launch.running) {
    return launch.cancelling
      ? { word: 'Cancelling…', key: 'cancelling' }
      : { word: 'Launching…', key: 'running' }
  }
  const result = launch.result
  if (result === null) return { word: 'Ready', key: 'idle' }
  const word = launchStatusLabel(result)
  const key =
    word === 'Completed'
      ? 'completed'
      : result.status === 'completed'
        ? 'partially-completed'
        : result.status
  return { word, key }
})

const statusClass = computed(() => {
  switch (status.value.key) {
    case 'completed':
      return 'bg-emerald-500/12 text-emerald-300 ring-1 ring-inset ring-emerald-500/25'
    case 'partially-completed':
      return 'bg-amber-400/12 text-amber-300 ring-1 ring-inset ring-amber-400/25'
    case 'failed':
      return 'bg-red-500/12 text-red-300 ring-1 ring-inset ring-red-500/25'
    case 'cancelled':
      return 'bg-[var(--aureon-surface-3)] text-slate-300 ring-1 ring-inset ring-[var(--aureon-border)]'
    case 'cancelling':
      return 'bg-amber-400/12 text-amber-300 ring-1 ring-inset ring-amber-400/25'
    default:
      return 'bg-[var(--aureon-accent-soft)] text-[var(--aureon-accent-ink)]'
  }
})

const progressLine = computed(() => {
  const done = finishedStepCount(launch.steps)
  const total = launch.steps.length
  return `${done} of ${total} ${total === 1 ? 'step' : 'steps'} done`
})

const resultWord = computed(() => (launch.result === null ? '' : launchStatusLabel(launch.result)))

function isSpinner(state: StepState): boolean {
  return state === 'running' || state === 'awaiting'
}

function iconClass(state: StepState): string {
  switch (state) {
    case 'pending':
      return 'text-slate-600'
    case 'running':
      return 'text-[var(--aureon-accent-ink)]'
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
      return 'text-[var(--aureon-accent-ink)]'
  }
}

function rowClass(state: StepState): string {
  return state === 'failed'
    ? 'border-red-500/35 bg-red-500/[0.05]'
    : 'border-[var(--aureon-border)] bg-[var(--aureon-surface-well)]'
}

function labelClass(state: StepState): string {
  if (state === 'failed') return 'text-red-300'
  if (state === 'pending' || state === 'cancelled' || state === 'skipped') return 'text-slate-400'
  return 'text-slate-100'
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
    class="aureon-card space-y-3 p-4"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
          {{ props.title ?? 'Launch' }}
        </h3>
        <span
          data-testid="launch-status"
          :data-status="status.key"
          class="rounded-full px-2 py-0.5 text-[11px] font-medium"
          :class="statusClass"
        >
          {{ status.word }}
        </span>
        <span data-testid="launch-mode-label" class="text-[11px] text-slate-500">
          {{ launch.mode === 'parallel' ? 'Parallel' : 'Sequential' }}
        </span>
      </div>

      <button
        v-if="launch.running"
        type="button"
        data-testid="launch-cancel"
        :disabled="launch.cancelling"
        class="aureon-btn-secondary px-2.5 py-1 text-xs"
        @click="launch.cancel()"
      >
        {{ launch.cancelling ? 'Cancelling…' : 'Cancel' }}
      </button>
    </div>

    <!-- Slim animated progress bar while running -->
    <div v-if="launch.running" class="aureon-progress-bar" aria-hidden="true"></div>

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
        class="rounded-lg border px-3 py-2 transition-colors"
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
            <p class="text-sm font-medium" :class="labelClass(step.state)">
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
                class="mt-1 text-xs font-medium text-red-300 underline decoration-red-400/40 underline-offset-2 hover:text-red-200"
                @click="toggleError(step.index)"
              >
                {{ errorOpen(step.index) ? 'Hide error' : 'Show error' }}
              </button>
              <p
                v-if="errorOpen(step.index)"
                data-testid="launch-step-error"
                class="mt-1.5 whitespace-pre-wrap break-words rounded-md border border-red-500/20 bg-[var(--aureon-bg)] px-2.5 py-2 font-mono text-xs text-red-200"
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
                class="aureon-btn-secondary px-2.5 py-1 text-xs"
                @click="launch.retry(step.index)"
              >
                Retry
              </button>
              <button
                type="button"
                data-testid="launch-step-skip"
                :disabled="launch.running"
                class="rounded-md px-2 py-1 text-xs font-medium text-slate-400 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-slate-100 disabled:opacity-50"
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
                class="rounded-md border border-red-500/40 px-2.5 py-1 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/12 disabled:opacity-50"
                @click="launch.stopStep(step.pid)"
              >
                {{ launch.stopping === step.pid ? 'Stopping…' : 'Stop' }}
              </button>
            </template>
          </div>
        </div>
      </li>
    </ol>

    <div
      v-if="launch.result !== null"
      class="border-t border-[var(--aureon-border)] pt-2.5"
    >
      <p data-testid="launch-summary" class="text-sm font-medium text-slate-200">
        {{ summaryText(launch.result) }} — {{ resultWord }}
      </p>
    </div>
    <p
      v-else-if="launch.running"
      data-testid="launch-progress"
      class="text-xs tabular-nums text-slate-500"
    >
      {{ progressLine }}
    </p>

    <p
      v-if="launch.result !== null && launch.running"
      data-testid="launch-retrying"
      class="text-xs font-medium text-[var(--aureon-accent-ink)]"
    >
      Retrying a step…
    </p>
  </section>
</template>
