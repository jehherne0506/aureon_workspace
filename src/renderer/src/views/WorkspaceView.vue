<script setup lang="ts">
/**
 * Workspace detail: one header and five tabs.
 *
 *   Overview      description, Launch button + result, the Running panel, item
 *                 counts, the Notes and last-sessions placeholders
 *   Applications  Application items with their editor
 *   Resources     Folder and Website items with their editors
 *   Commands      Command items with their editor
 *   Sessions      placeholder until P10
 *
 * Every item row comes from ItemRow. A path that is not on disk is a warning
 * from items:validate: the row shows a badge and a "Fix path" button that
 * reopens the item's editor. The Launch button runs the P6 engine, which
 * steps enabled Application and Command items; folders and websites are
 * test-launched through their rows until P7.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { LaunchResult, LaunchStatus, WorkspaceDetail, WorkspaceItem } from '@shared/types'
import AppIcon from '../components/AppIcon.vue'
import ApplicationEditor from '../components/ApplicationEditor.vue'
import CommandEditor from '../components/CommandEditor.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import FolderEditor from '../components/FolderEditor.vue'
import ItemRow from '../components/ItemRow.vue'
import RunningPanel from '../components/RunningPanel.vue'
import WebsiteEditor from '../components/WebsiteEditor.vue'
import { api, describeError } from '../services/api'
import { itemCountLabel, lastOpenedLabel } from '../services/format'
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

const toast = ref<{ kind: 'success' | 'error'; text: string } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | null = null

function notify(kind: 'success' | 'error', text: string): void {
  toast.value = { kind, text }
  if (toastTimer !== null) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = null
    toastTimer = null
  }, 4000)
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

const items = computed<WorkspaceItem[]>(() => workspace.value?.items ?? [])
const applications = computed(() => items.value.filter((item) => item.itemType === 'application'))
const folders = computed(() => items.value.filter((item) => item.itemType === 'folder'))
const websites = computed(() => items.value.filter((item) => item.itemType === 'website'))
const commands = computed(() => items.value.filter((item) => item.itemType === 'command'))

const tabs = computed<Array<{ key: TabKey; label: string; count: number | null }>>(() => [
  { key: 'overview', label: 'Overview', count: null },
  { key: 'applications', label: 'Applications', count: applications.value.length },
  { key: 'resources', label: 'Resources', count: folders.value.length + websites.value.length },
  { key: 'commands', label: 'Commands', count: commands.value.length },
  { key: 'sessions', label: 'Sessions', count: null }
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

async function load(): Promise<void> {
  loadError.value = ''
  try {
    workspace.value = await api.workspaces.get(props.id)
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
// Launch (P3 engine: enabled Application items only)
// ---------------------------------------------------------------------------

const launching = ref(false)
const pendingLaunchId = ref<string | null>(null)
const launchError = ref('')
const result = ref<LaunchResult | null>(null)

async function launch(): Promise<void> {
  if (workspace.value === null || launching.value) return
  launchError.value = ''
  result.value = null
  launching.value = true
  try {
    const started = await api.launch.start({ workspaceId: workspace.value.id })
    pendingLaunchId.value = started.launchId
  } catch (error) {
    launching.value = false
    launchError.value = describeError(error)
  }
}

let stopListening: (() => void) | null = null

onMounted(() => {
  stopListening = api.events.onLaunchResult((launchResult) => {
    if (!launching.value) return
    if (pendingLaunchId.value !== null && launchResult.launchId !== pendingLaunchId.value) return
    result.value = launchResult
    launching.value = false
    pendingLaunchId.value = null
    void load()
  })
  void load()
})

onBeforeUnmount(() => {
  stopListening?.()
  stopListening = null
  if (toastTimer !== null) clearTimeout(toastTimer)
})

watch(
  () => props.id,
  () => {
    activeTab.value = 'overview'
    result.value = null
    launchError.value = ''
    void load()
  }
)

function statusLabel(status: LaunchStatus): string {
  switch (status) {
    case 'completed':
      return 'Completed'
    case 'partially-completed':
      return 'Partially completed'
    case 'failed':
      return 'Failed'
    case 'cancelled':
      return 'Cancelled'
  }
}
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

          <section class="space-y-3 rounded-xl border border-slate-800 bg-slate-900/40 p-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <h3 class="text-xs font-medium uppercase tracking-wider text-slate-500">Launch</h3>
              <button
                type="button"
                data-testid="launch-button"
                :disabled="launching"
                class="rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                @click="launch"
              >
                {{ launching ? 'Launching…' : 'Launch' }}
              </button>
            </div>
            <p class="text-xs text-slate-500">
              Starts the enabled applications and runs the enabled commands, in order, through
              their shells. A command that has not been approved yet asks first. Folders and
              websites join the Launch in P7; until then, use the Test button on a row.
            </p>
            <p v-if="launchError" data-testid="launch-error" class="text-sm text-red-400">
              {{ launchError }}
            </p>

            <div
              v-if="result !== null"
              data-testid="launch-result"
              class="space-y-2 rounded-lg border border-slate-800 p-3"
            >
              <h4 class="text-sm font-medium text-slate-200">Launch result</h4>
              <p data-testid="launch-summary" class="text-sm text-slate-300">
                {{ result.counts.opened }} opened, {{ result.counts.failed }} failed,
                {{ result.counts.stillRunning }} still running —
                {{ statusLabel(result.status) }}
              </p>
              <ul class="space-y-1">
                <li
                  v-for="step in result.steps"
                  :key="step.stepIndex"
                  :data-step-state="step.state"
                  class="text-sm"
                  :class="step.state === 'failed' ? 'text-red-400' : 'text-slate-300'"
                >
                  {{ step.name }} — {{ step.state }}
                  <span v-if="step.message"> — {{ step.message }}</span>
                  <span v-if="step.error" class="text-xs"> [{{ step.error.code }}]</span>
                </li>
              </ul>
            </div>
          </section>

          <!-- Owned processes: the commands Aureon started and may stop. -->
          <RunningPanel title="Running" />
        </div>

        <div class="space-y-4">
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
            data-testid="notes-placeholder"
            class="rounded-xl border border-dashed border-slate-800 p-4"
          >
            <h3 class="text-xs font-medium uppercase tracking-wider text-slate-500">Notes</h3>
            <p class="mt-2 text-sm text-slate-500">
              The Note — current objective, next action and the markdown body — arrives in P9.
            </p>
          </section>

          <section
            data-testid="overview-sessions-placeholder"
            class="rounded-xl border border-dashed border-slate-800 p-4"
          >
            <h3 class="text-xs font-medium uppercase tracking-wider text-slate-500">
              Last sessions
            </h3>
            <p class="mt-2 text-sm text-slate-500">
              Saved sessions appear here once sessions arrive in P10.
            </p>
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
        <div>
          <h3 class="text-sm font-medium text-slate-200">Sessions</h3>
          <p class="text-xs text-slate-500">Saved snapshots of this workspace.</p>
        </div>
        <p
          data-testid="sessions-placeholder"
          class="rounded-xl border border-dashed border-slate-800 px-4 py-8 text-center text-sm text-slate-500"
        >
          Sessions — save a snapshot of the items and the Note, then restore it later — arrive in
          P10.
        </p>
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
    </template>

    <!-- Toast: test launch results and item actions -->
    <div
      v-if="toast !== null"
      role="status"
      data-testid="toast"
      :data-kind="toast.kind"
      class="fixed bottom-5 right-5 z-50 max-w-md rounded-lg border px-3.5 py-2.5 text-sm shadow-xl shadow-black/40"
      :class="
        toast.kind === 'success'
          ? 'border-emerald-500/40 bg-slate-900 text-emerald-200'
          : 'border-red-500/40 bg-slate-900 text-red-200'
      "
    >
      {{ toast.text }}
    </div>
  </div>
</template>
