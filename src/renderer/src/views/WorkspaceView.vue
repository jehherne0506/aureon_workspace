<script setup lang="ts">
/**
 * Workspace detail: one header and five tabs.
 *
 *   Overview      Launch control, Launch panel, Notes panel, Running panel,
 *                 About, item counts and the last three Sessions
 *   Applications  Application items with their editor
 *   Resources     Folder and Website items with their editors
 *   Commands      Command items with their editor
 *   Sessions      this Workspace's saved Sessions
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type {
  LaunchMode,
  Note,
  Session,
  SessionSummary,
  WorkspaceDetail,
  WorkspaceItem
} from '@shared/types'
import AppIcon from '../components/AppIcon.vue'
import ApplicationEditor from '../components/ApplicationEditor.vue'
import CommandEditor from '../components/CommandEditor.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import FolderEditor from '../components/FolderEditor.vue'
import ItemRow from '../components/ItemRow.vue'
import LaunchPanel from '../components/LaunchPanel.vue'
import NotesPanel from '../components/NotesPanel.vue'
import RestoreDialog from '../components/RestoreDialog.vue'
import RunningPanel from '../components/RunningPanel.vue'
import SessionCard from '../components/SessionCard.vue'
import SessionRenameDialog from '../components/SessionRenameDialog.vue'
import SessionSaveDialog from '../components/SessionSaveDialog.vue'
import WebsiteEditor from '../components/WebsiteEditor.vue'
import WorkspaceBadge from '../components/WorkspaceBadge.vue'
import { api, describeError } from '../services/api'
import { formatWhen, itemCountLabel, lastOpenedLabel } from '../services/format'
import { sessionDeleteMessage } from '../services/sessionView'
import { preferredLaunchMode } from '../services/launchView'
import { useLaunchStore } from '../stores/launch'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspacesStore } from '../stores/workspaces'

type TabKey = 'overview' | 'applications' | 'resources' | 'commands' | 'notes' | 'sessions'
type EditorKind = 'application' | 'folder' | 'website' | 'command'

const props = defineProps<{ id: string }>()

const workspace = ref<WorkspaceDetail | null>(null)
const loadError = ref('')
const activeTab = ref<TabKey>('overview')

const warnings = ref<Record<string, string>>({})

const editor = ref<{ kind: EditorKind; item: WorkspaceItem | null } | null>(null)
const removeTarget = ref<WorkspaceItem | null>(null)

const workspaceSessions = ref<SessionSummary[]>([])
const recentWorkspaceSessions = computed(() =>
  [...workspaceSessions.value]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 3)
)
const savingSession = ref(false)
const sessionMenuFor = ref<string | null>(null)
const restoreSessionId = ref<string | null>(null)
const renameSessionTarget = ref<SessionSummary | null>(null)
const deleteSessionTarget = ref<SessionSummary | null>(null)
const notesPanelRef = ref<{ commitAndFlush: () => Promise<void> } | null>(null)

const toast = ref<{ kind: 'success' | 'error'; text: string; sessionId?: string } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | null = null

function notify(kind: 'success' | 'error', text: string, sessionId?: string): void {
  toast.value = { kind, text, sessionId }
  if (toastTimer !== null) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = null
    toastTimer = null
  }, 4500)
}

const items = computed<WorkspaceItem[]>(() => workspace.value?.items ?? [])
const enabledItemCount = computed(() => items.value.filter((item) => item.enabled).length)
const canLaunch = computed(() => enabledItemCount.value > 0)
const launchDisabledReason = computed(() => {
  if (items.value.length === 0) return 'Add an item to launch this workspace.'
  if (enabledItemCount.value === 0) return 'Enable at least one item to launch this workspace.'
  return ''
})
const applications = computed(() => items.value.filter((item) => item.itemType === 'application'))
const folders = computed(() => items.value.filter((item) => item.itemType === 'folder'))
const websites = computed(() => items.value.filter((item) => item.itemType === 'website'))
const commands = computed(() => items.value.filter((item) => item.itemType === 'command'))

const tabs = computed<Array<{ key: TabKey; label: string; count: number | null }>>(() => [
  { key: 'overview', label: 'Overview', count: null },
  { key: 'applications', label: 'Applications', count: applications.value.length },
  { key: 'resources', label: 'Resources', count: folders.value.length + websites.value.length },
  { key: 'commands', label: 'Commands', count: commands.value.length },
  { key: 'notes', label: 'Notes', count: null },
  { key: 'sessions', label: 'Sessions', count: workspaceSessions.value.length }
])

const hasObjective = computed(
  () => (workspace.value?.note?.currentObjective ?? '').trim() !== ''
)

const typeCounts = computed(() => [
  { tab: 'applications' as TabKey, label: 'Applications', icon: 'app-window', count: applications.value.length },
  { tab: 'resources' as TabKey, label: 'Folders', icon: 'folder', count: folders.value.length },
  { tab: 'resources' as TabKey, label: 'Websites', icon: 'globe', count: websites.value.length },
  { tab: 'commands' as TabKey, label: 'Commands', icon: 'terminal', count: commands.value.length }
])

async function loadWarnings(): Promise<void> {
  const next: Record<string, string> = {}
  const list = workspace.value?.items ?? []
  await Promise.all(
    list.map(async (item) => {
      try {
        const configuration: unknown = JSON.parse(JSON.stringify(item.configuration))
        const result = await api.items.validate(item.itemType, configuration)
        const warning = result.problems.find((problem) => problem.severity === 'warning')
        if (warning !== undefined) next[item.id] = warning.message
      } catch {
        // A failed check leaves the row without a badge.
      }
    })
  )
  warnings.value = next
}

async function loadSessions(): Promise<void> {
  try {
    workspaceSessions.value = await api.sessions.list({ workspaceId: props.id })
  } catch {
    workspaceSessions.value = []
  }
}

async function load(): Promise<void> {
  loadError.value = ''
  try {
    const [detail] = await Promise.all([api.workspaces.get(props.id), loadSessions()])
    workspace.value = detail
    await loadWarnings()
  } catch (error) {
    loadError.value = describeError(error)
  }
}

function openEditor(kind: EditorKind, item: WorkspaceItem | null = null): void {
  editor.value = { kind, item }
}

function closeEditor(): void {
  editor.value = null
}

async function onSaved(): Promise<void> {
  editor.value = null
  await load()
}

function onFix(item: WorkspaceItem): void {
  if (item.itemType === 'command') {
    openEditor('command', item)
    return
  }
  openEditor(item.itemType, item)
}

async function toggleItem(item: WorkspaceItem, enabled: boolean): Promise<void> {
  try {
    await api.items.update(item.id, { enabled })
    await load()
  } catch (error) {
    notify('error', describeError(error))
  }
}

async function moveItem(item: WorkspaceItem, direction: -1 | 1): Promise<void> {
  if (workspace.value === null) return
  const siblings = items.value.filter((entry) => entry.itemType === item.itemType)
  const index = siblings.findIndex((entry) => entry.id === item.id)
  const neighbour = siblings[index + direction]
  if (index === -1 || neighbour === undefined) return

  const order = items.value.map((entry) => entry.id)
  const from = order.indexOf(item.id)
  const to = order.indexOf(neighbour.id)
  if (from === -1 || to === -1) return
  const moving = order[from]
  const swapped = order[to]
  if (moving === undefined || swapped === undefined) return
  order[from] = swapped
  order[to] = moving

  try {
    await api.items.reorder(workspace.value.id, order)
    await load()
  } catch (error) {
    notify('error', describeError(error))
  }
}

function askRemove(item: WorkspaceItem): void {
  removeTarget.value = item
}

async function confirmRemove(): Promise<void> {
  const target = removeTarget.value
  removeTarget.value = null
  if (target === null) return
  try {
    await api.items.delete(target.id)
    await load()
    notify('success', `${target.name} removed.`)
  } catch (error) {
    notify('error', describeError(error))
  }
}

const launchStore = useLaunchStore()
const prefs = usePreferencesStore()
const workspaces = useWorkspacesStore()

const launchMode = ref<LaunchMode>(preferredLaunchMode(prefs.values.defaultLaunchMode))
const modeChosen = ref(false)
const launchError = ref('')

watch(
  () => prefs.loaded,
  (loaded) => {
    if (loaded && !modeChosen.value) {
      launchMode.value = preferredLaunchMode(prefs.values.defaultLaunchMode)
    }
  },
  { immediate: true }
)

function setMode(mode: LaunchMode): void {
  launchMode.value = mode
  modeChosen.value = true
}

async function startLaunch(): Promise<void> {
  if (workspace.value === null || launchStore.running || !canLaunch.value) return
  launchError.value = ''
  try {
    await launchStore.start(workspace.value.id, launchMode.value)
    void load()
    void workspaces.reload()
  } catch (error) {
    launchError.value = describeError(error)
  }
}

function onNoteSaved(note: Note): void {
  if (workspace.value !== null) {
    workspace.value.note = note
  }
}

async function openSaveSession(): Promise<void> {
  if (workspace.value === null) return
  sessionMenuFor.value = null
  await notesPanelRef.value?.commitAndFlush()
  savingSession.value = true
}

async function onSessionSaved(created: Session): Promise<void> {
  savingSession.value = false
  await loadSessions()
  notify('success', `Saved session “${created.name}”.`, created.id)
}

function toggleSessionMenu(id: string): void {
  sessionMenuFor.value = sessionMenuFor.value === id ? null : id
}

function closeSessionMenu(): void {
  sessionMenuFor.value = null
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') sessionMenuFor.value = null
}

async function toggleSessionPin(session: SessionSummary): Promise<void> {
  sessionMenuFor.value = null
  try {
    await api.sessions.pin(session.id, !session.pinned)
    await loadSessions()
  } catch (error) {
    notify('error', describeError(error))
  }
}

function openSessionRestore(session: SessionSummary): void {
  sessionMenuFor.value = null
  restoreSessionId.value = session.id
}

function openSessionRename(session: SessionSummary): void {
  sessionMenuFor.value = null
  renameSessionTarget.value = session
}

async function onSessionRenamed(): Promise<void> {
  renameSessionTarget.value = null
  await loadSessions()
}

function askSessionDelete(session: SessionSummary): void {
  sessionMenuFor.value = null
  deleteSessionTarget.value = session
}

async function confirmSessionDelete(): Promise<void> {
  const target = deleteSessionTarget.value
  deleteSessionTarget.value = null
  if (target === null) return
  try {
    await api.sessions.delete(target.id)
    await loadSessions()
    notify('success', `Session “${target.name}” deleted.`)
  } catch (error) {
    notify('error', describeError(error))
  }
}

onMounted(() => {
  window.addEventListener('click', closeSessionMenu)
  window.addEventListener('keydown', onWindowKeydown)
  void load()
})

onBeforeUnmount(() => {
  window.removeEventListener('click', closeSessionMenu)
  window.removeEventListener('keydown', onWindowKeydown)
  if (toastTimer !== null) clearTimeout(toastTimer)
})

watch(
  () => props.id,
  () => {
    activeTab.value = 'overview'
    launchError.value = ''
    savingSession.value = false
    sessionMenuFor.value = null
    void load()
  }
)
</script>

<template>
  <div class="space-y-6">
    <router-link
      :to="{ name: 'workspaces' }"
      class="inline-flex items-center gap-1 text-xs font-medium text-slate-400 transition-colors hover:text-slate-100"
    >
      ← Workspaces
    </router-link>

    <p
      v-if="loadError"
      data-testid="workspace-error"
      class="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
    >
      {{ loadError }}
    </p>

    <template v-if="workspace !== null">
      <!-- Header -->
      <header class="border-b border-[var(--aureon-border)] pb-6">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div class="flex min-w-0 items-center gap-4">
            <WorkspaceBadge :icon="workspace.icon" :accent="workspace.accent" size="lg" />
            <div class="min-w-0">
              <h2
                data-testid="workspace-title"
                class="font-display truncate text-[32px] font-medium leading-[1.12] tracking-[-0.025em] text-slate-100"
              >
                {{ workspace.name }}
              </h2>
              <p
                data-testid="workspace-meta"
                class="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] tabular-nums text-slate-400"
              >
                <span>{{ itemCountLabel(workspace.items.length) }}</span>
                <span class="text-slate-600">·</span>
                <span>{{ lastOpenedLabel(workspace.lastOpenedAt) }}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="save-session-button"
            class="aureon-btn-secondary px-4 py-2 text-sm"
            @click="openSaveSession"
          >
            <AppIcon name="bookmark" class="h-4 w-4 text-[var(--aureon-accent-ink)]" />
            Save session
          </button>
        </div>
      </header>

      <!-- Tabs -->
      <nav
        data-testid="workspace-tabs"
        role="tablist"
        aria-label="Workspace sections"
        class="flex flex-wrap gap-1 border-b border-[var(--aureon-border)]"
      >
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          role="tab"
          :data-testid="`workspace-tab-${tab.key}`"
          :aria-selected="activeTab === tab.key ? 'true' : 'false'"
          class="-mb-px flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors"
          :class="
            activeTab === tab.key
              ? 'border-[var(--aureon-accent)] text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-100'
          "
          @click="activeTab = tab.key"
        >
          {{ tab.label }}
          <span
            v-if="tab.count !== null"
            class="rounded-full px-1.5 text-[11px] font-medium tabular-nums leading-5"
            :class="
              activeTab === tab.key
                ? 'bg-[var(--aureon-accent-soft)] text-[var(--aureon-accent-ink)]'
                : 'bg-[var(--aureon-surface-2)] text-slate-400'
            "
          >
            {{ tab.count }}
          </span>
        </button>
      </nav>

      <!-- Overview -->
      <section
        v-if="activeTab === 'overview'"
        data-testid="tab-overview"
        class="grid gap-6 lg:grid-cols-3"
      >
        <div class="space-y-5 lg:col-span-2">
          <!-- Launch control deck -->
          <section class="aureon-card space-y-4 p-5">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h3 class="text-xs font-medium uppercase tracking-[0.09em] text-slate-500">
                Launch
              </h3>
              <div class="flex flex-wrap items-center gap-2.5">
                <div
                  data-testid="launch-mode"
                  role="group"
                  aria-label="Launch mode"
                  class="inline-flex rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] p-0.5"
                >
                  <button
                    type="button"
                    data-testid="launch-mode-sequential"
                    :aria-pressed="launchMode === 'sequential' ? 'true' : 'false'"
                    class="rounded-md px-3 py-1 text-xs font-medium transition-colors"
                    :class="
                      launchMode === 'sequential'
                        ? 'bg-[var(--aureon-surface-2)] text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    "
                    @click="setMode('sequential')"
                  >
                    Sequential
                  </button>
                  <button
                    type="button"
                    data-testid="launch-mode-parallel"
                    :aria-pressed="launchMode === 'parallel' ? 'true' : 'false'"
                    class="rounded-md px-3 py-1 text-xs font-medium transition-colors"
                    :class="
                      launchMode === 'parallel'
                        ? 'bg-[var(--aureon-surface-2)] text-slate-100'
                        : 'text-slate-400 hover:text-slate-200'
                    "
                    @click="setMode('parallel')"
                  >
                    Parallel
                  </button>
                </div>
                <button
                  type="button"
                  data-testid="launch-button"
                  :disabled="launchStore.running || !canLaunch"
                  :title="launchDisabledReason || undefined"
                  class="aureon-btn-primary px-4 py-1.5 text-sm"
                  @click="startLaunch"
                >
                  <AppIcon name="play" class="h-4 w-4" />
                  {{ launchStore.running ? 'Launching…' : 'Launch' }}
                </button>
              </div>
            </div>
            <p class="text-[13px] leading-relaxed text-slate-400">
              Sequential opens the enabled items one after another; Parallel starts the
              applications, folders and websites together and runs the commands last. A command
              that has not been approved yet asks first.
            </p>
            <p v-if="!canLaunch" data-testid="launch-empty-hint" class="text-xs text-slate-400">
              {{ launchDisabledReason }}
            </p>
            <p v-if="launchError" data-testid="launch-error" class="text-sm text-red-400">
              {{ launchError }}
            </p>
          </section>

          <!-- Compact focus strip if a Note objective is set -->
          <div
            v-if="hasObjective"
            class="aureon-card flex flex-wrap items-center justify-between gap-3 border-l-[3px] border-l-[var(--aureon-accent)] px-5 py-3.5"
          >
            <div class="min-w-0 flex-1">
              <p class="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                Current focus
              </p>
              <p class="mt-0.5 truncate text-sm font-medium text-slate-100">
                {{ workspace.note?.currentObjective }}
              </p>
            </div>
            <button
              type="button"
              class="shrink-0 text-xs font-medium text-[var(--aureon-accent-ink)] hover:underline"
              @click="activeTab = 'notes'"
            >
              Open notes →
            </button>
          </div>

          <LaunchPanel :workspace-id="workspace.id" title="Launch result" />

          <RunningPanel title="Running" />
        </div>

        <div class="space-y-4">
          <section class="aureon-card p-5">
            <h3 class="text-xs font-medium uppercase tracking-[0.09em] text-slate-500">
              About
            </h3>
            <p
              v-if="workspace.description"
              data-testid="overview-description"
              class="mt-3 text-sm leading-relaxed text-slate-300"
            >
              {{ workspace.description }}
            </p>
            <p v-else class="mt-3 text-sm text-slate-500">
              No description yet. Edit the workspace from the Workspaces screen to add one.
            </p>
          </section>

          <section class="aureon-card p-5">
            <h3 class="text-xs font-medium uppercase tracking-[0.09em] text-slate-500">
              Items
            </h3>
            <ul class="mt-3 divide-y divide-[var(--aureon-border)]">
              <li v-for="row in typeCounts" :key="row.label">
                <button
                  type="button"
                  class="group flex w-full items-center justify-between py-2.5 text-left text-sm text-slate-300 transition-colors hover:text-slate-100"
                  @click="activeTab = row.tab"
                >
                  <span class="flex items-center gap-2.5">
                    <AppIcon :name="row.icon" class="h-4 w-4 text-slate-500 transition-colors group-hover:text-[var(--aureon-accent-ink)]" />
                    {{ row.label }}
                  </span>
                  <span class="flex items-center gap-2">
                    <span class="tabular-nums text-xs font-medium text-slate-400">{{ row.count }}</span>
                    <span class="text-xs text-slate-500 opacity-0 transition-opacity group-hover:opacity-100">→</span>
                  </span>
                </button>
              </li>
            </ul>
          </section>

          <section data-testid="overview-sessions" class="aureon-card p-5">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-xs font-medium uppercase tracking-[0.09em] text-slate-500">
                Last sessions
              </h3>
              <button
                v-if="workspaceSessions.length > 0"
                type="button"
                data-testid="overview-sessions-view-all"
                class="text-xs font-medium text-slate-400 transition-colors hover:text-slate-100"
                @click="activeTab = 'sessions'"
              >
                View all →
              </button>
            </div>

            <div v-if="workspaceSessions.length === 0" class="mt-3 space-y-3">
              <p class="text-xs leading-relaxed text-slate-500">
                No sessions saved for this workspace yet. Save a session to keep the current
                items and note.
              </p>
              <button
                type="button"
                data-testid="overview-save-session"
                class="aureon-btn-secondary px-3 py-1.5 text-xs"
                @click="openSaveSession"
              >
                Save session
              </button>
            </div>

            <ul v-else data-testid="overview-sessions-list" class="mt-3 space-y-2">
              <li v-for="session in recentWorkspaceSessions" :key="session.id">
                <router-link
                  :to="{ name: 'session', params: { id: session.id } }"
                  data-testid="overview-session-link"
                  class="block rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] px-3.5 py-2.5 transition-colors hover:border-[var(--aureon-border-strong)] hover:bg-[var(--aureon-surface-2)]"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="truncate text-sm font-medium text-slate-200">
                      {{ session.name }}
                    </span>
                    <span v-if="session.pinned" class="shrink-0 text-xs text-[var(--aureon-gold)]">★</span>
                  </div>
                  <p class="mt-1 text-xs tabular-nums text-slate-500">
                    {{ formatWhen(session.createdAt) }} · {{ itemCountLabel(session.itemCount) }}
                  </p>
                </router-link>
              </li>
            </ul>
          </section>
        </div>
      </section>

      <!-- Applications -->
      <section v-else-if="activeTab === 'applications'" data-testid="tab-applications" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="text-sm font-semibold text-slate-100">Applications</h3>
            <p class="mt-0.5 text-xs text-slate-500">Programs Aureon starts when the workspace launches.</p>
          </div>
          <button
            type="button"
            data-testid="add-application-button"
            class="aureon-btn-primary px-3.5 py-1.5 text-sm"
            @click="openEditor('application')"
          >
            <AppIcon name="plus" class="h-4 w-4" />
            Add application
          </button>
        </div>

        <p
          v-if="applications.length === 0"
          data-testid="applications-empty"
          class="rounded-xl border border-dashed border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-1)]/40 px-4 py-10 text-center text-sm text-slate-500"
        >
          No applications yet. Add one to open it with the workspace.
        </p>
        <ul v-else data-testid="applications-list" class="space-y-2">
          <ItemRow
            v-for="(item, index) in applications"
            :key="item.id"
            :item="item"
            :warning="warnings[item.id] ?? ''"
            :can-move-up="index > 0"
            :can-move-down="index < applications.length - 1"
            @move-up="moveItem(item, -1)"
            @move-down="moveItem(item, 1)"
            @toggle="(enabled) => toggleItem(item, enabled)"
            @edit="openEditor('application', item)"
            @remove="askRemove(item)"
            @fix="onFix(item)"
            @notify="notify"
          />
        </ul>
      </section>

      <!-- Resources: folders and websites -->
      <section v-else-if="activeTab === 'resources'" data-testid="tab-resources" class="space-y-8">
        <div class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="text-sm font-semibold text-slate-100">Folders</h3>
              <p class="mt-0.5 text-xs text-slate-500">Opened in File Explorer.</p>
            </div>
            <button
              type="button"
              data-testid="add-folder-button"
              class="aureon-btn-primary px-3.5 py-1.5 text-sm"
              @click="openEditor('folder')"
            >
              <AppIcon name="plus" class="h-4 w-4" />
              Add folder
            </button>
          </div>

          <p
            v-if="folders.length === 0"
            data-testid="folders-empty"
            class="rounded-xl border border-dashed border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-1)]/40 px-4 py-10 text-center text-sm text-slate-500"
          >
            No folders yet. Add one to open it with the workspace.
          </p>
          <ul v-else data-testid="folders-list" class="space-y-2">
            <ItemRow
              v-for="(item, index) in folders"
              :key="item.id"
              :item="item"
              :warning="warnings[item.id] ?? ''"
              :can-move-up="index > 0"
              :can-move-down="index < folders.length - 1"
              @move-up="moveItem(item, -1)"
              @move-down="moveItem(item, 1)"
              @toggle="(enabled) => toggleItem(item, enabled)"
              @edit="openEditor('folder', item)"
              @remove="askRemove(item)"
              @fix="onFix(item)"
              @notify="notify"
            />
          </ul>
        </div>

        <div class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="text-sm font-semibold text-slate-100">Websites</h3>
              <p class="mt-0.5 text-xs text-slate-500">Pages opened in a browser.</p>
            </div>
            <button
              type="button"
              data-testid="add-website-button"
              class="aureon-btn-primary px-3.5 py-1.5 text-sm"
              @click="openEditor('website')"
            >
              <AppIcon name="plus" class="h-4 w-4" />
              Add website
            </button>
          </div>

          <p
            v-if="websites.length === 0"
            data-testid="websites-empty"
            class="rounded-xl border border-dashed border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-1)]/40 px-4 py-10 text-center text-sm text-slate-500"
          >
            No websites yet. Add one to open it with the workspace.
          </p>
          <ul v-else data-testid="websites-list" class="space-y-2">
            <ItemRow
              v-for="(item, index) in websites"
              :key="item.id"
              :item="item"
              :warning="warnings[item.id] ?? ''"
              :can-move-up="index > 0"
              :can-move-down="index < websites.length - 1"
              @move-up="moveItem(item, -1)"
              @move-down="moveItem(item, 1)"
              @toggle="(enabled) => toggleItem(item, enabled)"
              @edit="openEditor('website', item)"
              @remove="askRemove(item)"
              @fix="onFix(item)"
              @notify="notify"
            />
          </ul>
        </div>
      </section>

      <!-- Commands -->
      <section v-else-if="activeTab === 'commands'" data-testid="tab-commands" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="text-sm font-semibold text-slate-100">Commands</h3>
            <p class="mt-0.5 text-xs text-slate-500">
              Shell scripts that run with the workspace. The first run asks; editing the script asks
              again.
            </p>
          </div>
          <button
            type="button"
            data-testid="add-command-button"
            class="aureon-btn-primary px-3.5 py-1.5 text-sm"
            @click="openEditor('command')"
          >
            <AppIcon name="plus" class="h-4 w-4" />
            Add command
          </button>
        </div>

        <p
          v-if="commands.length === 0"
          data-testid="commands-empty"
          class="rounded-xl border border-dashed border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-1)]/40 px-4 py-10 text-center text-sm text-slate-500"
        >
          No commands yet. Add one to run a shell script with the workspace.
        </p>
        <ul v-else data-testid="commands-list" class="space-y-2">
          <ItemRow
            v-for="(item, index) in commands"
            :key="item.id"
            :item="item"
            :warning="warnings[item.id] ?? ''"
            :can-move-up="index > 0"
            :can-move-down="index < commands.length - 1"
            @move-up="moveItem(item, -1)"
            @move-down="moveItem(item, 1)"
            @toggle="(enabled) => toggleItem(item, enabled)"
            @edit="openEditor('command', item)"
            @remove="askRemove(item)"
            @fix="onFix(item)"
            @changed="load"
            @notify="notify"
          />
        </ul>
      </section>

      <!-- Notes -->
      <section v-else-if="activeTab === 'notes'" data-testid="tab-notes" class="max-w-3xl space-y-4">
        <div>
          <h3 class="text-sm font-semibold text-slate-100">Notes</h3>
          <p class="mt-0.5 text-xs text-slate-500">
            Keep track of your current objective, next actions, and working notes for
            {{ workspace.name }}.
          </p>
        </div>

        <NotesPanel
          ref="notesPanelRef"
          :workspace-id="workspace.id"
          :note="workspace.note"
          @saved="onNoteSaved"
        />
      </section>

      <!-- Sessions -->
      <section v-else data-testid="tab-sessions" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="text-sm font-semibold text-slate-100">Sessions</h3>
            <p class="mt-0.5 text-xs text-slate-500">
              Saved sessions of this workspace's items and note. Editing the workspace never
              changes a saved session.
            </p>
          </div>
          <button
            type="button"
            data-testid="tab-save-session-button"
            class="aureon-btn-secondary px-3.5 py-1.5 text-sm"
            @click="openSaveSession"
          >
            <AppIcon name="bookmark" class="h-4 w-4 text-[var(--aureon-accent-ink)]" />
            Save session
          </button>
        </div>

        <p
          v-if="workspaceSessions.length === 0"
          data-testid="workspace-sessions-empty"
          class="rounded-xl border border-dashed border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-1)]/40 px-4 py-10 text-center text-sm text-slate-500"
        >
          No sessions saved for {{ workspace.name }} yet. Click “Save session” to freeze the
          current items and note.
        </p>

        <div v-else data-testid="workspace-sessions-list" class="space-y-2">
          <SessionCard
            v-for="session in workspaceSessions"
            :key="session.id"
            :session="session"
            :menu-open="sessionMenuFor === session.id"
            @toggle-menu="toggleSessionMenu(session.id)"
            @close-menu="closeSessionMenu"
            @toggle-pin="toggleSessionPin(session)"
            @restore="openSessionRestore(session)"
            @rename="openSessionRename(session)"
            @delete="askSessionDelete(session)"
          />
        </div>
      </section>

      <!-- Item editors -->
      <ApplicationEditor
        v-if="editor !== null && editor.kind === 'application'"
        :workspace-id="workspace.id"
        :item="editor.item"
        @saved="onSaved"
        @close="closeEditor"
      />
      <FolderEditor
        v-if="editor !== null && editor.kind === 'folder'"
        :workspace-id="workspace.id"
        :item="editor.item"
        @saved="onSaved"
        @close="closeEditor"
      />
      <WebsiteEditor
        v-if="editor !== null && editor.kind === 'website'"
        :workspace-id="workspace.id"
        :item="editor.item"
        @saved="onSaved"
        @close="closeEditor"
      />
      <CommandEditor
        v-if="editor !== null && editor.kind === 'command'"
        :workspace-id="workspace.id"
        :item="editor.item"
        @saved="onSaved"
        @close="closeEditor"
      />

      <ConfirmDialog
        v-if="removeTarget !== null"
        title="Remove item"
        :message="`Remove “${removeTarget.name}” from this workspace?`"
        confirm-label="Remove item"
        @confirm="confirmRemove"
        @cancel="removeTarget = null"
      />

      <SessionSaveDialog
        v-if="savingSession"
        :workspace="workspace"
        @saved="onSessionSaved"
        @close="savingSession = false"
      />

      <SessionRenameDialog
        v-if="renameSessionTarget !== null"
        :session-id="renameSessionTarget.id"
        :current-name="renameSessionTarget.name"
        @saved="onSessionRenamed"
        @close="renameSessionTarget = null"
      />

      <ConfirmDialog
        v-if="deleteSessionTarget !== null"
        title="Delete session"
        :message="sessionDeleteMessage(deleteSessionTarget.name)"
        confirm-label="Delete session"
        @confirm="confirmSessionDelete"
        @cancel="deleteSessionTarget = null"
      />

      <RestoreDialog
        v-if="restoreSessionId !== null"
        :session-id="restoreSessionId"
        show-view-session-link
        @close="restoreSessionId = null"
      />
    </template>

    <!-- Toast -->
    <Transition name="toast">
      <div
        v-if="toast !== null"
        role="status"
        data-testid="toast"
        :data-kind="toast.kind"
        class="aureon-popover fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-3 border px-4 py-2.5 text-sm"
        :class="
          toast.kind === 'success'
            ? 'border-emerald-500/35 text-emerald-300'
            : 'border-red-500/35 text-red-300'
        "
      >
        <span
          class="h-2 w-2 shrink-0 rounded-full"
          :class="toast.kind === 'success' ? 'bg-emerald-400' : 'bg-red-400'"
        ></span>
        <span>{{ toast.text }}</span>
        <router-link
          v-if="toast.sessionId"
          :to="{ name: 'session', params: { id: toast.sessionId } }"
          data-testid="toast-view-session"
          class="shrink-0 font-semibold text-sky-400 hover:underline"
          @click="toast = null"
        >
          View →
        </router-link>
      </div>
    </Transition>
  </div>
</template>
