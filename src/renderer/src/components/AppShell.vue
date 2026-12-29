<script setup lang="ts">
/**
 * The app frame: a sidebar with the name and four places to go, and the main
 * region that shows the current screen. Collapsing the sidebar is saved as
 * the sidebarCollapsed preference.
 */
import { onBeforeUnmount, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { APP_NAME } from '@shared/constants'
import logoUrl from '../assets/logo.webp'
import { api } from '../services/api'
import { useLaunchStore } from '../stores/launch'
import { usePreferencesStore } from '../stores/preferences'
import AppIcon from './AppIcon.vue'
import LaunchApprovalWatcher from './LaunchApprovalWatcher.vue'

const prefs = usePreferencesStore()
const launch = useLaunchStore()
const route = useRoute()
const router = useRouter()

/** Stops the launch:progress / launch:result and app:navigate subscriptions on unmount. */
let stopLaunchEvents: (() => void) | null = null
let stopNavigateEvents: (() => void) | null = null

interface NavItem {
  name: 'home' | 'workspaces' | 'sessions' | 'settings'
  label: string
  icon: string
  /** Path prefix that marks this entry as the current place. */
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
})

onBeforeUnmount(() => {
  stopLaunchEvents?.()
  stopLaunchEvents = null
  stopNavigateEvents?.()
  stopNavigateEvents = null
})
</script>

<template>
  <div class="flex h-full min-h-0 bg-slate-950 text-slate-200">
    <aside
      data-testid="sidebar"
      :data-collapsed="prefs.sidebarCollapsed ? 'true' : 'false'"
      class="flex shrink-0 flex-col border-r border-slate-800 bg-slate-900/50"
      :class="prefs.sidebarCollapsed ? 'w-14' : 'w-56'"
    >
      <div class="flex items-center gap-2.5 px-2.5 py-4">
        <img
          data-testid="brand-logo"
          :src="logoUrl"
          alt=""
          class="h-9 w-9 shrink-0 object-contain"
        />
        <span
          v-if="!prefs.sidebarCollapsed"
          class="truncate text-base font-semibold tracking-tight text-slate-100"
        >
          {{ APP_NAME }}
        </span>
      </div>

      <nav class="flex-1 space-y-1 px-2" aria-label="Main">
        <router-link
          v-for="item in NAV"
          :key="item.name"
          :to="{ name: item.name }"
          :data-testid="`nav-${item.name}`"
          :title="prefs.sidebarCollapsed ? item.label : undefined"
          class="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors"
          :class="
            isActive(item)
              ? 'bg-slate-800 text-slate-100'
              : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
          "
        >
          <AppIcon :name="item.icon" class="h-5 w-5 shrink-0" />
          <span v-if="!prefs.sidebarCollapsed" class="truncate">{{ item.label }}</span>
          <span v-if="isActive(item) && !prefs.sidebarCollapsed" class="ml-auto h-1.5 w-1.5 rounded-full bg-sky-400"></span>
        </router-link>
      </nav>

      <div class="border-t border-slate-800 p-2">
        <button
          type="button"
          data-testid="sidebar-toggle"
          :title="prefs.sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          class="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-slate-500 hover:bg-slate-800/60 hover:text-slate-200"
          @click="toggleSidebar"
        >
          <AppIcon
            :name="prefs.sidebarCollapsed ? 'chevron-right' : 'chevron-left'"
            class="h-5 w-5 shrink-0"
          />
          <span v-if="!prefs.sidebarCollapsed">Collapse</span>
        </button>
      </div>
    </aside>

    <main class="min-w-0 flex-1 overflow-auto">
      <div
        class="mx-auto w-full max-w-6xl"
        style="padding: var(--aureon-page-py) var(--aureon-page-px)"
      >
        <router-view />
      </div>
    </main>

    <!-- Any Launch, from any screen, asks before an unapproved Command runs. -->
    <LaunchApprovalWatcher />
  </div>
</template>
