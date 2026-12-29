<script setup lang="ts">
/**
 * Sessions list (/sessions). It shows every saved Session, grouped by
 * Workspace. You can search by name or description, filter by Workspace or by
 * pinned, and pin, rename, delete or open a Session.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { SessionSummary } from '@shared/types'
import AppIcon from '../components/AppIcon.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import RestoreDialog from '../components/RestoreDialog.vue'
import SessionCard from '../components/SessionCard.vue'
import SessionRenameDialog from '../components/SessionRenameDialog.vue'
import { api, describeError } from '../services/api'
import {
  groupSessionsByWorkspace,
  sessionCountLabel,
  sessionDeleteMessage,
  workspaceBadge
} from '../services/sessionView'
import { useWorkspacesStore } from '../stores/workspaces'
import { chipStyle } from '../ui/workspaceStyle'

const workspacesStore = useWorkspacesStore()

const allSessions = ref<SessionSummary[]>([])
const loading = ref(true)
const error = ref('')

const query = ref('')
const workspaceFilter = ref<string>('all')
const pinnedOnly = ref(false)

const menuFor = ref<string | null>(null)
const restoreSessionId = ref<string | null>(null)
const renameTarget = ref<SessionSummary | null>(null)
const deleteTarget = ref<SessionSummary | null>(null)

const filterActive = computed(
  () => query.value.trim() !== '' || workspaceFilter.value !== 'all' || pinnedOnly.value
)

const workspacesWithSessions = computed(() => {
  const counts = new Map<string, number>()
  for (const session of allSessions.value) {
    counts.set(session.workspaceId, (counts.get(session.workspaceId) ?? 0) + 1)
  }
  return Array.from(counts.entries()).map(([workspaceId, count]) => ({
    id: workspaceId,
    ...workspaceBadge(workspacesStore.find(workspaceId)),
    count
  }))
})

const filteredSessions = computed<SessionSummary[]>(() => {
  const needle = query.value.trim().toLowerCase()
  return allSessions.value.filter((session) => {
    if (workspaceFilter.value !== 'all' && session.workspaceId !== workspaceFilter.value) {
      return false
    }
    if (pinnedOnly.value && !session.pinned) return false
    if (needle === '') return true
    return (
      session.name.toLowerCase().includes(needle) ||
      session.description.toLowerCase().includes(needle)
    )
  })
})

const groups = computed(() =>
  groupSessionsByWorkspace(filteredSessions.value, workspacesStore.all)
)

const summaryLine = computed(() => {
  const total = allSessions.value.length
  if (total === 0) return 'No saved sessions yet'
  const pinnedCount = allSessions.value.filter((s) => s.pinned).length
  const wsCount = workspacesWithSessions.value.length
  const wsPart = wsCount === 1 ? '1 workspace' : `${wsCount} workspaces`
  const base = `${sessionCountLabel(total)} across ${wsPart}`
  return pinnedCount > 0 ? `${base} · ${pinnedCount} pinned` : base
})

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    await workspacesStore.reload()
    allSessions.value = await api.sessions.list({})
    if (
      workspaceFilter.value !== 'all' &&
      !allSessions.value.some((s) => s.workspaceId === workspaceFilter.value)
    ) {
      workspaceFilter.value = 'all'
    }
  } catch (loadError) {
    error.value = describeError(loadError)
  } finally {
    loading.value = false
  }
}

function clearFilters(): void {
  query.value = ''
  workspaceFilter.value = 'all'
  pinnedOnly.value = false
}

function toggleMenu(id: string): void {
  menuFor.value = menuFor.value === id ? null : id
}

function closeMenu(): void {
  menuFor.value = null
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') menuFor.value = null
}

async function togglePin(session: SessionSummary): Promise<void> {
  menuFor.value = null
  error.value = ''
  try {
    await api.sessions.pin(session.id, !session.pinned)
    allSessions.value = await api.sessions.list({})
  } catch (pinError) {
    error.value = describeError(pinError)
  }
}

function openRestore(session: SessionSummary): void {
  menuFor.value = null
  restoreSessionId.value = session.id
}

function openRename(session: SessionSummary): void {
  menuFor.value = null
  renameTarget.value = session
}

async function onRenamed(): Promise<void> {
  renameTarget.value = null
  await load()
}

function askDelete(session: SessionSummary): void {
  menuFor.value = null
  deleteTarget.value = session
}

async function confirmDelete(): Promise<void> {
  const target = deleteTarget.value
  deleteTarget.value = null
  if (target === null) return
  error.value = ''
  try {
    await api.sessions.delete(target.id)
    allSessions.value = allSessions.value.filter((s) => s.id !== target.id)
  } catch (deleteError) {
    error.value = describeError(deleteError)
  }
}

onMounted(() => {
  window.addEventListener('click', closeMenu)
  window.addEventListener('keydown', onKeydown)
  void load()
})

onBeforeUnmount(() => {
  window.removeEventListener('click', closeMenu)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="space-y-6" data-testid="sessions-view">
    <header class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div class="flex items-center gap-2.5">
          <h1 class="text-[30px] font-semibold leading-tight tracking-[-0.035em] text-slate-100">
            Sessions
          </h1>
          <span
            data-testid="sessions-summary"
            class="rounded-full bg-[var(--aureon-surface-2)] px-2.5 py-0.5 text-xs font-medium tabular-nums text-slate-400 ring-1 ring-inset ring-[var(--aureon-border)]"
          >
            {{ summaryLine }}
          </span>
        </div>
        <p class="mt-1 text-sm text-slate-400">
          Frozen snapshots of your workspaces and notes, ready to restore anytime.
        </p>
      </div>
    </header>

    <p
      v-if="error"
      data-testid="sessions-error"
      class="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
    >
      {{ error }}
    </p>

    <!-- Zero state: no Sessions saved anywhere yet -->
    <section
      v-if="!loading && allSessions.length === 0"
      data-testid="sessions-empty"
      class="aureon-card px-8 py-14 text-center"
    >
      <span
        class="mx-auto grid h-12 w-12 place-items-center rounded-xl border border-[var(--aureon-border)] bg-[var(--aureon-surface-2)] text-[var(--aureon-accent-ink)]"
      >
        <AppIcon name="bookmark" class="h-6 w-6" />
      </span>
      <h2 class="mt-4 text-lg font-semibold tracking-[-0.015em] text-slate-100">
        No saved sessions yet
      </h2>
      <p class="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-400">
        A session saves a workspace's items and note at a point in time. Later edits to the
        workspace never change it.
      </p>

      <div
        v-if="workspacesStore.active.length > 0"
        class="mt-6 flex flex-wrap items-center justify-center gap-2"
      >
        <router-link
          v-for="ws in workspacesStore.active.slice(0, 4)"
          :key="ws.id"
          :to="{ name: 'workspace', params: { id: ws.id } }"
          class="aureon-btn-secondary px-3 py-1.5 text-xs"
        >
          <AppIcon :name="ws.icon" class="h-3.5 w-3.5 text-[var(--aureon-accent-ink)]" />
          Open {{ ws.name }}
        </router-link>
      </div>
      <router-link
        v-else
        :to="{ name: 'workspaces' }"
        class="aureon-btn-primary mt-6 px-4 py-2 text-sm"
      >
        Go to Workspaces
      </router-link>
    </section>

    <template v-else-if="allSessions.length > 0">
      <!-- Search and filter controls -->
      <section class="aureon-toolbar">
        <div class="relative min-w-[220px] flex-1 max-w-xs">
          <span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">
            <AppIcon name="search" class="h-4 w-4" />
          </span>
          <input
            v-model="query"
            data-testid="session-search"
            type="search"
            placeholder="Search sessions by name or description"
            class="aureon-input w-full py-1.5 pl-9 pr-3 text-sm"
          />
        </div>

        <button
          type="button"
          data-testid="sessions-pinned-filter"
          :aria-pressed="pinnedOnly ? 'true' : 'false'"
          class="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors"
          :class="
            pinnedOnly
              ? 'border-amber-400/50 bg-amber-400/14 text-amber-300'
              : 'border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] text-slate-400 hover:border-[var(--aureon-border-strong)] hover:text-slate-100'
          "
          @click="pinnedOnly = !pinnedOnly"
        >
          ★ Pinned
        </button>

        <!-- Workspace filter chips when sessions span multiple workspaces -->
        <div
          v-if="workspacesWithSessions.length > 1"
          data-testid="sessions-workspace-filters"
          class="flex flex-wrap items-center gap-1.5 pl-1"
        >
          <button
            type="button"
            data-testid="sessions-filter-all"
            class="rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
            :class="
              workspaceFilter === 'all'
                ? 'border-[var(--aureon-accent)]/50 bg-[var(--aureon-accent-soft)] text-[var(--aureon-accent-ink)]'
                : 'border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] text-slate-400 hover:border-[var(--aureon-border-strong)] hover:text-slate-100'
            "
            @click="workspaceFilter = 'all'"
          >
            All <span class="tabular-nums">({{ allSessions.length }})</span>
          </button>
          <button
            v-for="ws in workspacesWithSessions"
            :key="ws.id"
            type="button"
            :data-testid="`sessions-filter-workspace-${ws.id}`"
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
            :class="
              workspaceFilter === ws.id
                ? 'border-[var(--aureon-accent)]/50 bg-[var(--aureon-accent-soft)] text-[var(--aureon-accent-ink)]'
                : 'border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] text-slate-400 hover:border-[var(--aureon-border-strong)] hover:text-slate-100'
            "
            @click="workspaceFilter = workspaceFilter === ws.id ? 'all' : ws.id"
          >
            <AppIcon :name="ws.icon" class="h-3.5 w-3.5" />
            <span>{{ ws.name }}</span>
            <span class="tabular-nums text-slate-500">{{ ws.count }}</span>
          </button>
        </div>
      </section>

      <!-- No sessions match current filters -->
      <p
        v-if="groups.length === 0"
        data-testid="sessions-no-match"
        class="aureon-card px-5 py-8 text-center text-sm text-slate-400"
      >
        No session matches your filters.
        <button
          v-if="filterActive"
          type="button"
          data-testid="sessions-clear-filters"
          class="ml-1 font-medium text-sky-400 hover:underline"
          @click="clearFilters"
        >
          Clear filters
        </button>
      </p>

      <!-- Grouped by Workspace -->
      <div v-else data-testid="sessions-groups" class="space-y-8">
        <section
          v-for="group in groups"
          :key="group.workspaceId"
          data-testid="session-workspace-group"
          :data-workspace-id="group.workspaceId"
          :data-workspace-name="group.workspaceName"
          class="space-y-3"
        >
          <header class="flex items-center gap-3">
            <span
              class="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
              :style="chipStyle(group.icon, group.accent)"
            >
              <AppIcon :name="group.icon" class="h-4 w-4" />
            </span>
            <div class="flex items-center gap-2">
              <router-link
                v-if="group.workspaceExists"
                :to="{ name: 'workspace', params: { id: group.workspaceId } }"
                data-testid="session-group-workspace-link"
                class="text-[15px] font-semibold tracking-[-0.015em] text-slate-100 transition-colors hover:text-[var(--aureon-accent-ink)]"
              >
                {{ group.workspaceName }}
              </router-link>
              <span v-else class="text-[15px] font-semibold text-slate-200">
                {{ group.workspaceName }}
              </span>

              <span
                v-if="group.archived"
                class="rounded-md bg-[var(--aureon-surface-3)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-400"
              >
                Archived
              </span>
              <span
                class="rounded-full bg-[var(--aureon-surface-2)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-400 ring-1 ring-inset ring-[var(--aureon-border)]"
              >
                {{ sessionCountLabel(group.sessions.length) }}
              </span>
            </div>
            <div class="h-px flex-1 bg-[var(--aureon-border)]"></div>
          </header>

          <div class="space-y-2">
            <SessionCard
              v-for="session in group.sessions"
              :key="session.id"
              :session="session"
              :menu-open="menuFor === session.id"
              @toggle-menu="toggleMenu(session.id)"
              @close-menu="closeMenu"
              @toggle-pin="togglePin(session)"
              @restore="openRestore(session)"
              @rename="openRename(session)"
              @delete="askDelete(session)"
            />
          </div>
        </section>
      </div>
    </template>

    <SessionRenameDialog
      v-if="renameTarget !== null"
      :session-id="renameTarget.id"
      :current-name="renameTarget.name"
      @saved="onRenamed"
      @close="renameTarget = null"
    />

    <ConfirmDialog
      v-if="deleteTarget !== null"
      title="Delete session"
      :message="sessionDeleteMessage(deleteTarget.name)"
      confirm-label="Delete session"
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />

    <RestoreDialog
      v-if="restoreSessionId !== null"
      :session-id="restoreSessionId"
      show-view-session-link
      @close="restoreSessionId = null"
    />
  </div>
</template>
