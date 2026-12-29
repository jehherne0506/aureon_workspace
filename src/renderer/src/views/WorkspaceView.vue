<script setup lang="ts">
/**
 * Workspace detail: one header and five tabs.
 *
 *   Overview      description, Launch button + result, the Running panel, item
 *                 counts, the Notes panel and the last three Sessions
 *   Applications  Application items with their editor
 *   Resources     Folder and Website items with their editors
 *   Commands      Command items with their editor
 *   Sessions      this Workspace's saved Sessions
 *
 * "Save session" in the header saves any unsaved Note first, then opens the
 * Save session dialog.
 *
 * Every item row comes from ItemRow. A path that is not on disk is a warning
 * from items:validate: the row shows a badge and a "Fix path" button that
 * reopens the item's editor. The Launch button runs the P7 engine over the
 * enabled applications, folders, websites and commands (commands last); the
 * Launch panel below it shows every step, Cancel, Retry/Skip, Stop for a
 * command that is still running, and the summary line (P8).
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
import { api, describeError } from '../services/api'
import { formatWhen, itemCountLabel, lastOpenedLabel } from '../services/format'
import { sessionDeleteMessage } from '../services/sessionView'
import { preferredLaunchMode } from '../services/launchView'
import { useLaunchStore } from '../stores/launch'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspacesStore } from '../stores/workspaces'
import { chipStyle } from '../ui/workspaceStyle'

type TabKey = 'overview' | 'applications' | 'resources' | 'commands' | 'sessions'
type EditorKind = 'application' | 'folder' | 'website' | 'command'

const props = defineProps<{ id: string }>()

const workspace = ref<WorkspaceDetail | null>(null)
const loadError = ref('')
const activeTab = ref<TabKey>('overview')

/** Per item id: the first path warning items:validate reported. */
const warnings = ref<Record<string, string>>({})

const editor = ref<{ kind: EditorKind; item: WorkspaceItem | null } | null>(null)
const removeTarget = ref<WorkspaceItem | null>(null)

const workspaceSessions = ref<SessionSummary[]>([])
/** Overview's "Last sessions" card shows the 3 newest, regardless of pin state. */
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

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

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
  { key: 'sessions', label: 'Sessions', count: workspaceSessions.value.length }
])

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
        // item.configuration is reactive state; Electron's structured clone
        // rejects a Proxy, so send a plain JSON copy.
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

// ---------------------------------------------------------------------------
// Item actions
// ---------------------------------------------------------------------------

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

/**
 * Moves an item one place within its own kind. The workspace-wide order is
 * kept: the two items swap places in the full list, so items of other kinds
 * stay where they are.
 */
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

// ---------------------------------------------------------------------------
// Launch: the mode selector here, the Launch panel below, the engine in main
// ---------------------------------------------------------------------------

const launchStore = useLaunchStore()
const prefs = usePreferencesStore()
const workspaces = useWorkspacesStore()

/** Sequential or Parallel for the NEXT Launch; not saved (per launch only). */
const launchMode = ref<LaunchMode>(preferredLaunchMode(prefs.values.defaultLaunchMode))
const modeChosen = ref(false)
const launchError = ref('')

// The default comes from preferences.defaultLaunchMode once they are loaded.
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
    // launch:start moved last_opened_at: the header and the cards follow.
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

// ---------------------------------------------------------------------------
// Sessions: flush any unsaved Note draft before opening Save Session
// ---------------------------------------------------------------------------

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
      class="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
    >
      ← Workspaces
    </router-link>

    <p v-if="loadError" data-testid="workspace-error" class="text-sm text-red-400">
      {{ loadError }}
    </p>

    <template v-if="workspace !== null">
      <header class="flex flex-wrap items-start justify-between gap-4">
        <div class="flex items-center gap-3">
          <span
            class="grid h-11 w-11 shrink-0 place-items-center rounded-lg"
            :style="chipStyle(workspace.icon, workspace.accent)"
          >
            <AppIcon :name="workspace.icon" class="h-5 w-5" />
          </span>
          <div>
            <h2 data-testid="workspace-title" class="text-xl font-semibold tracking-tight text-slate-100">
              {{ workspace.name }}
            </h2>
            <p data-testid="workspace-meta" class="mt-0.5 text-xs text-slate-500">
              {{ itemCountLabel(workspace.items.length) }} ·
              {{ lastOpenedLabel(workspace.lastOpenedAt) }}
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="save-session-button"
          class="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/80 px-3 py-1.5 text-sm font-medium text-slate-200 transition-colors hover:border-sky-500/50 hover:bg-slate-800 hover:text-white"
          @click="openSaveSession"
        >
          <AppIcon name="bookmark" class="h-4 w-4 text-sky-400" />
          Save session
        </button>
      </header>

      <!-- Tabs -->
      <nav
        data-testid="workspace-tabs"
        role="tablist"
        aria-label="Workspace sections"
        class="flex flex-wrap gap-1 border-b border-slate-800"
      >
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          role="tab"
          :data-testid="`workspace-tab-${tab.key}`"
          :aria-selected="activeTab === tab.key ? 'true' : 'false'"
          class="-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition-colors"
          :class="
            activeTab === tab.key
              ? 'border-sky-400 text-slate-100'
              : 'border-transparent text-slate-400 hover:text-slate-200'
          "
          @click="activeTab = tab.key"
        >
          {{ tab.label }}
          <span
            v-if="tab.count !== null"
            class="rounded-full bg-slate-800 px-1.5 text-[11px] leading-5 text-slate-400"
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
        <div class="space-y-6 lg:col-span-2">
          <section class="space-y-3 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h3 class="text-xs font-medium uppercase tracking-wider text-slate-500">Launch</h3>
              <div class="flex flex-wrap items-center gap-2">
                <div
                  data-testid="launch-mode"
                  role="group"
                  aria-label="Launch mode"
                  class="inline-flex rounded-md border border-slate-700 p-0.5"
                >
                  <button
                    type="button"
                    data-testid="launch-mode-sequential"
                    :aria-pressed="launchMode === 'sequential' ? 'true' : 'false'"
                    class="rounded px-2 py-1 text-xs transition-colors"
                    :class="
                      launchMode === 'sequential'
                        ? 'bg-slate-700 text-slate-100'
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
                    class="rounded px-2 py-1 text-xs transition-colors"
                    :class="
                      launchMode === 'parallel'
                        ? 'bg-slate-700 text-slate-100'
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
                  class="rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
                  @click="startLaunch"
                >
                  {{ launchStore.running ? 'Launching…' : 'Launch' }}
                </button>
              </div>
            </div>
            <p class="text-xs text-slate-500">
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

          <!-- The Launch in progress or just finished: steps, Cancel, Retry/Skip, Stop. -->
          <LaunchPanel :workspace-id="workspace.id" title="Launch result" />

          <!-- Workspace Notes: focus objective, next actions checklist and Markdown body. -->
          <NotesPanel
            ref="notesPanelRef"
            :workspace-id="workspace.id"
            :note="workspace.note"
            @saved="onNoteSaved"
          />

          <!-- Owned processes: the commands Aureon started and may stop. -->
          <RunningPanel title="Running" />
        </div>

        <div class="space-y-4">
          <section class="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
            <h3 class="text-xs font-medium uppercase tracking-wider text-slate-500">About</h3>
            <p
              v-if="workspace.description"
              data-testid="overview-description"
              class="mt-2 text-sm leading-relaxed text-slate-300"
            >
              {{ workspace.description }}
            </p>
            <p v-else class="mt-2 text-sm text-slate-500">
              No description yet. Edit the workspace from the Workspaces screen to add one.
            </p>
          </section>

          <section class="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
            <h3 class="text-xs font-medium uppercase tracking-wider text-slate-500">Items</h3>
            <ul class="mt-3 space-y-1">
              <li v-for="row in typeCounts" :key="row.label">
                <button
                  type="button"
                  class="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm text-slate-300 hover:bg-slate-800/60"
                  @click="activeTab = row.tab"
                >
                  <span class="flex items-center gap-2">
                    <AppIcon :name="row.icon" class="h-4 w-4 text-slate-400" />
                    {{ row.label }}
                  </span>
                  <span class="text-slate-500">{{ row.count }}</span>
                </button>
              </li>
            </ul>
          </section>

          <section
            data-testid="overview-sessions"
            class="rounded-xl border border-slate-800 bg-slate-900/40 p-4"
          >
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-xs font-medium uppercase tracking-wider text-slate-500">
                Last sessions
              </h3>
              <button
                v-if="workspaceSessions.length > 0"
                type="button"
                data-testid="overview-sessions-view-all"
                class="text-xs text-slate-400 hover:text-slate-200"
                @click="activeTab = 'sessions'"
              >
                View all →
              </button>
            </div>

            <div v-if="workspaceSessions.length === 0" class="mt-2.5 space-y-2.5">
              <p class="text-xs leading-relaxed text-slate-500">
                No sessions saved for this workspace yet. Save a session to keep the current
                items and note.
              </p>
              <button
                type="button"
                data-testid="overview-save-session"
                class="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-slate-100"
                @click="openSaveSession"
              >
                Save session
              </button>
            </div>

            <ul v-else data-testid="overview-sessions-list" class="mt-3 space-y-1.5">
              <li v-for="session in recentWorkspaceSessions" :key="session.id">
                <router-link
                  :to="{ name: 'session', params: { id: session.id } }"
                  data-testid="overview-session-link"
                  class="block rounded-lg border border-slate-800/80 bg-slate-950/50 px-3 py-2 transition-colors hover:border-slate-700"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="truncate text-sm font-medium text-slate-200">
                      {{ session.name }}
                    </span>
                    <span v-if="session.pinned" class="shrink-0 text-xs text-amber-400">★</span>
                  </div>
                  <p class="mt-0.5 text-[11px] text-slate-500">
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
            <h3 class="text-sm font-medium text-slate-200">Applications</h3>
            <p class="text-xs text-slate-500">Programs Aureon starts when the workspace launches.</p>
          </div>
          <button
            type="button"
            data-testid="add-application-button"
            class="rounded-md bg-slate-200 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-white"
            @click="openEditor('application')"
          >
            Add application
          </button>
        </div>

        <p
          v-if="applications.length === 0"
          data-testid="applications-empty"
          class="rounded-xl border border-dashed border-slate-800 px-4 py-8 text-center text-sm text-slate-500"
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
      <section
        v-else-if="activeTab === 'resources'"
        data-testid="tab-resources"
        class="space-y-8"
      >
        <div class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="text-sm font-medium text-slate-200">Folders</h3>
              <p class="text-xs text-slate-500">Opened in File Explorer.</p>
            </div>
            <button
              type="button"
              data-testid="add-folder-button"
              class="rounded-md bg-slate-200 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-white"
              @click="openEditor('folder')"
            >
              Add folder
            </button>
          </div>

          <p
            v-if="folders.length === 0"
            data-testid="folders-empty"
            class="rounded-xl border border-dashed border-slate-800 px-4 py-8 text-center text-sm text-slate-500"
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
              <h3 class="text-sm font-medium text-slate-200">Websites</h3>
              <p class="text-xs text-slate-500">Pages opened in a browser.</p>
            </div>
            <button
              type="button"
              data-testid="add-website-button"
              class="rounded-md bg-slate-200 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-white"
              @click="openEditor('website')"
            >
              Add website
            </button>
          </div>

          <p
            v-if="websites.length === 0"
            data-testid="websites-empty"
            class="rounded-xl border border-dashed border-slate-800 px-4 py-8 text-center text-sm text-slate-500"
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
            <h3 class="text-sm font-medium text-slate-200">Commands</h3>
            <p class="text-xs text-slate-500">
              Shell scripts that run with the workspace. The first run asks; editing the script asks
              again.
            </p>
          </div>
          <button
            type="button"
            data-testid="add-command-button"
            class="rounded-md bg-slate-200 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-white"
            @click="openEditor('command')"
          >
            Add command
          </button>
        </div>

        <p
          v-if="commands.length === 0"
          data-testid="commands-empty"
          class="rounded-xl border border-dashed border-slate-800 px-4 py-8 text-center text-sm text-slate-500"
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

      <!-- Sessions -->
      <section v-else data-testid="tab-sessions" class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 class="text-sm font-medium text-slate-200">Sessions</h3>
            <p class="text-xs text-slate-500">
              Saved sessions of this workspace's items and note. Editing the workspace never
              changes a saved session.
            </p>
          </div>
          <button
            type="button"
            data-testid="tab-save-session-button"
            class="rounded-md bg-slate-200 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-white"
            @click="openSaveSession"
          >
            Save session
          </button>
        </div>

        <p
          v-if="workspaceSessions.length === 0"
          data-testid="workspace-sessions-empty"
          class="rounded-xl border border-dashed border-slate-800 px-4 py-8 text-center text-sm text-slate-500"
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

    <!-- Toast: test launch results, saved sessions, and item actions -->
    <div
      v-if="toast !== null"
      role="status"
      data-testid="toast"
      :data-kind="toast.kind"
      class="fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-3 rounded-lg border px-3.5 py-2.5 text-sm shadow-xl shadow-black/40"
      :class="
        toast.kind === 'success'
          ? 'border-emerald-500/40 bg-slate-900 text-emerald-200'
          : 'border-red-500/40 bg-slate-900 text-red-200'
      "
    >
      <span>{{ toast.text }}</span>
      <router-link
        v-if="toast.sessionId"
        :to="{ name: 'session', params: { id: toast.sessionId } }"
        data-testid="toast-view-session"
        class="shrink-0 font-medium text-sky-300 hover:underline"
        @click="toast = null"
      >
        View →
      </router-link>
    </div>
  </div>
</template>
