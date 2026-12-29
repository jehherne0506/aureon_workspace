<script setup lang="ts">
/**
 * Home: the three things ADR 0007 keeps — Continue working (the most recent
 * Session), Workspace shortcuts (favourite Workspaces) and the empty state
 * for a fresh install. No statistics, no activity list, no quick actions.
 */
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { SessionDetail, SessionSummary, Workspace } from '@shared/types'
import AppIcon from '../components/AppIcon.vue'
import BrandMark from '../components/BrandMark.vue'
import NotesPanel from '../components/NotesPanel.vue'
import RestoreDialog from '../components/RestoreDialog.vue'
import WorkspaceDialog from '../components/WorkspaceDialog.vue'
import { api, describeError } from '../services/api'
import { formatWhen, itemCountLabel, lastOpenedLabel } from '../services/format'
import { preferredLaunchMode } from '../services/launchView'
import { useLaunchStore } from '../stores/launch'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspacesStore } from '../stores/workspaces'
import { chipStyle } from '../ui/workspaceStyle'

const router = useRouter()
const store = useWorkspacesStore()
const launchStore = useLaunchStore()
const prefs = usePreferencesStore()

const loading = ref(true)
const error = ref('')
const creating = ref(false)
const restoringSessionId = ref<string | null>(null)
const launchingId = ref<string | null>(null)
const totalCounts = ref<Record<string, number>>({})
const enabledCounts = ref<Record<string, number>>({})

/** The most recent Session by created_at, with its Note. */
const latest = ref<SessionDetail | null>(null)

const favourites = computed<Workspace[]>(() => store.favourites)
const isEmpty = computed(() => store.loaded && store.all.length === 0)

const latestWorkspaceName = computed(() => {
  if (latest.value === null) return ''
  return store.all.find((workspace) => workspace.id === latest.value?.workspaceId)?.name ?? 'Unknown workspace'
})

async function loadFavouriteCounts(): Promise<void> {
  const entries = await Promise.all(
    store.favourites.map(async (workspace): Promise<[string, number, number]> => {
      try {
        const detail = await api.workspaces.get(workspace.id)
        const enabled = detail.items.filter((item) => item.enabled).length
        return [workspace.id, detail.items.length, enabled]
      } catch {
        return [workspace.id, 0, 0]
      }
    })
  )
  const nextTotal: Record<string, number> = {}
  const nextEnabled: Record<string, number> = {}
  for (const [id, total, enabled] of entries) {
    nextTotal[id] = total
    nextEnabled[id] = enabled
  }
  totalCounts.value = nextTotal
  enabledCounts.value = nextEnabled
}

function canLaunchWorkspace(id: string): boolean {
  return (enabledCounts.value[id] ?? 0) > 0
}

function launchDisabledTitle(id: string): string | undefined {
  if (totalCounts.value[id] === 0) return 'Add an item to launch this workspace.'
  if (enabledCounts.value[id] === 0) return 'Enable at least one item to launch this workspace.'
  return undefined
}

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    await store.reload()
    const [sessions] = await Promise.all([api.sessions.list({}), loadFavouriteCounts()])
    // The repository returns pinned first; Home wants the newest saved time.
    const mostRecent: SessionSummary | null =
      [...sessions].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null
    latest.value = mostRecent === null ? null : await api.sessions.get(mostRecent.id)
  } catch (loadError) {
    error.value = describeError(loadError)
  } finally {
    loading.value = false
  }
}

async function onCreated(workspace: Workspace): Promise<void> {
  creating.value = false
  store.add(workspace)
  await router.push({ name: 'workspace', params: { id: workspace.id } })
}

function openRestore(id: string): void {
  restoringSessionId.value = id
}

async function launch(workspace: Workspace): Promise<void> {
  if (launchingId.value !== null || launchStore.running || !canLaunchWorkspace(workspace.id)) return
  error.value = ''
  launchingId.value = workspace.id
  try {
    // The launch store keeps the Launch, so the workspace view's panel shows
    // it as soon as the screen opens. The default mode comes from preferences.
    await launchStore.start(workspace.id, preferredLaunchMode(prefs.values.defaultLaunchMode))
    await store.reload()
    await router.push({ name: 'workspace', params: { id: workspace.id } })
  } catch (launchError) {
    error.value = describeError(launchError)
  } finally {
    launchingId.value = null
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div class="space-y-10">
    <p
      v-if="error"
      data-testid="home-error"
      class="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
    >
      {{ error }}
    </p>

    <!-- Empty state: a fresh install has no workspaces yet. -->
    <section
      v-if="isEmpty"
      data-testid="home-empty-state"
      class="aureon-card px-8 py-16 text-center"
    >
      <div class="mx-auto grid h-20 w-20 place-items-center rounded-2xl border border-[var(--aureon-border)] bg-[var(--aureon-surface-2)] shadow-[var(--aureon-highlight)]">
        <BrandMark size="xl" />
      </div>
      <h1 class="mt-6 text-2xl font-semibold tracking-[-0.025em] text-slate-100">
        Create your first workspace
      </h1>
      <p class="mx-auto mt-2.5 max-w-md text-sm leading-relaxed text-slate-400">
        A workspace groups everything one activity needs: the applications, folders, websites and
        commands you open together. One Launch opens the whole set, and a Note keeps where you left
        off.
      </p>

      <div class="mx-auto mt-7 flex max-w-md flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-400">
        <span class="inline-flex items-center gap-1.5">
          <AppIcon name="workspaces" class="h-3.5 w-3.5 text-[var(--aureon-accent-ink)]" />
          Organise
        </span>
        <span class="inline-flex items-center gap-1.5">
          <AppIcon name="play" class="h-3.5 w-3.5 text-[var(--aureon-accent-ink)]" />
          Launch
        </span>
        <span class="inline-flex items-center gap-1.5">
          <AppIcon name="bookmark" class="h-3.5 w-3.5 text-[var(--aureon-accent-ink)]" />
          Snapshot
        </span>
      </div>

      <button
        type="button"
        data-testid="home-empty-create"
        class="aureon-btn-primary mt-8 px-4 py-2 text-sm"
        @click="creating = true"
      >
        <AppIcon name="plus" class="h-4 w-4" />
        Create a workspace
      </button>
    </section>

    <template v-else-if="store.loaded">
      <header class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-[26px] font-semibold tracking-[-0.03em] text-slate-100">Home</h1>
          <p class="mt-1 text-sm text-slate-400">
            Pick up where you left off, or launch a workspace you use often.
          </p>
        </div>
        <button
          type="button"
          data-testid="home-new-workspace"
          class="aureon-btn-secondary px-3.5 py-2 text-sm"
          @click="creating = true"
        >
          <AppIcon name="plus" class="h-4 w-4 text-slate-400" />
          New workspace
        </button>
      </header>

      <!-- (a) Continue working: the most recent Session. -->
      <section class="space-y-3">
        <h2 class="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
          Continue working
        </h2>

        <article
          v-if="latest !== null"
          data-testid="continue-card"
          class="aureon-card relative overflow-hidden p-6"
        >
          <span
            class="absolute inset-y-0 left-0 w-[3px] bg-[var(--aureon-accent)]"
            aria-hidden="true"
          ></span>

          <div class="flex flex-wrap items-start justify-between gap-6">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span class="rounded-md bg-[var(--aureon-surface-2)] px-2 py-0.5 font-medium text-slate-200 ring-1 ring-inset ring-[var(--aureon-border)]">
                  {{ latestWorkspaceName }}
                </span>
                <span class="tabular-nums">saved {{ formatWhen(latest.createdAt) }}</span>
                <span class="text-slate-600">·</span>
                <span class="tabular-nums">{{ itemCountLabel(latest.items.length) }}</span>
              </div>
              <h3
                data-testid="continue-name"
                class="mt-2 truncate text-xl font-semibold tracking-[-0.02em] text-slate-100"
              >
                {{ latest.name }}
              </h3>
              <p
                v-if="latest.description"
                class="mt-1 text-sm leading-relaxed text-slate-400"
              >
                {{ latest.description }}
              </p>
              <div class="mt-4">
                <NotesPanel :note="latest.note" readonly />
              </div>
            </div>

            <div class="flex shrink-0 flex-col items-end gap-2.5">
              <button
                type="button"
                data-testid="continue-restore"
                class="aureon-btn-primary px-4 py-2 text-sm"
                @click="openRestore(latest.id)"
              >
                <AppIcon name="play" class="h-4 w-4" />
                Restore
              </button>
              <router-link
                :to="{ name: 'session', params: { id: latest.id } }"
                class="text-xs font-medium text-slate-400 transition-colors hover:text-slate-100"
              >
                View session →
              </router-link>
            </div>
          </div>
        </article>

        <p
          v-else
          data-testid="continue-empty"
          class="aureon-card px-5 py-4 text-sm text-slate-400"
        >
          No saved sessions yet. Open a workspace and save a session to come back to it later.
        </p>
      </section>

      <!-- (b) Workspace shortcuts: favourite Workspaces. -->
      <section v-if="favourites.length > 0" class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
            Workspace shortcuts
          </h2>
          <router-link
            :to="{ name: 'workspaces' }"
            class="text-xs font-medium text-slate-400 transition-colors hover:text-slate-100"
          >
            All workspaces →
          </router-link>
        </div>

        <div data-testid="home-shortcuts" class="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          <article
            v-for="workspace in favourites"
            :key="workspace.id"
            data-testid="favourite-card"
            :data-workspace-name="workspace.name"
            class="aureon-card-interactive flex flex-col p-4"
          >
            <div class="flex items-center gap-3">
              <span
                class="grid h-10 w-10 shrink-0 place-items-center rounded-lg"
                :style="chipStyle(workspace.icon, workspace.accent)"
              >
                <AppIcon :name="workspace.icon" class="h-5 w-5" />
              </span>
              <h3 class="min-w-0 flex-1 truncate text-sm font-semibold tracking-[-0.01em] text-slate-100">
                {{ workspace.name }}
              </h3>
              <span class="shrink-0 text-xs text-amber-400" title="Favourite">★</span>
            </div>

            <p v-if="workspace.description" class="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-400">
              {{ workspace.description }}
            </p>

            <p class="mt-2.5 text-xs tabular-nums text-slate-500">
              {{ lastOpenedLabel(workspace.lastOpenedAt) }}
            </p>

            <div class="mt-auto flex items-center gap-2 pt-4">
              <button
                type="button"
                data-testid="favourite-launch"
                :disabled="launchingId !== null || launchStore.running || !canLaunchWorkspace(workspace.id)"
                :title="launchDisabledTitle(workspace.id)"
                class="aureon-btn-primary px-3 py-1.5 text-xs"
                @click="launch(workspace)"
              >
                <AppIcon name="play" class="h-3.5 w-3.5" />
                {{ launchingId === workspace.id ? 'Launching…' : 'Launch' }}
              </button>
              <router-link
                :to="{ name: 'workspace', params: { id: workspace.id } }"
                class="rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
              >
                Open
              </router-link>
            </div>
          </article>
        </div>
      </section>

      <p
        v-else-if="store.all.length > 0"
        data-testid="home-no-favourites"
        class="text-sm text-slate-500"
      >
        No shortcuts yet. Favourite a workspace on the Workspaces screen to keep it here.
      </p>
    </template>

    <WorkspaceDialog
      v-if="creating"
      mode="create"
      @saved="onCreated"
      @close="creating = false"
    />

    <RestoreDialog
      v-if="restoringSessionId !== null"
      :session-id="restoringSessionId"
      show-view-session-link
      @close="restoringSessionId = null"
    />
  </div>
</template>
