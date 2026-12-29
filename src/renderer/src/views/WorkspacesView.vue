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
import { accentColor, cardAccentWash, cardTopBarStyle, chipStyle } from '../ui/workspaceStyle'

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
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div class="flex items-center gap-2.5">
          <h1 class="text-[30px] font-semibold leading-tight tracking-[-0.035em] text-slate-100">
            Workspaces
          </h1>
          <span class="rounded-full bg-[var(--aureon-surface-2)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-slate-400 ring-1 ring-inset ring-[var(--aureon-border)]">
            {{ summaryLine }}
          </span>
        </div>
        <p class="mt-1 text-sm text-slate-400">
          Organise applications, folders, websites and commands for every activity.
        </p>
      </div>
      <button
        type="button"
        data-testid="new-workspace-button"
        class="aureon-btn-primary px-4 py-2 text-sm"
        @click="openCreate"
      >
        <AppIcon name="plus" class="h-4 w-4" />
        New workspace
      </button>
    </header>

    <p
      v-if="store.error || actionError"
      data-testid="workspaces-error"
      class="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
    >
      {{ store.error || actionError }}
    </p>
    <p
      v-else-if="launchNotice"
      data-testid="workspaces-launch-notice"
      class="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5 text-sm text-sky-300"
    >
      {{ launchNotice }}
    </p>

    <!-- Controls toolbar -->
    <section class="aureon-toolbar">
      <div class="relative flex-1 min-w-[200px] max-w-xs">
        <span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
          <AppIcon name="search" class="h-4 w-4" />
        </span>
        <input
          v-model="query"
          data-testid="workspace-search"
          type="search"
          class="aureon-input w-full py-1.5 pl-9 pr-3 text-sm"
          placeholder="Search by name or description"
        />
      </div>

      <div class="hidden h-5 w-px bg-[var(--aureon-border)] sm:block"></div>

      <label class="flex items-center gap-2 text-xs font-medium text-slate-400">
        Sort
        <select
          v-model="sortBy"
          data-testid="workspace-sort"
          class="aureon-input px-2.5 py-1.5 text-xs"
        >
          <option value="name">Name</option>
          <option value="lastOpened">Last opened</option>
        </select>
      </label>

      <button
        type="button"
        data-testid="favourites-filter"
        :aria-pressed="favouritesOnly"
        class="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
        :class="
          favouritesOnly
            ? 'border-amber-400/50 bg-amber-400/14 text-amber-300'
            : 'border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] text-slate-400 hover:border-[var(--aureon-border-strong)] hover:text-slate-100'
        "
        @click="favouritesOnly = !favouritesOnly"
      >
        ★ Favourites
      </button>

      <button
        type="button"
        data-testid="show-archived-toggle"
        :aria-pressed="showArchived"
        class="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
        :class="
          showArchived
            ? 'border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-3)] text-slate-100'
            : 'border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] text-slate-400 hover:border-[var(--aureon-border-strong)] hover:text-slate-100'
        "
        @click="showArchived = !showArchived"
      >
        Show archived
      </button>

      <div
        class="ml-auto flex items-center gap-0.5 rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] p-0.5"
      >
        <button
          type="button"
          data-testid="view-grid"
          :aria-pressed="view === 'grid'"
          class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
          :class="
            view === 'grid'
              ? 'bg-[var(--aureon-surface-2)] text-slate-100 shadow-[var(--aureon-highlight)]'
              : 'text-slate-400 hover:text-slate-200'
          "
          @click="view = 'grid'"
        >
          Grid
        </button>
        <button
          type="button"
          data-testid="view-list"
          :aria-pressed="view === 'list'"
          class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors"
          :class="
            view === 'list'
              ? 'bg-[var(--aureon-surface-2)] text-slate-100 shadow-[var(--aureon-highlight)]'
              : 'text-slate-400 hover:text-slate-200'
          "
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
      class="aureon-hero-card px-8 py-14 text-center"
    >
      <span
        class="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-2)] text-[var(--aureon-accent-ink)] shadow-[var(--aureon-highlight)]"
      >
        <AppIcon name="workspaces" class="h-6 w-6" />
      </span>
      <h2 class="mt-4 text-xl font-semibold tracking-[-0.02em] text-slate-100">
        No workspaces yet
      </h2>
      <p class="mx-auto mt-2 max-w-md text-sm text-slate-400">
        A workspace groups the applications, folders, websites and commands of one activity.
      </p>
      <button
        type="button"
        data-testid="workspaces-empty-create"
        class="aureon-btn-primary mt-6 px-5 py-2.5 text-sm"
        @click="openCreate"
      >
        <AppIcon name="plus" class="h-4 w-4" />
        Create a workspace
      </button>
    </section>

    <!-- Nothing matches the current search or filters. -->
    <p
      v-else-if="visible.length === 0 && store.loaded"
      data-testid="workspaces-no-match"
      class="aureon-card px-5 py-8 text-center text-sm text-slate-400"
    >
      No workspace matches.
      <button
        v-if="filterActive"
        type="button"
        class="ml-1 font-medium text-sky-400 hover:underline"
        @click="clearFilters"
      >
        Clear filters
      </button>
    </p>

    <!-- Cards (grid or sleek horizontal list rows) -->
    <section
      v-else
      data-testid="workspace-list"
      :class="view === 'grid' ? 'grid gap-4 sm:grid-cols-2 xl:grid-cols-3' : 'flex flex-col gap-2.5'"
    >
      <article
        v-for="workspace in visible"
        :key="workspace.id"
        data-testid="workspace-card"
        :data-workspace-id="workspace.id"
        :data-workspace-name="workspace.name"
        :data-archived="workspace.archivedAt !== null ? 'true' : 'false'"
        class="aureon-card-interactive relative"
        :class="[
          view === 'grid' ? 'flex flex-col' : 'flex flex-wrap items-center gap-4 px-4 py-3.5 pl-5',
          menuFor === workspace.id ? 'z-30' : '',
          workspace.archivedAt !== null ? 'opacity-70' : ''
        ]"
      >
        <!-- Clipped accent chrome (kept separate from the card so context menus never clip). -->
        <div
          v-if="view === 'grid'"
          class="pointer-events-none absolute inset-0 overflow-hidden rounded-[0.875rem]"
          aria-hidden="true"
        >
          <span
            class="absolute inset-x-0 top-0 h-[2px]"
            :style="cardTopBarStyle(workspace.accent)"
          ></span>
          <div class="absolute inset-0" :style="cardAccentWash(workspace.accent)"></div>
        </div>
        <span
          v-else
          class="pointer-events-none absolute inset-y-2.5 left-0 w-[3px] rounded-r-full"
          :style="{ backgroundColor: accentColor(workspace.accent) }"
          aria-hidden="true"
        ></span>

        <!-- Identity block -->
        <div
          class="relative flex min-w-0 items-start gap-3.5"
          :class="view === 'list' ? 'flex-1 items-center' : 'p-4 pb-3'"
        >
          <span
            class="grid shrink-0 place-items-center rounded-xl"
            :class="view === 'grid' ? 'h-11 w-11' : 'h-10 w-10'"
            :style="chipStyle(workspace.icon, workspace.accent)"
          >
            <AppIcon :name="workspace.icon" class="h-5 w-5" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2">
              <h3
                data-testid="workspace-card-name"
                class="truncate text-[15px] font-semibold tracking-[-0.015em] text-slate-100"
              >
                {{ workspace.name }}
              </h3>
              <span
                v-if="workspace.favourite"
                data-testid="workspace-card-favourite"
                title="Favourite"
                class="shrink-0 text-sm text-[var(--aureon-gold)]"
              >
                ★
              </span>
              <span
                v-if="workspace.archivedAt !== null"
                data-testid="workspace-card-archived"
                class="shrink-0 rounded-md bg-[var(--aureon-surface-3)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-400"
              >
                Archived
              </span>
            </div>
            <p
              v-if="workspace.description"
              class="text-xs leading-relaxed text-slate-400"
              :class="view === 'grid' ? 'mt-1 line-clamp-2' : 'mt-0.5 truncate'"
            >
              {{ workspace.description }}
            </p>
            <p
              v-if="view === 'grid'"
              class="mt-3 text-[11px] tabular-nums text-slate-500"
            >
              {{ countLabel(workspace.id) }} · {{ lastOpenedLabel(workspace.lastOpenedAt) }}
            </p>
          </div>

          <button
            v-if="view === 'grid'"
            type="button"
            data-testid="workspace-card-menu"
            aria-haspopup="menu"
            :aria-expanded="menuFor === workspace.id"
            title="More actions"
            class="-mr-1 -mt-1 rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
            @click.stop="openMenu(workspace.id)"
          >
            <AppIcon name="more" class="h-5 w-5" />
          </button>
        </div>

        <!-- Metadata chip for list view -->
        <p
          v-if="view === 'list'"
          class="relative shrink-0 rounded-full bg-[var(--aureon-surface-well)] px-2.5 py-1 text-[11px] tabular-nums text-slate-400 ring-1 ring-inset ring-[var(--aureon-border)]"
        >
          {{ countLabel(workspace.id) }} · {{ lastOpenedLabel(workspace.lastOpenedAt) }}
        </p>

        <!-- Actions (grid gets a hairline-separated footer strip) -->
        <div
          class="relative flex shrink-0 items-center gap-1.5"
          :class="
            view === 'grid'
              ? 'mt-auto justify-between rounded-b-[0.875rem] border-t border-[var(--aureon-border)] bg-[var(--aureon-surface-0)]/60 px-4 py-2.5'
              : ''
          "
        >
          <router-link
            v-if="view === 'grid'"
            :to="{ name: 'workspace', params: { id: workspace.id } }"
            data-testid="workspace-card-open"
            class="aureon-btn-ghost px-2.5 py-1.5 text-xs"
          >
            Open
          </router-link>
          <button
            type="button"
            data-testid="workspace-card-launch"
            :disabled="launchStore.running || !canLaunchWorkspace(workspace.id)"
            :title="launchDisabledTitle(workspace.id)"
            class="aureon-btn-primary px-3.5 py-1.5 text-xs"
            @click="launch(workspace)"
          >
            <AppIcon name="play" class="h-3.5 w-3.5" />
            Launch
          </button>
          <router-link
            v-if="view === 'list'"
            :to="{ name: 'workspace', params: { id: workspace.id } }"
            data-testid="workspace-card-open"
            class="aureon-btn-ghost px-2.5 py-1.5 text-xs"
          >
            Open
          </router-link>
          <button
            v-if="view === 'list'"
            type="button"
            data-testid="workspace-card-menu"
            aria-haspopup="menu"
            :aria-expanded="menuFor === workspace.id"
            title="More actions"
            class="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
            @click.stop="openMenu(workspace.id)"
          >
            <AppIcon name="more" class="h-5 w-5" />
          </button>
        </div>

        <!-- Context menu -->
        <Transition name="menu">
          <div
            v-if="menuFor === workspace.id"
            data-testid="workspace-card-menu-list"
            role="menu"
            class="aureon-popover absolute right-3 z-40 w-48 p-1.5"
            :class="view === 'grid' ? 'top-11' : 'top-12'"
            @click.stop
          >
            <router-link
              :to="{ name: 'workspace', params: { id: workspace.id } }"
              role="menuitem"
              data-testid="workspace-menu-open"
              class="block rounded-md px-2.5 py-1.5 text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-3)]"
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
              class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-3)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
              @click="launch(workspace)"
            >
              Launch
            </button>
            <button
              type="button"
              role="menuitem"
              data-testid="workspace-menu-edit"
              class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-3)]"
              @click="openEdit(workspace)"
            >
              Edit
            </button>
            <button
              type="button"
              role="menuitem"
              data-testid="workspace-menu-duplicate"
              class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-3)]"
              @click="menuDuplicate(workspace)"
            >
              Duplicate
            </button>
            <button
              type="button"
              role="menuitem"
              data-testid="workspace-menu-favourite"
              class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-3)]"
              @click="menuFavourite(workspace)"
            >
              {{ workspace.favourite ? 'Remove from favourites' : 'Favourite' }}
            </button>
            <button
              type="button"
              role="menuitem"
              data-testid="workspace-menu-archive"
              class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-3)]"
              @click="menuArchive(workspace)"
            >
              {{ workspace.archivedAt === null ? 'Archive' : 'Unarchive' }}
            </button>
            <div class="my-1 border-t border-[var(--aureon-border)]"></div>
            <button
              type="button"
              role="menuitem"
              data-testid="workspace-menu-delete"
              class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-red-400 transition-colors hover:bg-red-500/12"
              @click="menuDelete(workspace)"
            >
              Delete
            </button>
          </div>
        </Transition>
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
