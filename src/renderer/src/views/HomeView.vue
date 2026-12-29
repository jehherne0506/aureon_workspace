<script setup lang="ts">
/**
 * Home: the three things ADR 0007 keeps — Continue working (the most recent
 * Session), Workspace shortcuts (favourite Workspaces) and the empty state
 * for a fresh install. No statistics, no activity list, no quick actions.
 */
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { SessionDetail, SessionSummary, Workspace } from '@shared/types'
import logoUrl from '../assets/logo.webp'
import AppIcon from '../components/AppIcon.vue'
import NotesPanel from '../components/NotesPanel.vue'
import RestoreDialog from '../components/RestoreDialog.vue'
import WorkspaceDialog from '../components/WorkspaceDialog.vue'
import { api, describeError } from '../services/api'
import { formatWhen, itemCountLabel, lastOpenedLabel } from '../services/format'
import { preferredLaunchMode } from '../services/launchView'
import { useLaunchStore } from '../stores/launch'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspacesStore } from '../stores/workspaces'
import { cardAccentWash, cardTopBarStyle, chipStyle } from '../ui/workspaceStyle'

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
      class="aureon-hero-card px-8 py-16 text-center"
    >
      <div class="mx-auto grid h-24 w-24 place-items-center rounded-3xl border border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-2)]/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_18px_40px_-14px_var(--aureon-accent-glow)]">
        <img
          :src="logoUrl"
          alt=""
          class="h-14 w-14 object-contain drop-shadow-[0_6px_18px_rgba(123,147,201,0.35)]"
        />
      </div>
      <p class="mt-6 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--aureon-accent-ink)]">
        Welcome to Aureon
      </p>
      <h1 class="mt-2 text-[30px] font-semibold tracking-[-0.035em] text-slate-100">
        Create your first workspace
      </h1>
      <p class="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-slate-400">
        A workspace groups everything one activity needs: the applications, folders, websites and
        commands you open together. One Launch opens the whole set, and a Note keeps where you left
        off.
      </p>

      <div class="mx-auto mt-8 grid max-w-xl gap-3 text-left sm:grid-cols-3">
        <div class="rounded-xl border border-[var(--aureon-border)] bg-[var(--aureon-surface-0)]/70 p-3.5 shadow-[var(--aureon-highlight)]">
          <span class="grid h-8 w-8 place-items-center rounded-lg bg-[var(--aureon-accent-soft)] text-[var(--aureon-accent-ink)]">
            <AppIcon name="workspaces" class="h-4 w-4" />
          </span>
          <p class="mt-2.5 text-xs font-semibold text-slate-100">Organise</p>
          <p class="mt-0.5 text-[11px] leading-relaxed text-slate-400">Group apps, folders, sites and scripts per task.</p>
        </div>
        <div class="rounded-xl border border-[var(--aureon-border)] bg-[var(--aureon-surface-0)]/70 p-3.5 shadow-[var(--aureon-highlight)]">
          <span class="grid h-8 w-8 place-items-center rounded-lg bg-[var(--aureon-accent-soft)] text-[var(--aureon-accent-ink)]">
            <AppIcon name="play" class="h-4 w-4" />
          </span>
          <p class="mt-2.5 text-xs font-semibold text-slate-100">Launch</p>
          <p class="mt-0.5 text-[11px] leading-relaxed text-slate-400">Start everything in sequence or together in one click.</p>
        </div>
        <div class="rounded-xl border border-[var(--aureon-border)] bg-[var(--aureon-surface-0)]/70 p-3.5 shadow-[var(--aureon-highlight)]">
          <span class="grid h-8 w-8 place-items-center rounded-lg bg-[var(--aureon-accent-soft)] text-[var(--aureon-accent-ink)]">
            <AppIcon name="bookmark" class="h-4 w-4" />
          </span>
          <p class="mt-2.5 text-xs font-semibold text-slate-100">Snapshot</p>
          <p class="mt-0.5 text-[11px] leading-relaxed text-slate-400">Freeze your items and note into a restorable session.</p>
        </div>
      </div>

      <button
        type="button"
        data-testid="home-empty-create"
        class="aureon-btn-primary mt-9 px-5 py-2.5 text-sm"
        @click="creating = true"
      >
        <AppIcon name="plus" class="h-4 w-4" />
        Create a workspace
      </button>
    </section>

    <template v-else-if="store.loaded">
      <header class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--aureon-accent-ink)]">
            Workspace Studio
          </p>
          <h1 class="mt-1 text-[30px] font-semibold leading-tight tracking-[-0.035em] text-slate-100">
            Home
          </h1>
          <p class="mt-1 text-sm text-slate-400">
            Pick up where you left off, or launch a workspace you use often.
          </p>
        </div>
        <button
          type="button"
          data-testid="home-new-workspace"
          class="aureon-btn-primary px-4 py-2 text-sm"
          @click="creating = true"
        >
          <AppIcon name="plus" class="h-4 w-4" />
          New workspace
        </button>
      </header>

      <!-- (a) Continue working: the most recent Session. -->
      <section class="space-y-3">
        <div class="flex items-center gap-3">
          <h2 class="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">
            Continue working
          </h2>
          <div class="h-px flex-1 bg-[var(--aureon-border)]"></div>
        </div>

        <article
          v-if="latest !== null"
          data-testid="continue-card"
          class="aureon-hero-card p-6 sm:p-7"
        >
          <div class="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span class="inline-flex items-center gap-1.5 rounded-full bg-[var(--aureon-accent-soft)] px-2.5 py-0.5 font-medium text-[var(--aureon-accent-ink)] ring-1 ring-inset ring-[var(--aureon-accent)]/25">
                  {{ latestWorkspaceName }}
                </span>
                <span class="tabular-nums">saved {{ formatWhen(latest.createdAt) }}</span>
                <span class="text-slate-600">·</span>
                <span class="tabular-nums">{{ itemCountLabel(latest.items.length) }}</span>
              </div>
              <h3
                data-testid="continue-name"
                class="mt-3 truncate text-2xl font-semibold tracking-[-0.025em] text-slate-100"
              >
                {{ latest.name }}
              </h3>
              <p
                v-if="latest.description"
                class="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-400"
              >
                {{ latest.description }}
              </p>
              <div class="mt-5">
                <NotesPanel :note="latest.note" readonly />
              </div>
            </div>

            <div class="flex shrink-0 flex-row items-center gap-2.5 lg:flex-col lg:items-stretch lg:min-w-[148px]">
              <button
                type="button"
                data-testid="continue-restore"
                class="aureon-btn-primary px-4 py-2.5 text-sm"
                @click="openRestore(latest.id)"
              >
                <AppIcon name="play" class="h-4 w-4" />
                Restore
              </button>
              <router-link
                :to="{ name: 'session', params: { id: latest.id } }"
                class="aureon-btn-secondary px-4 py-2 text-xs"
              >
                View session →
              </router-link>
            </div>
          </div>
        </article>

        <p
          v-else
          data-testid="continue-empty"
          class="aureon-card px-5 py-5 text-sm text-slate-400"
        >
          No saved sessions yet. Open a workspace and save a session to come back to it later.
        </p>
      </section>

      <!-- (b) Workspace shortcuts: favourite Workspaces. -->
      <section v-if="favourites.length > 0" class="space-y-3">
        <div class="flex items-center justify-between gap-4">
          <div class="flex min-w-0 flex-1 items-center gap-3">
            <h2 class="shrink-0 text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-500">
              Workspace shortcuts
            </h2>
            <div class="h-px flex-1 bg-[var(--aureon-border)]"></div>
          </div>
          <router-link
            :to="{ name: 'workspaces' }"
            class="shrink-0 text-xs font-medium text-slate-400 transition-colors hover:text-[var(--aureon-accent-ink)]"
          >
            All workspaces →
          </router-link>
        </div>

        <div data-testid="home-shortcuts" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <article
            v-for="workspace in favourites"
            :key="workspace.id"
            data-testid="favourite-card"
            :data-workspace-name="workspace.name"
            class="aureon-card-interactive relative flex flex-col overflow-hidden"
          >
            <!-- Top accent bar + soft corner radial wash -->
            <span
              class="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
              :style="cardTopBarStyle(workspace.accent)"
              aria-hidden="true"
            ></span>
            <div
              class="pointer-events-none absolute inset-0"
              :style="cardAccentWash(workspace.accent)"
              aria-hidden="true"
            ></div>

            <div class="relative flex flex-1 flex-col p-4 pb-3.5">
              <div class="flex items-center gap-3.5">
                <span
                  class="grid h-11 w-11 shrink-0 place-items-center rounded-xl"
                  :style="chipStyle(workspace.icon, workspace.accent)"
                >
                  <AppIcon :name="workspace.icon" class="h-5 w-5" />
                </span>
                <div class="min-w-0 flex-1">
                  <h3 class="truncate text-[15px] font-semibold tracking-[-0.015em] text-slate-100">
                    {{ workspace.name }}
                  </h3>
                  <p class="mt-0.5 truncate text-[11px] tabular-nums text-slate-500">
                    {{ lastOpenedLabel(workspace.lastOpenedAt) }}
                  </p>
                </div>
                <span class="shrink-0 text-sm text-[var(--aureon-gold)]" title="Favourite">★</span>
              </div>

              <p
                v-if="workspace.description"
                class="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-400"
              >
                {{ workspace.description }}
              </p>
            </div>

            <div class="relative flex items-center justify-between gap-2 border-t border-[var(--aureon-border)] bg-[var(--aureon-surface-0)]/60 px-4 py-2.5">
              <router-link
                :to="{ name: 'workspace', params: { id: workspace.id } }"
                class="aureon-btn-ghost px-2.5 py-1.5 text-xs"
              >
                Open
              </router-link>
              <button
                type="button"
                data-testid="favourite-launch"
                :disabled="launchingId !== null || launchStore.running || !canLaunchWorkspace(workspace.id)"
                :title="launchDisabledTitle(workspace.id)"
                class="aureon-btn-primary px-3.5 py-1.5 text-xs"
                @click="launch(workspace)"
              >
                <AppIcon name="play" class="h-3.5 w-3.5" />
                {{ launchingId === workspace.id ? 'Launching…' : 'Launch' }}
              </button>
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
