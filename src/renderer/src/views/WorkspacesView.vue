<script setup lang="ts">
/**
 * The Workspaces screen: search, sort, favourite filter, archive toggle, a
 * grid/list switch, the create button and a context menu on every card
 * (Open, Launch, Edit, Duplicate, Favourite, Archive, Delete).
 *
 * The list itself lives in the workspaces store, so a change here shows on
 * Home without a reload.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Workspace } from '@shared/types'
import AppIcon from '../components/AppIcon.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import WorkspaceDialog from '../components/WorkspaceDialog.vue'
import { api, describeError } from '../services/api'
import { itemCountLabel, lastOpenedLabel } from '../services/format'
import { launchStatusLabel, preferredLaunchMode, summaryText } from '../services/launchView'
import { useLaunchStore } from '../stores/launch'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspacesStore } from '../stores/workspaces'
import { chipStyle } from '../ui/workspaceStyle'

const store = useWorkspacesStore()
const launchStore = useLaunchStore()
const prefs = usePreferencesStore()

const query = ref('')
const sortBy = ref<'name' | 'lastOpened'>('name')
const favouritesOnly = ref(false)
const showArchived = ref(false)
const view = ref<'grid' | 'list'>('grid')

const counts = ref<Record<string, number>>({})
const enabledCounts = ref<Record<string, number>>({})
const dialog = ref<{ mode: 'create' } | { mode: 'edit'; workspace: Workspace } | null>(null)
const menuFor = ref<string | null>(null)
const deleteTarget = ref<Workspace | null>(null)
const actionError = ref('')
const launchNotice = ref('')
const launchedWorkspace = ref<{ id: string; name: string } | null>(null)

const filterActive = computed(
  () => query.value.trim() !== '' || favouritesOnly.value || showArchived.value
)

const visible = computed<Workspace[]>(() => {
  const needle = query.value.trim().toLowerCase()
  const pool = store.all.filter((workspace) => {
    if (!showArchived.value && workspace.archivedAt !== null) return false
    if (favouritesOnly.value && !workspace.favourite) return false
    if (needle === '') return true
    return (
      workspace.name.toLowerCase().includes(needle) ||
      workspace.description.toLowerCase().includes(needle)
    )
  })

  const sorted = [...pool]
  if (sortBy.value === 'name') {
    sorted.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  } else {
    sorted.sort((a, b) => (b.lastOpenedAt ?? '').localeCompare(a.lastOpenedAt ?? ''))
  }
  return sorted
})

const summaryLine = computed(() => {
  const active = store.active.length
  const archived = store.archived.length
  const base = active === 1 ? '1 workspace' : `${active} workspaces`
  return archived > 0 ? `${base} · ${archived} archived` : base
})

async function loadCounts(): Promise<void> {
  const ids = store.all.map((workspace) => workspace.id)
  const entries = await Promise.all(
    ids.map(async (id): Promise<[string, number, number]> => {
      try {
        const detail = await api.workspaces.get(id)
        const enabled = detail.items.filter((item) => item.enabled).length
        return [id, detail.items.length, enabled]
      } catch {
        return [id, 0, 0]
      }
    })
  )
  const nextTotal: Record<string, number> = {}
  const nextEnabled: Record<string, number> = {}
  for (const [id, total, enabled] of entries) {
    nextTotal[id] = total
    nextEnabled[id] = enabled
  }
  counts.value = nextTotal
  enabledCounts.value = nextEnabled
}

function canLaunchWorkspace(id: string): boolean {
  return (enabledCounts.value[id] ?? 0) > 0
}

function launchDisabledTitle(id: string): string | undefined {
  const total = counts.value[id]
  if (total === 0) return 'Add an item to launch this workspace.'
  if (enabledCounts.value[id] === 0) return 'Enable at least one item to launch this workspace.'
  return undefined
}

function countLabel(id: string): string {
  const count = counts.value[id]
  return count === undefined ? '…' : itemCountLabel(count)
}

async function runAction(action: () => Promise<unknown>): Promise<void> {
  actionError.value = ''
  launchNotice.value = ''
  launchedWorkspace.value = null
  try {
    await action()
  } catch (error) {
    actionError.value = describeError(error)
  }
}

function openMenu(id: string): void {
  menuFor.value = menuFor.value === id ? null : id
}

function closeMenu(): void {
  menuFor.value = null
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') menuFor.value = null
}

function openCreate(): void {
  menuFor.value = null
  dialog.value = { mode: 'create' }
}

function openEdit(workspace: Workspace): void {
  menuFor.value = null
  dialog.value = { mode: 'edit', workspace }
}

function onSaved(workspace: Workspace): void {
  // create adds the new row; edit replaces the row with the updated copy.
  store.add(workspace)
  dialog.value = null
}

function menuDuplicate(workspace: Workspace): void {
  menuFor.value = null
  void runAction(() => store.duplicate(workspace.id))
}

function menuFavourite(workspace: Workspace): void {
  menuFor.value = null
  void runAction(() => store.setFavourite(workspace.id, !workspace.favourite))
}

function menuArchive(workspace: Workspace): void {
  menuFor.value = null
  void runAction(() => store.setArchived(workspace.id, workspace.archivedAt === null))
}

function menuDelete(workspace: Workspace): void {
  menuFor.value = null
  deleteTarget.value = workspace
}

function confirmDelete(): void {
  const target = deleteTarget.value
  deleteTarget.value = null
  if (target === null) return
  void runAction(() => store.remove(target.id))
}

function clearFilters(): void {
  query.value = ''
  favouritesOnly.value = false
  showArchived.value = false
}

function syncLaunchNotice(): void {
  const target = launchedWorkspace.value
  if (target === null || launchStore.workspaceId !== target.id) return
  if (launchStore.running) {
    launchNotice.value = `Launching ${target.name}…`
    return
  }
  if (launchStore.result !== null) {
    launchNotice.value = `${target.name} — ${launchStatusLabel(launchStore.result)} (${summaryText(launchStore.result)})`
    return
  }
  launchNotice.value = ''
}

async function launch(workspace: Workspace): Promise<void> {
  menuFor.value = null
  actionError.value = ''
  launchNotice.value = ''
  if (launchStore.running || !canLaunchWorkspace(workspace.id)) return
  launchedWorkspace.value = { id: workspace.id, name: workspace.name }
  launchNotice.value = `Launching ${workspace.name}…`
  try {
    await launchStore.start(workspace.id, preferredLaunchMode(prefs.values.defaultLaunchMode))
    syncLaunchNotice()
    // last_opened_at moved with the Launch: the card follows.
    await store.reload()
  } catch (error) {
    launchedWorkspace.value = null
    launchNotice.value = ''
    actionError.value = describeError(error)
  }
}

watch(
  () => [launchStore.running, launchStore.result] as const,
  () => {
    syncLaunchNotice()
  }
)

watch(
  () => store.all.map((workspace) => workspace.id).join('|'),
  () => {
    void loadCounts()
  },
  { immediate: true }
)

onMounted(() => {
  window.addEventListener('click', closeMenu)
  window.addEventListener('keydown', onKeydown)
  void store.reload()
})

onBeforeUnmount(() => {
  window.removeEventListener('click', closeMenu)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="space-y-6">
    <header class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight text-slate-100">Workspaces</h1>
        <p class="mt-1 text-sm text-slate-400">{{ summaryLine }}</p>
      </div>
      <button
        type="button"
        data-testid="new-workspace-button"
        class="rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400"
        @click="openCreate"
      >
        New workspace
      </button>
    </header>

    <p
      v-if="store.error || actionError"
      data-testid="workspaces-error"
      class="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300"
    >
      {{ store.error || actionError }}
    </p>
    <p
      v-else-if="launchNotice"
      data-testid="workspaces-launch-notice"
      class="rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-300"
    >
      {{ launchNotice }}
    </p>

    <!-- Controls -->
    <section class="flex flex-wrap items-center gap-2">
      <div class="relative">
        <span class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500">
          <AppIcon name="search" class="h-4 w-4" />
        </span>
        <input
          v-model="query"
          data-testid="workspace-search"
          type="search"
          class="w-64 rounded-md border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
          placeholder="Search by name or description"
        />
      </div>

      <label class="flex items-center gap-2 text-sm text-slate-400">
        Sort
        <select
          v-model="sortBy"
          data-testid="workspace-sort"
          class="rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
        >
          <option value="name">Name</option>
          <option value="lastOpened">Last opened</option>
        </select>
      </label>

      <button
        type="button"
        data-testid="favourites-filter"
        :aria-pressed="favouritesOnly"
        class="rounded-md border px-2.5 py-1.5 text-sm"
        :class="
          favouritesOnly
            ? 'border-amber-400/50 bg-amber-400/10 text-amber-300'
            : 'border-slate-700 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
        "
        @click="favouritesOnly = !favouritesOnly"
      >
        ★ Favourites
      </button>

      <button
        type="button"
        data-testid="show-archived-toggle"
        :aria-pressed="showArchived"
        class="rounded-md border px-2.5 py-1.5 text-sm"
        :class="
          showArchived
            ? 'border-slate-500 bg-slate-800 text-slate-100'
            : 'border-slate-700 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
        "
        @click="showArchived = !showArchived"
      >
        Show archived
      </button>

      <div class="ml-auto flex items-center gap-0.5 rounded-md border border-slate-700 p-0.5">
        <button
          type="button"
          data-testid="view-grid"
          :aria-pressed="view === 'grid'"
          class="rounded px-2.5 py-1 text-xs"
          :class="view === 'grid' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'"
          @click="view = 'grid'"
        >
          Grid
        </button>
        <button
          type="button"
          data-testid="view-list"
          :aria-pressed="view === 'list'"
          class="rounded px-2.5 py-1 text-xs"
          :class="view === 'list' ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-200'"
          @click="view = 'list'"
        >
          List
        </button>
      </div>
    </section>

    <!-- Zero state: nothing has been created yet. -->
    <section
      v-if="store.loaded && store.all.length === 0"
      data-testid="workspaces-empty"
      class="rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 px-8 py-14 text-center"
    >
      <h2 class="text-lg font-medium text-slate-100">No workspaces yet</h2>
      <p class="mx-auto mt-2 max-w-md text-sm text-slate-400">
        A workspace groups the applications, folders, websites and commands of one activity.
      </p>
      <button
        type="button"
        data-testid="workspaces-empty-create"
        class="mt-5 rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400"
        @click="openCreate"
      >
        Create a workspace
      </button>
    </section>

    <!-- Nothing matches the current search or filters. -->
    <p
      v-else-if="visible.length === 0 && store.loaded"
      data-testid="workspaces-no-match"
      class="rounded-xl border border-slate-800 bg-slate-900/30 px-5 py-8 text-center text-sm text-slate-400"
    >
      No workspace matches.
      <button
        v-if="filterActive"
        type="button"
        class="ml-1 text-sky-400 hover:underline"
        @click="clearFilters"
      >
        Clear filters
      </button>
    </p>

    <!-- Cards -->
    <section
      v-else
      data-testid="workspace-list"
      class="gap-3"
      :class="view === 'grid' ? 'grid sm:grid-cols-2 xl:grid-cols-3' : 'flex flex-col'"
    >
      <article
        v-for="workspace in visible"
        :key="workspace.id"
        data-testid="workspace-card"
        :data-workspace-id="workspace.id"
        :data-workspace-name="workspace.name"
        :data-archived="workspace.archivedAt !== null ? 'true' : 'false'"
        class="relative flex flex-col rounded-xl border border-slate-800 bg-slate-900/50 p-4 hover:border-slate-700"
        :class="[menuFor === workspace.id ? 'z-30' : '', workspace.archivedAt !== null ? 'opacity-75' : '']"
      >
        <div class="flex items-start gap-3">
          <span
            class="grid h-10 w-10 shrink-0 place-items-center rounded-lg"
            :style="chipStyle(workspace.icon, workspace.accent)"
          >
            <AppIcon :name="workspace.icon" class="h-5 w-5" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <h3
                data-testid="workspace-card-name"
                class="truncate text-sm font-medium text-slate-100"
              >
                {{ workspace.name }}
              </h3>
              <span
                v-if="workspace.favourite"
                data-testid="workspace-card-favourite"
                title="Favourite"
                class="text-amber-400"
              >
                ★
              </span>
              <span
                v-if="workspace.archivedAt !== null"
                data-testid="workspace-card-archived"
                class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-slate-400"
              >
                Archived
              </span>
            </div>
            <p v-if="workspace.description" class="mt-1 line-clamp-2 text-xs text-slate-400">
              {{ workspace.description }}
            </p>
          </div>

          <button
            type="button"
            data-testid="workspace-card-menu"
            aria-haspopup="menu"
            :aria-expanded="menuFor === workspace.id"
            title="More actions"
            class="-mr-1 -mt-1 rounded-md p-1.5 text-slate-500 hover:bg-slate-800 hover:text-slate-200"
            @click.stop="openMenu(workspace.id)"
          >
            <AppIcon name="more" class="h-5 w-5" />
          </button>
        </div>

        <p class="mt-3 text-xs text-slate-500">
          {{ countLabel(workspace.id) }} · {{ lastOpenedLabel(workspace.lastOpenedAt) }}
        </p>

        <div class="mt-4 flex items-center gap-2">
          <button
            type="button"
            data-testid="workspace-card-launch"
            :disabled="launchStore.running || !canLaunchWorkspace(workspace.id)"
            :title="launchDisabledTitle(workspace.id)"
            class="rounded-md bg-sky-500 px-3 py-1.5 text-xs font-medium text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
            @click="launch(workspace)"
          >
            Launch
          </button>
          <router-link
            :to="{ name: 'workspace', params: { id: workspace.id } }"
            data-testid="workspace-card-open"
            class="rounded-md px-2 py-1.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            Open
          </router-link>
        </div>

        <!-- Context menu -->
        <div
          v-if="menuFor === workspace.id"
          data-testid="workspace-card-menu-list"
          role="menu"
          class="absolute right-3 top-11 z-40 w-44 rounded-lg border border-slate-700 bg-slate-900 p-1 shadow-xl shadow-black/50"
          @click.stop
        >
          <router-link
            :to="{ name: 'workspace', params: { id: workspace.id } }"
            role="menuitem"
            data-testid="workspace-menu-open"
            class="block rounded px-2.5 py-1.5 text-sm text-slate-200 hover:bg-slate-800"
            @click="closeMenu"
          >
            Open
          </router-link>
          <button
            type="button"
            role="menuitem"
            data-testid="workspace-menu-launch"
            :disabled="launchStore.running || !canLaunchWorkspace(workspace.id)"
            :title="launchDisabledTitle(workspace.id)"
            class="block w-full rounded px-2.5 py-1.5 text-left text-sm text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
            @click="launch(workspace)"
          >
            Launch
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="workspace-menu-edit"
            class="block w-full rounded px-2.5 py-1.5 text-left text-sm text-slate-200 hover:bg-slate-800"
            @click="openEdit(workspace)"
          >
            Edit
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="workspace-menu-duplicate"
            class="block w-full rounded px-2.5 py-1.5 text-left text-sm text-slate-200 hover:bg-slate-800"
            @click="menuDuplicate(workspace)"
          >
            Duplicate
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="workspace-menu-favourite"
            class="block w-full rounded px-2.5 py-1.5 text-left text-sm text-slate-200 hover:bg-slate-800"
            @click="menuFavourite(workspace)"
          >
            {{ workspace.favourite ? 'Remove from favourites' : 'Favourite' }}
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="workspace-menu-archive"
            class="block w-full rounded px-2.5 py-1.5 text-left text-sm text-slate-200 hover:bg-slate-800"
            @click="menuArchive(workspace)"
          >
            {{ workspace.archivedAt === null ? 'Archive' : 'Unarchive' }}
          </button>
          <div class="my-1 border-t border-slate-800"></div>
          <button
            type="button"
            role="menuitem"
            data-testid="workspace-menu-delete"
            class="block w-full rounded px-2.5 py-1.5 text-left text-sm text-red-400 hover:bg-red-500/10"
            @click="menuDelete(workspace)"
          >
            Delete
          </button>
        </div>
      </article>
    </section>

    <WorkspaceDialog
      v-if="dialog !== null"
      :mode="dialog.mode"
      :workspace="dialog.mode === 'edit' ? dialog.workspace : null"
      @saved="onSaved"
      @close="dialog = null"
    />

    <ConfirmDialog
      v-if="deleteTarget !== null"
      title="Delete workspace"
      :message="`Delete “${deleteTarget.name}”? Its items, note and sessions are deleted with it. This cannot be undone.`"
      confirm-label="Delete workspace"
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />
  </div>
</template>
