<script setup lang="ts">
/**
 * The app frame: a grounded sidebar with the Aureon mark and four primary
 * destinations, and the main scroll region showing the active screen.
 * Collapsing the sidebar persists as the sidebarCollapsed preference.
 */
import { computed, onBeforeUnmount, onErrorCaptured, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { APP_NAME } from '@shared/constants'
import { api } from '../services/api'
import { useLaunchStore } from '../stores/launch'
import { usePreferencesStore } from '../stores/preferences'
import AppIcon from './AppIcon.vue'
import logoUrl from '../assets/logo.webp'
import LaunchApprovalWatcher from './LaunchApprovalWatcher.vue'

const prefs = usePreferencesStore()
const launch = useLaunchStore()
const route = useRoute()
const router = useRouter()

const renderError = ref('')

const shortcutParts = computed(() =>
  prefs.globalShortcut.replace(/Control/g, 'Ctrl').split('+').map((part) => part.trim())
)

/** Stops the launch:progress / launch:result and app:navigate subscriptions on unmount. */
let stopLaunchEvents: (() => void) | null = null
let stopNavigateEvents: (() => void) | null = null

interface NavItem {
  name: 'home' | 'workspaces' | 'sessions' | 'settings'
  label: string
  icon: string
  prefix: string
}

const NAV: NavItem[] = [
  { name: 'home', label: 'Home', icon: 'home', prefix: '/' },
  { name: 'workspaces', label: 'Workspaces', icon: 'workspaces', prefix: '/workspaces' },
  { name: 'sessions', label: 'Sessions', icon: 'clock', prefix: '/sessions' },
  { name: 'settings', label: 'Settings', icon: 'settings', prefix: '/settings' }
]

function isActive(item: NavItem): boolean {
  if (item.prefix === '/') return route.path === '/'
  return route.path === item.prefix || route.path.startsWith(`${item.prefix}/`)
}

function toggleSidebar(): void {
  void prefs.set('sidebarCollapsed', !prefs.sidebarCollapsed)
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (isEditableTarget(event.target)) return
  const index = Number(event.key) - 1
  const target = NAV[index]
  if (target !== undefined) {
    event.preventDefault()
    void router.push({ name: target.name })
  }
}

function reloadApp(): void {
  renderError.value = ''
  window.location.reload()
}

onErrorCaptured((err) => {
  renderError.value = err instanceof Error ? err.message : 'An unexpected screen error occurred.'
  return false
})

onMounted(() => {
  void prefs.load().then(() => {
    // Honour the user's chosen landing screen on first load without hijacking
    // explicit navigation or deep links.
    if (route.path === '/' && prefs.landingScreen === 'workspaces') {
      void router.replace({ name: 'workspaces' })
    }
  })
  // Every Launch, from any screen, feeds the launch store the panel reads.
  stopLaunchEvents = launch.attach()
  // Tray and Quick Launcher can ask the main window to jump to a route.
  stopNavigateEvents = api.events.onAppNavigate(({ path }) => {
    void router.push(path)
  })
  window.addEventListener('keydown', onGlobalKeydown)
})

onBeforeUnmount(() => {
  stopLaunchEvents?.()
  stopLaunchEvents = null
  stopNavigateEvents?.()
  stopNavigateEvents = null
  window.removeEventListener('keydown', onGlobalKeydown)
})
</script>

<template>
  <div class="flex h-full min-h-0 bg-[var(--aureon-bg)] text-[var(--aureon-fg)]">
    <aside
      data-testid="sidebar"
      :data-collapsed="prefs.sidebarCollapsed ? 'true' : 'false'"
      class="flex shrink-0 flex-col border-r border-[var(--aureon-border)] bg-[var(--aureon-surface-0)] transition-[width] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
      :class="prefs.sidebarCollapsed ? 'w-[68px]' : 'w-60'"
    >
      <!-- Brand lockup -->
      <div
        class="flex items-center gap-3 border-b border-[var(--aureon-border)] px-4 py-4"
        :class="prefs.sidebarCollapsed ? 'justify-center px-0' : ''"
      >
        <img
          data-testid="brand-logo"
          :src="logoUrl"
          alt=""
          class="h-9 w-9 shrink-0 object-contain drop-shadow-[0_2px_10px_rgba(123,147,201,0.35)]"
        />
        <div v-if="!prefs.sidebarCollapsed" class="min-w-0">
          <span class="block truncate text-[15.5px] font-semibold tracking-[-0.025em] text-slate-100">
            {{ APP_NAME }}
          </span>
          <span class="block truncate text-[10.5px] font-medium tracking-[0.02em] text-slate-500">
            Workspace Studio
          </span>
        </div>
      </div>

      <!-- Primary navigation -->
      <nav class="flex-1 space-y-1 px-3 py-4" aria-label="Main">
        <router-link
          v-for="(item, index) in NAV"
          :key="item.name"
          :to="{ name: item.name }"
          :data-testid="`nav-${item.name}`"
          :title="prefs.sidebarCollapsed ? `${item.label} (Alt+${index + 1})` : `Alt+${index + 1}`"
          class="group relative flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-all duration-150"
          :class="[
            isActive(item)
              ? 'bg-[var(--aureon-accent-soft)] text-slate-100 ring-1 ring-inset ring-[var(--aureon-accent)]/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
              : 'text-slate-400 hover:bg-[var(--aureon-surface-2)]/75 hover:text-slate-100',
            prefs.sidebarCollapsed ? 'justify-center px-0' : ''
          ]"
        >
          <!-- Active left accent indicator -->
          <span
            v-if="isActive(item)"
            class="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[var(--aureon-accent)] shadow-[0_0_8px_var(--aureon-accent-glow)]"
            aria-hidden="true"
          ></span>

          <AppIcon
            :name="item.icon"
            class="h-[18px] w-[18px] shrink-0 transition-colors"
            :class="isActive(item) ? 'text-[var(--aureon-accent-ink)]' : 'text-slate-400 group-hover:text-slate-200'"
          />
          <span v-if="!prefs.sidebarCollapsed" class="truncate">{{ item.label }}</span>
          <span
            v-if="!prefs.sidebarCollapsed"
            class="ml-auto font-mono text-[10px] text-slate-500 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
          >
            Alt+{{ index + 1 }}
          </span>
        </router-link>
      </nav>

      <!-- Quick Launcher hint card -->
      <div
        v-if="!prefs.sidebarCollapsed"
        class="mx-3 mb-3 rounded-xl border border-[var(--aureon-border)] bg-[var(--aureon-surface-1)]/90 px-3 py-2.5 shadow-[var(--aureon-highlight)]"
      >
        <div class="flex items-center gap-2 text-[11px] font-medium text-slate-400">
          <AppIcon name="search" class="h-3.5 w-3.5 text-[var(--aureon-accent-ink)]" />
          <span>Quick Launcher</span>
        </div>
        <div class="mt-2 flex flex-wrap items-center gap-1">
          <template v-for="(part, idx) in shortcutParts" :key="`${part}-${idx}`">
            <span v-if="idx > 0" class="text-[10px] text-slate-500">+</span>
            <kbd class="aureon-kbd font-mono">{{ part }}</kbd>
          </template>
        </div>
      </div>

      <!-- Collapse footer -->
      <div class="border-t border-[var(--aureon-border)] p-3">
        <button
          type="button"
          data-testid="sidebar-toggle"
          :title="prefs.sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          class="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-slate-400 transition-colors duration-150 hover:bg-[var(--aureon-surface-2)]/80 hover:text-slate-100"
          :class="prefs.sidebarCollapsed ? 'justify-center px-0' : ''"
          @click="toggleSidebar"
        >
          <AppIcon
            :name="prefs.sidebarCollapsed ? 'chevron-right' : 'chevron-left'"
            class="h-4 w-4 shrink-0"
          />
          <span v-if="!prefs.sidebarCollapsed">Collapse</span>
        </button>
      </div>
    </aside>

    <main class="aureon-canvas min-w-0 flex-1 overflow-auto">
      <div
        class="mx-auto w-full max-w-6xl"
        style="padding: var(--aureon-page-py) var(--aureon-page-px)"
      >
        <div
          v-if="renderError"
          data-testid="app-error-banner"
          class="mb-6 flex items-center justify-between gap-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
        >
          <span>Something went wrong: {{ renderError }}</span>
          <button
            type="button"
            class="shrink-0 rounded-md border border-red-500/40 px-3 py-1 text-xs font-medium text-red-200 hover:bg-red-500/15"
            @click="reloadApp"
          >
            Reload screen
          </button>
        </div>

        <router-view v-slot="{ Component }">
          <Transition name="page" mode="out-in">
            <component :is="Component" />
          </Transition>
        </router-view>
      </div>
    </main>

    <!-- Any Launch, from any screen, asks before an unapproved Command runs. -->
    <LaunchApprovalWatcher />
  </div>
</template>
