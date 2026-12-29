<script setup lang="ts">
/**
 * Quick Launcher: frameless, keyboard-first command palette opened with
 * Ctrl+Alt+K (or the tray menu). Filter workspaces by name, press Enter to
 * Launch, Shift+Enter to open in the main window, or pick one of the 3 most
 * recent Sessions to jump straight to its Restore preview. The footer shows
 * any running Owned processes with one-click Stop.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { OwnedProcess, SessionSummary, Workspace } from '@shared/types'
import logoUrl from '../assets/logo.webp'
import AppIcon from '../components/AppIcon.vue'
import { api, describeError } from '../services/api'
import { formatWhen, itemCountLabel, lastOpenedLabel } from '../services/format'
import {
  buildLauncherEntries,
  type LauncherEntry
} from '../services/launcherView'
import { usePreferencesStore } from '../stores/preferences'
import { chipStyle } from '../ui/workspaceStyle'

const RUNNING_POLL_MS = 2000

const prefs = usePreferencesStore()
const searchInput = ref<HTMLInputElement | null>(null)
const listContainer = ref<HTMLDivElement | null>(null)

const query = ref('')
const activeIndex = ref(0)
const workspaces = ref<Workspace[]>([])
const sessions = ref<SessionSummary[]>([])
const running = ref<OwnedProcess[]>([])
const busyId = ref<string | null>(null)
const stoppingPid = ref<number | null>(null)
const error = ref('')

let stopToggleListener: (() => void) | null = null
let pollTimer: ReturnType<typeof setInterval> | null = null

const workspaceNames = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {}
  for (const workspace of workspaces.value) {
    map[workspace.id] = workspace.name
  }
  return map
})

const entries = computed<LauncherEntry[]>(() =>
  buildLauncherEntries(workspaces.value, sessions.value, workspaceNames.value, query.value)
)

const workspaceEntries = computed(() =>
  entries.value
    .map((entry, index) => ({ entry, index }))
    .filter(
      (item): item is { entry: Extract<LauncherEntry, { kind: 'workspace' }>; index: number } =>
        item.entry.kind === 'workspace'
    )
)

const sessionEntries = computed(() =>
  entries.value
    .map((entry, index) => ({ entry, index }))
    .filter(
      (item): item is { entry: Extract<LauncherEntry, { kind: 'session' }>; index: number } =>
        item.entry.kind === 'session'
    )
)

watch(
  () => entries.value.length,
  (len) => {
    if (len === 0) activeIndex.value = 0
    else if (activeIndex.value >= len) activeIndex.value = 0
  }
)

watch(query, () => {
  activeIndex.value = 0
})

async function refreshData(): Promise<void> {
  try {
    const [wsList, sessionList, runningList] = await Promise.all([
      api.workspaces.list({ includeArchived: false }),
      api.sessions.list({}),
      api.commands.running()
    ])
    workspaces.value = wsList
    sessions.value = sessionList
    running.value = runningList
  } catch (loadError) {
    error.value = describeError(loadError)
  }
}

async function refreshRunning(): Promise<void> {
  try {
    running.value = await api.commands.running()
  } catch {
    // Ignore transient polling errors while hidden.
  }
}

function focusSearch(): void {
  void nextTick(() => {
    searchInput.value?.focus()
    searchInput.value?.select()
  })
}

function scrollActiveIntoView(): void {
  void nextTick(() => {
    const el = listContainer.value?.querySelector<HTMLElement>('[data-active="true"]')
    el?.scrollIntoView({ block: 'nearest' })
  })
}

function startPolling(): void {
  if (pollTimer !== null) return
  pollTimer = setInterval(() => void refreshRunning(), RUNNING_POLL_MS)
}

function stopPolling(): void {
  if (pollTimer === null) return
  clearInterval(pollTimer)
  pollTimer = null
}

function onVisibilityChange(): void {
  if (document.visibilityState === 'visible') {
    void refreshRunning()
    startPolling()
  } else {
    stopPolling()
  }
}

async function hideLauncher(): Promise<void> {
  stopPolling()
  try {
    await api.app.hideLauncher()
  } catch {
    // Ignore if already hidden.
  }
}

async function launchWorkspace(workspace: Workspace): Promise<void> {
  if (busyId.value !== null) return
  busyId.value = workspace.id
  error.value = ''
  try {
    await api.launch.start({ workspaceId: workspace.id })
    await hideLauncher()
  } catch (launchError) {
    error.value = describeError(launchError)
  } finally {
    busyId.value = null
  }
}

async function openWorkspaceInMain(workspace: Workspace): Promise<void> {
  error.value = ''
  try {
    await api.app.openMain(`/workspaces/${workspace.id}`)
  } catch (openError) {
    error.value = describeError(openError)
  }
}

async function restoreSession(session: SessionSummary): Promise<void> {
  error.value = ''
  try {
    await api.app.openMain(`/sessions/${session.id}?restore=1`)
  } catch (openError) {
    error.value = describeError(openError)
  }
}

async function openMainApp(): Promise<void> {
  try {
    await api.app.openMain()
  } catch (openError) {
    error.value = describeError(openError)
  }
}

async function stopProcess(pid: number): Promise<void> {
  if (stoppingPid.value !== null) return
  stoppingPid.value = pid
  error.value = ''
  try {
    await api.commands.stop(pid)
    await refreshRunning()
  } catch (stopError) {
    error.value = describeError(stopError)
  } finally {
    stoppingPid.value = null
  }
}

function activateEntry(entry: LauncherEntry, shiftKey: boolean): void {
  if (entry.kind === 'workspace') {
    if (shiftKey) {
      void openWorkspaceInMain(entry.workspace)
    } else {
      void launchWorkspace(entry.workspace)
    }
  } else {
    void restoreSession(entry.session)
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    void hideLauncher()
    return
  }

  const total = entries.value.length
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    if (total > 0) {
      activeIndex.value = (activeIndex.value + 1) % total
      scrollActiveIntoView()
    }
    return
  }

  if (event.key === 'ArrowUp') {
    event.preventDefault()
    if (total > 0) {
      activeIndex.value = (activeIndex.value - 1 + total) % total
      scrollActiveIntoView()
    }
    return
  }

  if (event.key === 'Enter') {
    const selected = entries.value[activeIndex.value]
    if (selected !== undefined) {
      event.preventDefault()
      activateEntry(selected, event.shiftKey)
    }
  }
}

onMounted(() => {
  void prefs.load()
  void refreshData()
  focusSearch()
  if (document.visibilityState === 'visible') startPolling()
  stopToggleListener = api.events.onLauncherToggle(() => {
    query.value = ''
    activeIndex.value = 0
    error.value = ''
    void prefs.refresh()
    void refreshData()
    startPolling()
    focusSearch()
  })
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('blur', stopPolling)
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  stopToggleListener?.()
  stopToggleListener = null
  stopPolling()
  document.removeEventListener('visibilitychange', onVisibilityChange)
  window.removeEventListener('blur', stopPolling)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div
    data-testid="launcher-view"
    class="relative flex h-full flex-col overflow-hidden rounded-xl border border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-1)] text-[var(--aureon-fg)] shadow-[var(--aureon-highlight)] select-none"
  >
    <span
      class="pointer-events-none absolute inset-x-0 top-0 z-10 h-[1px] bg-gradient-to-r from-transparent via-[var(--aureon-accent-light)]/60 to-transparent"
      aria-hidden="true"
    ></span>
    <!-- Search bar -->
    <div
      class="flex items-center gap-3 border-b border-[var(--aureon-border)] bg-[var(--aureon-surface-0)] px-4 py-3.5"
    >
      <AppIcon name="search" class="h-4.5 w-4.5 shrink-0 text-[var(--aureon-accent-ink)]" />
      <input
        ref="searchInput"
        v-model="query"
        data-testid="launcher-search"
        type="text"
        autocomplete="off"
        spellcheck="false"
        placeholder="Search workspaces and recent sessions…"
        class="min-w-0 flex-1 bg-transparent text-[15px] font-medium text-slate-100 placeholder-slate-500 outline-none"
      />
      <button
        v-if="query !== ''"
        type="button"
        data-testid="launcher-clear-search"
        title="Clear search"
        class="rounded-md p-1 text-slate-500 transition-colors hover:bg-[var(--aureon-surface-2)] hover:text-slate-100"
        @click="query = ''; focusSearch()"
      >
        <AppIcon name="x-mark" class="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        data-testid="launcher-open-app"
        title="Open Aureon"
        class="flex items-center gap-1.5 rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-2)] px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-[var(--aureon-border-strong)] hover:text-slate-100"
        @click="openMainApp"
      >
        <img :src="logoUrl" alt="" class="h-4 w-4 shrink-0 object-contain" />
        <span>Open</span>
      </button>
    </div>

    <!-- Inline error notice -->
    <div
      v-if="error"
      data-testid="launcher-error"
      class="flex items-center justify-between gap-2 border-b border-red-500/25 bg-red-500/10 px-4 py-2 text-xs text-red-300"
    >
      <span class="truncate">{{ error }}</span>
      <button
        type="button"
        class="shrink-0 font-medium text-red-300/80 hover:text-red-200"
        @click="error = ''"
      >
        Dismiss
      </button>
    </div>

    <!-- Scrollable results -->
    <div ref="listContainer" class="min-h-0 flex-1 overflow-y-auto px-2 py-2.5">
      <!-- Workspaces -->
      <section v-if="workspaceEntries.length > 0" data-testid="launcher-workspaces">
        <p class="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
          Workspaces
        </p>
        <ul class="space-y-0.5">
          <li
            v-for="{ entry, index } in workspaceEntries"
            :key="entry.id"
            data-testid="launcher-workspace-row"
            :data-workspace-id="entry.id"
            :data-workspace-name="entry.workspace.name"
            :data-active="activeIndex === index ? 'true' : 'false'"
            class="group relative flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors duration-100"
            :class="
              activeIndex === index
                ? 'bg-[var(--aureon-surface-2)] text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
                : 'text-slate-300 hover:bg-[var(--aureon-surface-2)]/60'
            "
            @mouseenter="activeIndex = index"
            @click="launchWorkspace(entry.workspace)"
          >
            <span
              v-if="activeIndex === index"
              class="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--aureon-accent)]"
              aria-hidden="true"
            ></span>

            <span
              class="grid h-7 w-7 shrink-0 place-items-center rounded-md"
              :style="chipStyle(entry.workspace.icon, entry.workspace.accent)"
            >
              <AppIcon :name="entry.workspace.icon" class="h-4 w-4" />
            </span>

            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <span class="truncate text-sm font-medium">{{ entry.workspace.name }}</span>
                <span
                  v-if="entry.workspace.favourite"
                  class="text-[10px] text-amber-400"
                  title="Favourite"
                >
                  ★
                </span>
              </div>
              <p class="truncate text-[11px] tabular-nums text-slate-500">
                {{ entry.workspace.description || lastOpenedLabel(entry.workspace.lastOpenedAt) }}
              </p>
            </div>

            <div class="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                data-testid="launcher-workspace-open"
                title="Open workspace in Aureon (Shift+Enter)"
                class="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-400 opacity-0 transition-opacity hover:bg-[var(--aureon-surface-3)] hover:text-slate-100 group-hover:opacity-100"
                :class="activeIndex === index ? 'opacity-100' : ''"
                @click.stop="openWorkspaceInMain(entry.workspace)"
              >
                Open
              </button>
              <span
                class="rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors"
                :class="
                  activeIndex === index
                    ? 'bg-[var(--aureon-accent)] text-[var(--aureon-accent-fg)]'
                    : 'bg-[var(--aureon-surface-2)] text-slate-400'
                "
              >
                {{ busyId === entry.id ? 'Launching…' : 'Launch' }}
              </span>
            </div>
          </li>
        </ul>
      </section>

      <!-- Divider between workspaces and recent sessions -->
      <div
        v-if="workspaceEntries.length > 0 && sessionEntries.length > 0"
        data-testid="launcher-divider"
        class="mx-2 my-2 border-t border-[var(--aureon-border)]"
      ></div>

      <!-- Recent sessions (up to 3) -->
      <section v-if="sessionEntries.length > 0" data-testid="launcher-sessions">
        <p class="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
          Recent sessions
        </p>
        <ul class="space-y-0.5">
          <li
            v-for="{ entry, index } in sessionEntries"
            :key="entry.id"
            data-testid="launcher-session-row"
            :data-session-id="entry.id"
            :data-session-name="entry.session.name"
            :data-active="activeIndex === index ? 'true' : 'false'"
            class="relative flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors duration-100"
            :class="
              activeIndex === index
                ? 'bg-[var(--aureon-surface-2)] text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]'
                : 'text-slate-300 hover:bg-[var(--aureon-surface-2)]/60'
            "
            @mouseenter="activeIndex = index"
            @click="restoreSession(entry.session)"
          >
            <span
              v-if="activeIndex === index"
              class="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--aureon-accent)]"
              aria-hidden="true"
            ></span>

            <span
              class="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-[var(--aureon-surface-3)] text-slate-400"
            >
              <AppIcon name="clock" class="h-4 w-4" />
            </span>

            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium">{{ entry.session.name }}</p>
              <p class="truncate text-[11px] tabular-nums text-slate-500">
                {{ entry.workspaceName }} · {{ formatWhen(entry.session.createdAt) }} ·
                {{ itemCountLabel(entry.session.itemCount) }}
              </p>
            </div>

            <button
              type="button"
              data-testid="launcher-session-restore"
              class="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors"
              :class="
                activeIndex === index
                  ? 'bg-[var(--aureon-accent)] text-[var(--aureon-accent-fg)]'
                  : 'border border-[var(--aureon-border-strong)] text-slate-300 hover:bg-[var(--aureon-surface-3)]'
              "
              @click.stop="restoreSession(entry.session)"
            >
              Restore
            </button>
          </li>
        </ul>
      </section>

      <!-- Empty state -->
      <div
        v-if="entries.length === 0"
        data-testid="launcher-empty"
        class="px-4 py-12 text-center"
      >
        <p class="text-sm text-slate-400">
          {{ query.trim() ? 'No matching workspaces or sessions.' : 'No workspaces yet.' }}
        </p>
        <button
          type="button"
          class="aureon-btn-secondary mt-3 px-3 py-1.5 text-xs"
          @click="query.trim() ? (query = '', focusSearch()) : openMainApp()"
        >
          {{ query.trim() ? 'Clear search' : 'Open Aureon' }}
        </button>
      </div>
    </div>

    <!-- Footer: Running processes + keyboard hints -->
    <footer
      data-testid="launcher-footer"
      class="border-t border-[var(--aureon-border)] bg-[var(--aureon-surface-0)] px-3.5 py-2.5"
    >
      <div v-if="running.length > 0" data-testid="launcher-running" class="mb-2.5 space-y-1.5">
        <div class="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
          <span class="flex items-center gap-1.5">
            <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400"></span>
            Running commands
          </span>
          <span data-testid="launcher-running-count" class="tabular-nums">{{ running.length }}</span>
        </div>
        <ul class="max-h-20 space-y-1 overflow-y-auto">
          <li
            v-for="proc in running"
            :key="proc.pid"
            data-testid="launcher-running-row"
            :data-pid="proc.pid"
            class="flex items-center justify-between gap-2 rounded-md border border-[var(--aureon-border)] bg-[var(--aureon-surface-1)] px-2.5 py-1 text-xs"
          >
            <span class="truncate font-medium text-slate-200">{{ proc.name }}</span>
            <button
              type="button"
              data-testid="launcher-running-stop"
              :disabled="stoppingPid === proc.pid"
              class="shrink-0 rounded border border-red-500/40 px-2 py-0.5 text-[10px] font-medium text-red-300 transition-colors hover:bg-red-500/12 disabled:opacity-50"
              @click="stopProcess(proc.pid)"
            >
              {{ stoppingPid === proc.pid ? 'Stopping…' : 'Stop' }}
            </button>
          </li>
        </ul>
      </div>

      <div class="flex items-center justify-between text-[11px] text-slate-500">
        <div class="flex items-center gap-3">
          <span class="inline-flex items-center gap-1.5"><kbd class="aureon-kbd font-mono">↑↓</kbd> Move</span>
          <span class="inline-flex items-center gap-1.5"><kbd class="aureon-kbd font-mono">↵</kbd> Launch / Restore</span>
          <span class="inline-flex items-center gap-1.5"><kbd class="aureon-kbd font-mono">Esc</kbd> Close</span>
        </div>
        <span v-if="running.length === 0" data-testid="launcher-running-empty" class="text-[10px] tabular-nums text-slate-500">
          0 running
        </span>
      </div>
    </footer>
  </div>
</template>
