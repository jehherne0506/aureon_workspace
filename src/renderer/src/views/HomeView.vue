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
import WorkspaceDialog from '../components/WorkspaceDialog.vue'
import { api, describeError } from '../services/api'
import { excerpt, formatWhen, itemCountLabel, lastOpenedLabel } from '../services/format'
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
const launchingId = ref<string | null>(null)

/** The most recent Session by created_at, with its Note. */
const latest = ref<SessionDetail | null>(null)

const favourites = computed<Workspace[]>(() => store.favourites)
const isEmpty = computed(() => store.loaded && store.all.length === 0)

const latestWorkspaceName = computed(() => {
  if (latest.value === null) return ''
  return store.all.find((workspace) => workspace.id === latest.value?.workspaceId)?.name ?? 'Unknown workspace'
})

const latestExcerpt = computed(() => {
  if (latest.value === null) return ''
  const note = latest.value.note
  const text = note.content.trim() || note.nextAction.trim() || note.currentObjective.trim()
  return excerpt(text)
})

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    await store.reload()
    const sessions = await api.sessions.list({})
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

function openSession(id: string): void {
  void router.push({ name: 'session', params: { id } })
}

async function launch(workspace: Workspace): Promise<void> {
  if (launchingId.value !== null || launchStore.running) return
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
      class="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300"
    >
      {{ error }}
    </p>

    <!-- Empty state: a fresh install has no workspaces yet. -->
    <section
      v-if="isEmpty"
      data-testid="home-empty-state"
      class="rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 px-8 py-14 text-center"
    >
      <span
        class="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-sky-500/10 text-sky-400 ring-1 ring-inset ring-sky-500/30"
      >
        <AppIcon name="spark" class="h-6 w-6" />
      </span>
      <h1 class="mt-5 text-xl font-semibold tracking-tight text-slate-100">
        Create your first workspace
      </h1>
      <p class="mx-auto mt-2 max-w-md text-sm leading-relaxed text-slate-400">
        A workspace groups everything one activity needs: the applications, folders, websites and
        commands you open together. One Launch opens the whole set, and a Note keeps where you left
        off.
      </p>
      <button
        type="button"
        data-testid="home-empty-create"
        class="mt-6 rounded-md bg-sky-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-sky-400"
        @click="creating = true"
      >
        Create a workspace
      </button>
    </section>

    <template v-else-if="store.loaded">
      <header class="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight text-slate-100">Home</h1>
          <p class="mt-1 text-sm text-slate-400">
            Pick up where you left off, or launch a workspace you use often.
          </p>
        </div>
        <button
          type="button"
          data-testid="home-new-workspace"
          class="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:border-slate-600 hover:bg-slate-800"
          @click="creating = true"
        >
          New workspace
        </button>
      </header>

      <!-- (a) Continue working: the most recent Session. -->
      <section class="space-y-3">
        <h2 class="text-xs font-medium uppercase tracking-wider text-slate-500">Continue working</h2>

        <article
          v-if="latest !== null"
          data-testid="continue-card"
          class="rounded-xl border border-slate-800 bg-slate-900/60 p-5"
        >
          <div class="flex flex-wrap items-start justify-between gap-6">
            <div class="min-w-0 flex-1">
              <p class="text-xs text-slate-500">
                {{ latestWorkspaceName }} · saved {{ formatWhen(latest.createdAt) }} ·
                {{ itemCountLabel(latest.items.length) }}
              </p>
              <h3 data-testid="continue-name" class="mt-1 truncate text-lg font-medium text-slate-100">
                {{ latest.name }}
              </h3>
              <p
                v-if="latest.description"
                class="mt-1 text-sm text-slate-400"
              >
                {{ latest.description }}
              </p>
              <p
                v-if="latestExcerpt !== ''"
                data-testid="continue-excerpt"
                class="mt-3 line-clamp-2 max-w-2xl border-l-2 border-slate-700 pl-3 text-sm text-slate-300"
              >
                {{ latestExcerpt }}
              </p>
              <p v-else data-testid="continue-no-note" class="mt-3 text-sm text-slate-500">
                This session has no note.
              </p>
            </div>

            <div class="flex shrink-0 flex-col items-end gap-2">
              <button
                type="button"
                data-testid="continue-restore"
                class="rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400"
                @click="openSession(latest.id)"
              >
                Restore
              </button>
              <router-link
                :to="{ name: 'session', params: { id: latest.id } }"
                class="text-xs text-slate-400 hover:text-slate-200"
              >
                View session
              </router-link>
            </div>
          </div>
        </article>

        <p
          v-else
          data-testid="continue-empty"
          class="rounded-xl border border-slate-800 bg-slate-900/30 px-5 py-4 text-sm text-slate-500"
        >
          No saved sessions yet. Open a workspace and save a session to come back to it later.
        </p>
      </section>

      <!-- (b) Workspace shortcuts: favourite Workspaces. -->
      <section v-if="favourites.length > 0" class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-xs font-medium uppercase tracking-wider text-slate-500">
            Workspace shortcuts
          </h2>
          <router-link
            :to="{ name: 'workspaces' }"
            class="text-xs text-slate-400 hover:text-slate-200"
          >
            All workspaces →
          </router-link>
        </div>

        <div data-testid="home-shortcuts" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <article
            v-for="workspace in favourites"
            :key="workspace.id"
            data-testid="favourite-card"
            :data-workspace-name="workspace.name"
            class="flex flex-col rounded-xl border border-slate-800 bg-slate-900/60 p-4"
          >
            <div class="flex items-center gap-3">
              <span
                class="grid h-10 w-10 shrink-0 place-items-center rounded-lg"
                :style="chipStyle(workspace.icon, workspace.accent)"
              >
                <AppIcon :name="workspace.icon" class="h-5 w-5" />
              </span>
              <h3 class="min-w-0 flex-1 truncate text-sm font-medium text-slate-100">
                {{ workspace.name }}
              </h3>
            </div>

            <p v-if="workspace.description" class="mt-2 line-clamp-2 text-xs text-slate-400">
              {{ workspace.description }}
            </p>

            <p class="mt-2 text-xs text-slate-500">{{ lastOpenedLabel(workspace.lastOpenedAt) }}</p>

            <div class="mt-4 flex items-center gap-2">
              <button
                type="button"
                data-testid="favourite-launch"
                :disabled="launchingId !== null"
                class="rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                @click="launch(workspace)"
              >
                {{ launchingId === workspace.id ? 'Launching…' : 'Launch' }}
              </button>
              <router-link
                :to="{ name: 'workspace', params: { id: workspace.id } }"
                class="rounded-md px-2 py-1.5 text-sm text-slate-400 hover:bg-slate-800 hover:text-slate-200"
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
  </div>
</template>
