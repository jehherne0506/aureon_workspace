<script setup lang="ts">
/**
 * The Running panel: every process Aureon started itself (an Owned process)
 * with the folder it runs in and a Stop button.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { OwnedProcess } from '@shared/types'
import { api, describeError } from '../services/api'
import { formatWhen } from '../services/format'
import AppIcon from './AppIcon.vue'

const POLL_MS = 1500

const props = withDefaults(defineProps<{ title?: string }>(), { title: 'Running' })

const processes = ref<OwnedProcess[]>([])
const error = ref('')
const stopping = ref<number | null>(null)
let timer: ReturnType<typeof setInterval> | null = null

async function refresh(): Promise<void> {
  try {
    processes.value = await api.commands.running()
    error.value = ''
  } catch (refreshError) {
    error.value = describeError(refreshError)
  }
}

async function stop(pid: number): Promise<void> {
  if (stopping.value !== null) return
  stopping.value = pid
  try {
    await api.commands.stop(pid)
    error.value = ''
  } catch (stopError) {
    error.value = describeError(stopError)
  } finally {
    stopping.value = null
  }
  await refresh()
}

onMounted(() => {
  void refresh()
  timer = setInterval(() => void refresh(), POLL_MS)
})

onBeforeUnmount(() => {
  if (timer !== null) clearInterval(timer)
  timer = null
})
</script>

<template>
  <section data-testid="running-panel" class="aureon-card p-4">
    <div class="flex items-center justify-between gap-3">
      <h3 class="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
        <span
          v-if="processes.length > 0"
          class="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400"
          aria-hidden="true"
        ></span>
        {{ props.title }}
      </h3>
      <span
        data-testid="running-count"
        class="rounded-full bg-[var(--aureon-surface-2)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-400 ring-1 ring-inset ring-[var(--aureon-border)]"
      >
        {{ processes.length }}
      </span>
    </div>

    <p v-if="error" data-testid="running-error" class="mt-2 text-xs text-red-400">{{ error }}</p>

    <p v-if="processes.length === 0" data-testid="running-empty" class="mt-2.5 text-sm text-slate-500">
      No commands are running.
    </p>

    <ul v-else data-testid="running-list" class="mt-3 space-y-2">
      <li
        v-for="process in processes"
        :key="process.pid"
        data-testid="running-row"
        :data-pid="process.pid"
        :data-item-name="process.name"
        class="flex items-start gap-3 rounded-xl border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] px-3 py-2.5"
      >
        <span class="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-[var(--aureon-surface-2)] text-slate-300 ring-1 ring-inset ring-[var(--aureon-border)]">
          <AppIcon name="terminal" class="h-4 w-4" />
        </span>
        <div class="min-w-0 flex-1">
          <p class="flex flex-wrap items-center gap-2">
            <span data-testid="running-name" class="truncate text-sm font-medium text-slate-100">
              {{ process.name }}
            </span>
            <span
              data-testid="running-enabled-badge"
              class="rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide"
              :class="
                process.keepRunning
                  ? 'bg-emerald-500/12 text-emerald-300'
                  : 'bg-[var(--aureon-surface-3)] text-slate-400'
              "
            >
              {{ process.keepRunning ? 'Stays after exit' : 'Ends with Aureon' }}
            </span>
          </p>
          <p data-testid="running-meta" class="mt-0.5 truncate font-mono text-xs tabular-nums text-slate-400">
            pid {{ process.pid }} · started {{ formatWhen(process.startedAt) }}
            <template v-if="process.cwd !== ''"> · {{ process.cwd }}</template>
          </p>
        </div>
        <button
          type="button"
          data-testid="running-stop"
          :disabled="stopping === process.pid"
          class="shrink-0 rounded-md border border-red-500/40 px-2.5 py-1 text-xs font-medium text-red-300 transition-colors hover:bg-red-500/12 disabled:opacity-50"
          @click="stop(process.pid)"
        >
          {{ stopping === process.pid ? 'Stopping…' : 'Stop' }}
        </button>
      </li>
    </ul>
  </section>
</template>
