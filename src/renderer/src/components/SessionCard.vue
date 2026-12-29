<script setup lang="ts">
/**
 * One Session summary row, shared by SessionsView and WorkspaceView's Sessions
 * tab. Supports opening the detail screen, one-click pinning, and a More menu
 * for Rename, Pin/Unpin, and Delete.
 */
import type { SessionSummary } from '@shared/types'
import { formatDateTime, formatWhen, itemCountLabel } from '../services/format'
import AppIcon from './AppIcon.vue'

defineProps<{
  session: SessionSummary
  menuOpen?: boolean
}>()

const emit = defineEmits<{
  'toggle-menu': []
  'close-menu': []
  'toggle-pin': []
  restore: []
  rename: []
  delete: []
}>()
</script>

<template>
  <article
    data-testid="session-card"
    :data-session-id="session.id"
    :data-session-name="session.name"
    :data-pinned="session.pinned ? 'true' : 'false'"
    class="aureon-card-interactive group relative flex items-start justify-between gap-4 overflow-visible px-4 py-3.5"
    :class="menuOpen ? 'z-30' : ''"
  >
    <!-- Subtle left amber indicator for pinned sessions -->
    <span
      v-if="session.pinned"
      class="absolute inset-y-2.5 left-0 w-[3px] rounded-r-full bg-[var(--aureon-gold)]"
      aria-hidden="true"
    ></span>

    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-center gap-2">
        <router-link
          :to="{ name: 'session', params: { id: session.id } }"
          data-testid="session-card-name"
          class="truncate text-sm font-semibold tracking-[-0.01em] text-slate-100 transition-colors hover:text-[var(--aureon-accent-ink)]"
        >
          {{ session.name }}
        </router-link>

        <span
          v-if="session.pinned"
          data-testid="session-card-pinned"
          class="inline-flex items-center gap-1 rounded-full bg-amber-400/14 px-2 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-inset ring-amber-400/25"
        >
          ★ Pinned
        </span>
      </div>

      <p
        v-if="session.description"
        data-testid="session-card-description"
        class="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-400"
      >
        {{ session.description }}
      </p>

      <p
        data-testid="session-card-meta"
        class="mt-2 flex flex-wrap items-center gap-1.5 text-xs tabular-nums text-slate-500"
      >
        <span :title="formatDateTime(session.createdAt)">
          Saved {{ formatWhen(session.createdAt) }}
        </span>
        <span class="text-slate-600">·</span>
        <span>{{ itemCountLabel(session.itemCount) }}</span>
      </p>
    </div>

    <div class="flex shrink-0 items-center gap-1">
      <button
        type="button"
        data-testid="session-card-restore"
        class="inline-flex items-center gap-1.5 rounded-md bg-[var(--aureon-accent-soft)] px-2.5 py-1.5 text-xs font-semibold text-[var(--aureon-accent-ink)] transition-colors hover:bg-[var(--aureon-accent)] hover:text-[var(--aureon-accent-fg)]"
        @click="emit('restore')"
      >
        <AppIcon name="play" class="h-3 w-3" />
        Restore
      </button>

      <router-link
        :to="{ name: 'session', params: { id: session.id } }"
        data-testid="session-card-open"
        class="rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
      >
        Open
      </router-link>

      <button
        type="button"
        data-testid="session-card-pin"
        :aria-pressed="session.pinned ? 'true' : 'false'"
        :title="session.pinned ? 'Unpin session' : 'Pin session to top'"
        class="rounded-md p-1.5 text-sm transition-colors"
        :class="
          session.pinned
            ? 'text-amber-400 hover:bg-amber-400/12'
            : 'text-slate-500 hover:bg-[var(--aureon-surface-3)] hover:text-amber-300'
        "
        @click="emit('toggle-pin')"
      >
        ★
      </button>

      <button
        type="button"
        data-testid="session-card-menu"
        aria-haspopup="menu"
        :aria-expanded="menuOpen ? 'true' : 'false'"
        title="More actions"
        class="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
        @click.stop="emit('toggle-menu')"
      >
        <AppIcon name="more" class="h-5 w-5" />
      </button>
    </div>

    <!-- Context menu -->
    <Transition name="menu">
      <div
        v-if="menuOpen"
        data-testid="session-card-menu-list"
        role="menu"
        class="aureon-popover absolute right-3 top-12 z-40 w-44 p-1.5"
        @click.stop
      >
        <button
          type="button"
          role="menuitem"
          data-testid="session-card-menu-restore"
          class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm font-medium text-[var(--aureon-accent-ink)] transition-colors hover:bg-[var(--aureon-surface-3)]"
          @click="emit('restore')"
        >
          Restore
        </button>
        <router-link
          :to="{ name: 'session', params: { id: session.id } }"
          role="menuitem"
          data-testid="session-card-menu-open"
          class="block rounded-md px-2.5 py-1.5 text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-3)]"
          @click="emit('close-menu')"
        >
          Open detail
        </router-link>
        <button
          type="button"
          role="menuitem"
          data-testid="session-card-menu-pin"
          class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-3)]"
          @click="emit('toggle-pin')"
        >
          {{ session.pinned ? 'Unpin' : 'Pin' }}
        </button>
        <button
          type="button"
          role="menuitem"
          data-testid="session-card-menu-rename"
          class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-3)]"
          @click="emit('rename')"
        >
          Rename
        </button>
        <div class="my-1 border-t border-[var(--aureon-border)]"></div>
        <button
          type="button"
          role="menuitem"
          data-testid="session-card-menu-delete"
          class="block w-full rounded-md px-2.5 py-1.5 text-left text-sm text-red-400 transition-colors hover:bg-red-500/12"
          @click="emit('delete')"
        >
          Delete
        </button>
      </div>
    </Transition>
  </article>
</template>
