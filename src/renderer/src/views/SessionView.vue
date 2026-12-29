<script setup lang="ts">
/**
 * Session detail (/sessions/:id). It shows one saved Session: its name, its
 * Workspace, when it was saved and how many items it holds. Below that come
 * the Session's Note (read-only) and its frozen items. Each item says what
 * Restore will do with it. The header has Restore, Pin and a More menu
 * (Rename, Pin, Delete).
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { SessionDetail } from '@shared/types'
import AppIcon from '../components/AppIcon.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import NotesPanel from '../components/NotesPanel.vue'
import RestoreDialog from '../components/RestoreDialog.vue'
import SessionRenameDialog from '../components/SessionRenameDialog.vue'
import { api, describeError } from '../services/api'
import { formatDateTime, formatWhen, itemCountLabel } from '../services/format'
import {
  countSnapshotBreakdown,
  describeSnapshotItem,
  sessionDeleteMessage,
  sortSnapshotItems,
  workspaceBadge
} from '../services/sessionView'
import { useWorkspacesStore } from '../stores/workspaces'
import { cardAccentWash, cardTopBarStyle, chipStyle } from '../ui/workspaceStyle'

const props = defineProps<{ id: string }>()

const route = useRoute()
const router = useRouter()
const workspacesStore = useWorkspacesStore()

const session = ref<SessionDetail | null>(null)
const loadError = ref('')
const actionError = ref('')

const menuOpen = ref(false)
const renaming = ref(false)
const confirmingDelete = ref(false)
const restoring = ref(false)

const workspace = computed(() => {
  if (session.value === null) return null
  return workspacesStore.find(session.value.workspaceId)
})

const badge = computed(() => workspaceBadge(workspace.value))
const workspaceName = computed(() => badge.value.name)
const workspaceIcon = computed(() => badge.value.icon)
const workspaceAccent = computed(() => badge.value.accent)

const sortedItems = computed(() => sortSnapshotItems(session.value?.items ?? []))

const itemViews = computed(() =>
  sortedItems.value.map((item) => ({
    item,
    view: describeSnapshotItem(item)
  }))
)

const breakdown = computed(() => countSnapshotBreakdown(sortedItems.value))

function consumeRestoreQuery(): void {
  if (
    route.query.restore === '1' &&
    session.value !== null &&
    session.value.id === props.id
  ) {
    restoring.value = true
    void router.replace({ name: 'session', params: { id: props.id } })
  }
}

async function load(): Promise<void> {
  loadError.value = ''
  actionError.value = ''
  try {
    await workspacesStore.reload()
    session.value = await api.sessions.get(props.id)
    consumeRestoreQuery()
  } catch (error) {
    session.value = null
    loadError.value = describeError(error)
  }
}

function toggleMenu(): void {
  menuOpen.value = !menuOpen.value
}

function closeMenu(): void {
  menuOpen.value = false
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') menuOpen.value = false
}

async function togglePin(): Promise<void> {
  if (session.value === null) return
  menuOpen.value = false
  actionError.value = ''
  try {
    const updated = await api.sessions.pin(session.value.id, !session.value.pinned)
    session.value = { ...session.value, pinned: updated.pinned }
  } catch (error) {
    actionError.value = describeError(error)
  }
}

function openRename(): void {
  menuOpen.value = false
  renaming.value = true
}

function onRenamed(updated: { name: string }): void {
  renaming.value = false
  if (session.value !== null) {
    session.value = { ...session.value, name: updated.name }
  }
}

function askDelete(): void {
  menuOpen.value = false
  confirmingDelete.value = true
}

async function confirmDelete(): Promise<void> {
  const target = session.value
  confirmingDelete.value = false
  if (target === null) return
  actionError.value = ''
  try {
    await api.sessions.delete(target.id)
    await router.push({ name: 'sessions' })
  } catch (error) {
    actionError.value = describeError(error)
  }
}

function onRestoreClick(): void {
  if (session.value === null) return
  restoring.value = true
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

watch(
  () => route.query.restore,
  () => {
    consumeRestoreQuery()
  }
)

watch(
  () => props.id,
  () => {
    menuOpen.value = false
    renaming.value = false
    confirmingDelete.value = false
    restoring.value = false
    void load()
  }
)
</script>

<template>
  <div class="space-y-6" data-testid="session-view">
    <div class="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-400">
      <router-link
        :to="{ name: 'sessions' }"
        data-testid="session-back-sessions"
        class="inline-flex items-center gap-1 transition-colors hover:text-slate-100"
      >
        ← Sessions
      </router-link>
      <template v-if="workspace !== null">
        <span class="text-slate-600">/</span>
        <router-link
          :to="{ name: 'workspace', params: { id: workspace.id } }"
          data-testid="session-workspace-link"
          class="inline-flex items-center gap-1.5 transition-colors hover:text-[var(--aureon-accent-ink)]"
        >
          <AppIcon :name="workspaceIcon" class="h-3.5 w-3.5" />
          {{ workspace.name }}
        </router-link>
      </template>
    </div>

    <p
      v-if="loadError"
      data-testid="session-error"
      class="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
    >
      {{ loadError }}
    </p>

    <p
      v-if="actionError"
      data-testid="session-action-error"
      class="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
    >
      {{ actionError }}
    </p>

    <template v-if="session !== null">
      <!-- Hero Header -->
      <header class="aureon-hero-card p-6">
        <span
          class="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
          :style="cardTopBarStyle(workspaceAccent)"
          aria-hidden="true"
        ></span>
        <div
          class="pointer-events-none absolute inset-0"
          :style="cardAccentWash(workspaceAccent)"
          aria-hidden="true"
        ></div>

        <div class="relative flex flex-wrap items-start justify-between gap-4">
          <div class="flex min-w-0 items-start gap-4">
            <span
              class="mt-0.5 grid h-[52px] w-[52px] shrink-0 place-items-center rounded-2xl"
              :style="chipStyle(workspaceIcon, workspaceAccent)"
            >
              <AppIcon :name="workspaceIcon" class="h-6 w-6" />
            </span>

            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2.5">
                <h1
                  data-testid="session-title"
                  class="text-2xl font-semibold tracking-[-0.03em] text-slate-100"
                >
                  {{ session.name }}
                </h1>

                <span
                  v-if="session.pinned"
                  data-testid="session-pinned-badge"
                  class="inline-flex items-center gap-1 rounded-full bg-amber-400/14 px-2.5 py-0.5 text-[11px] font-medium text-amber-300 ring-1 ring-inset ring-amber-400/30"
                >
                  ★ Pinned
                </span>
              </div>

              <p data-testid="session-meta" class="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs tabular-nums text-slate-400">
                <span class="font-medium text-slate-200">{{ workspaceName }}</span>
                <span class="text-slate-600">·</span>
                <span>
                  Saved {{ formatDateTime(session.createdAt) }} ({{ formatWhen(session.createdAt) }})
                </span>
                <span class="text-slate-600">·</span>
                <span>{{ itemCountLabel(session.items.length) }}</span>
              </p>

              <p
                v-if="session.description"
                data-testid="session-description"
                class="mt-2 max-w-2xl text-sm leading-relaxed text-slate-300"
              >
                {{ session.description }}
              </p>
            </div>
          </div>

          <!-- Actions: Restore, Pin, More menu -->
          <div class="relative flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-testid="session-restore-button"
              class="aureon-btn-primary px-4 py-2 text-sm"
              @click="onRestoreClick"
            >
              <AppIcon name="play" class="h-4 w-4" />
              Restore
            </button>

            <button
              type="button"
              data-testid="session-pin-button"
              :aria-pressed="session.pinned ? 'true' : 'false'"
              :title="session.pinned ? 'Unpin session' : 'Pin session'"
              class="rounded-lg border px-3 py-2 text-xs font-medium transition-colors"
              :class="
                session.pinned
                  ? 'border-amber-400/50 bg-amber-400/14 text-amber-300'
                  : 'border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-2)] text-slate-300 hover:bg-[var(--aureon-surface-3)] hover:text-slate-100'
              "
              @click="togglePin"
            >
              {{ session.pinned ? '★ Pinned' : '☆ Pin' }}
            </button>

            <button
              type="button"
              data-testid="session-more-button"
              aria-haspopup="menu"
              :aria-expanded="menuOpen ? 'true' : 'false'"
              title="More actions"
              class="aureon-btn-secondary p-2 text-slate-300"
              @click.stop="toggleMenu"
            >
              <AppIcon name="more" class="h-4.5 w-4.5" />
            </button>

            <!-- More menu -->
            <Transition name="menu">
              <div
                v-if="menuOpen"
                data-testid="session-more-menu"
                role="menu"
                class="aureon-popover absolute right-0 top-12 z-40 w-44 p-1.5"
                @click.stop
              >
                <button
                  type="button"
                  role="menuitem"
                  data-testid="session-menu-rename"
                  class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-3)]"
                  @click="openRename"
                >
                  Rename
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="session-menu-pin"
                  class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-3)]"
                  @click="togglePin"
                >
                  {{ session.pinned ? 'Unpin' : 'Pin' }}
                </button>
                <div class="my-1 border-t border-[var(--aureon-border)]"></div>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="session-menu-delete"
                  class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-red-400 transition-colors hover:bg-red-500/12"
                  @click="askDelete"
                >
                  Delete
                </button>
              </div>
            </Transition>
          </div>
        </div>
      </header>

      <!-- Frozen snapshot reassurance bar -->
      <div
        class="flex items-center gap-2.5 rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-1)]/70 px-3.5 py-2.5 text-xs text-slate-400"
      >
        <AppIcon name="lock" class="h-3.5 w-3.5 shrink-0 text-[var(--aureon-accent-ink)]" />
        <span>
          This session is frozen. Later changes to {{ workspaceName }} never edit or remove the
          items and note saved here.
        </span>
      </div>

      <!-- Main body: Session Note + Frozen items -->
      <div class="grid gap-6 lg:grid-cols-12">
        <!-- Session's Note (read-only) -->
        <div data-testid="session-note-section" class="lg:col-span-5">
          <NotesPanel :note="session.note" readonly />
        </div>

        <!-- Frozen item list & capabilities -->
        <section
          data-testid="session-items-section"
          class="aureon-card space-y-4 p-5 lg:col-span-7"
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 class="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                Frozen items
              </h2>
              <p class="mt-0.5 text-xs text-slate-400">
                What this session saved, and what Restore will do with each item.
              </p>
            </div>

            <div v-if="breakdown.total > 0" class="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
              <span
                v-if="breakdown.reopens > 0"
                class="rounded-full bg-emerald-500/12 px-2 py-0.5 font-medium text-emerald-300 ring-1 ring-inset ring-emerald-500/25"
              >
                {{ breakdown.reopens }} reopens
              </span>
              <span
                v-if="breakdown.approvedCommands > 0"
                class="rounded-full bg-sky-500/12 px-2 py-0.5 font-medium text-sky-300 ring-1 ring-inset ring-sky-500/25"
              >
                {{ breakdown.approvedCommands }} approved
              </span>
              <span
                v-if="breakdown.unapprovedCommands > 0"
                class="rounded-full bg-amber-400/12 px-2 py-0.5 font-medium text-amber-300 ring-1 ring-inset ring-amber-400/25"
              >
                {{ breakdown.unapprovedCommands }} will ask
              </span>
              <span
                v-if="breakdown.disabled > 0"
                class="rounded-full bg-[var(--aureon-surface-3)] px-2 py-0.5 font-medium text-slate-400"
              >
                {{ breakdown.disabled }} disabled
              </span>
            </div>
          </div>

          <p
            v-if="itemViews.length === 0"
            data-testid="session-items-empty"
            class="rounded-lg border border-dashed border-[var(--aureon-border-strong)] px-4 py-8 text-center text-sm text-slate-500"
          >
            This session was saved with no items in the workspace.
          </p>

          <ul v-else data-testid="session-items-list" class="space-y-2">
            <li
              v-for="entry in itemViews"
              :key="entry.item.itemId"
              data-testid="session-item-row"
              :data-item-id="entry.item.itemId"
              :data-item-type="entry.item.itemType"
              :data-item-name="entry.item.name"
              :data-enabled="entry.item.enabled ? 'true' : 'false'"
              class="rounded-xl border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] px-3.5 py-2.5"
              :class="entry.item.enabled ? '' : 'opacity-65'"
            >
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="flex min-w-0 flex-1 items-start gap-3">
                  <span
                    class="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-md bg-[var(--aureon-surface-2)] text-slate-300 ring-1 ring-inset ring-[var(--aureon-border)]"
                  >
                    <AppIcon :name="entry.view.typeIcon" class="h-4 w-4" />
                  </span>

                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span
                        data-testid="session-item-name"
                        class="truncate text-sm font-medium text-slate-100"
                      >
                        {{ entry.item.name }}
                      </span>
                      <span
                        data-testid="session-item-kind"
                        class="rounded-md bg-[var(--aureon-surface-2)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-400"
                      >
                        {{ entry.view.typeLabel }}
                      </span>
                      <span
                        v-if="!entry.item.enabled"
                        class="rounded-md bg-[var(--aureon-surface-2)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500"
                      >
                        Disabled
                      </span>
                    </div>

                    <p
                      data-testid="session-item-summary"
                      :title="entry.view.summary"
                      class="mt-1 break-all font-mono text-xs text-slate-400"
                    >
                      {{ entry.view.summary }}
                    </p>
                  </div>
                </div>

                <!-- Capability badge -->
                <span
                  data-testid="session-item-capability"
                  class="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset"
                  :class="
                    entry.view.capabilityTone === 'ready'
                      ? 'bg-emerald-500/12 text-emerald-300 ring-emerald-500/25'
                      : entry.view.capabilityTone === 'ask'
                        ? 'bg-amber-400/12 text-amber-300 ring-amber-400/25'
                        : 'bg-[var(--aureon-surface-2)] text-slate-400 ring-[var(--aureon-border)]'
                  "
                >
                  {{ entry.view.capability }}
                </span>
              </div>
            </li>
          </ul>
        </section>
      </div>

      <SessionRenameDialog
        v-if="renaming"
        :session-id="session.id"
        :current-name="session.name"
        @saved="onRenamed"
        @close="renaming = false"
      />

      <ConfirmDialog
        v-if="confirmingDelete"
        title="Delete session"
        :message="sessionDeleteMessage(session.name)"
        confirm-label="Delete session"
        @confirm="confirmDelete"
        @cancel="confirmingDelete = false"
      />

      <RestoreDialog
        v-if="restoring"
        :session-id="session.id"
        @close="restoring = false"
      />
    </template>
  </div>
</template>
