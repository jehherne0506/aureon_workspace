<script setup lang="ts">
/**
 * Settings: General, Appearance, Shortcuts, Launch behaviour, Storage, and About.
 *
 * Every preference saves immediately through the preferences store and shows a
 * subtle inline "Saved" indicator. Shortcut changes go through `app:setShortcut`
 * so conflicts are surfaced right away without losing the previous working chord.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { APP_NAME, DEFAULT_HOTKEY, type PreferenceKey } from '@shared/constants'
import type { AppInfo, LaunchMode } from '@shared/types'
import logoUrl from '../assets/logo.webp'
import AppIcon from '../components/AppIcon.vue'
import ToggleSwitch from '../components/ToggleSwitch.vue'
import { api, describeError } from '../services/api'
import {
  formatAcceleratorParts,
  keyEventToAccelerator
} from '../services/shortcutKeys'
import {
  ACCENT_OPTIONS,
  type DensityChoice,
  type ThemeChoice
} from '../services/theme'
import { usePreferencesStore } from '../stores/preferences'

const prefs = usePreferencesStore()

const SECTIONS = [
  { id: 'general', label: 'General', icon: 'settings' },
  { id: 'appearance', label: 'Appearance', icon: 'sun' },
  { id: 'shortcuts', label: 'Shortcuts', icon: 'spark' },
  { id: 'launch', label: 'Launch behaviour', icon: 'play' },
  { id: 'storage', label: 'Storage', icon: 'database' },
  { id: 'about', label: 'About', icon: 'info' }
] as const

type SectionId = (typeof SECTIONS)[number]['id']

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemeChoice
  label: string
  hint: string
}> = [
  { value: 'system', label: 'System', hint: 'Match Windows' },
  { value: 'dark', label: 'Dark', hint: 'Warm charcoal' },
  { value: 'light', label: 'Light', hint: 'Warm paper' }
]

const DENSITY_OPTIONS: ReadonlyArray<{
  value: DensityChoice
  label: string
  hint: string
}> = [
  { value: 'comfortable', label: 'Comfortable', hint: 'Standard spacing' },
  { value: 'compact', label: 'Compact', hint: 'Fit more on screen' }
]

const LANDING_OPTIONS: ReadonlyArray<{
  value: 'home' | 'workspaces'
  label: string
}> = [
  { value: 'home', label: 'Home' },
  { value: 'workspaces', label: 'Workspaces' }
]

const LAUNCH_MODE_OPTIONS: ReadonlyArray<{
  value: LaunchMode
  label: string
  hint: string
}> = [
  { value: 'sequential', label: 'Sequential', hint: 'One item after another, in order' },
  { value: 'parallel', label: 'Parallel', hint: 'Independent items together; commands last' }
]

const activeSection = ref<SectionId>('general')
const appInfo = ref<AppInfo | null>(null)
const sessionCount = ref<number | null>(null)
const workspaceCount = ref<number | null>(null)
const loadError = ref('')

const savedNotice = ref('')
let savedTimer: ReturnType<typeof setTimeout> | null = null

const recording = ref(false)
const recorderEl = ref<HTMLDivElement | null>(null)
const shortcutOk = ref(true)
const shortcutHint = ref('')
const shortcutConflictMessage = ref('')
const failedAccelerator = ref<string | null>(null)
const savingShortcut = ref(false)
let stopConflictEvents: (() => void) | null = null

const openingFolder = ref(false)
const backingUp = ref(false)
const backupPath = ref('')
const storageError = ref('')
const copiedPath = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null

const shortcutParts = computed(() => formatAcceleratorParts(prefs.globalShortcut))
const isDefaultShortcut = computed(() => prefs.globalShortcut === DEFAULT_HOTKEY)
const showConflictWarning = computed(
  () => !shortcutOk.value || shortcutConflictMessage.value !== ''
)

function flashSaved(label = 'Saved'): void {
  savedNotice.value = label
  if (savedTimer !== null) clearTimeout(savedTimer)
  savedTimer = setTimeout(() => {
    savedNotice.value = ''
    savedTimer = null
  }, 1800)
}

async function updatePref(key: PreferenceKey, value: unknown): Promise<void> {
  loadError.value = ''
  const ok = await prefs.set(key, value)
  if (ok) {
    flashSaved()
  } else {
    loadError.value = 'Could not save that setting. The previous value was restored.'
  }
}

function jumpToSection(id: SectionId): void {
  activeSection.value = id
  const el = document.getElementById(`settings-${id}`)
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

async function startRecording(): Promise<void> {
  shortcutHint.value = ''
  shortcutConflictMessage.value = ''
  failedAccelerator.value = null
  recording.value = true
  await nextTick()
  recorderEl.value?.focus()
}

function cancelRecording(): void {
  recording.value = false
  shortcutHint.value = ''
}

async function applyShortcut(accelerator: string): Promise<void> {
  if (savingShortcut.value) return
  savingShortcut.value = true
  shortcutHint.value = ''
  try {
    const status = await api.app.setShortcut(accelerator)
    if (status.ok && !status.conflict) {
      shortcutOk.value = true
      shortcutConflictMessage.value = ''
      failedAccelerator.value = null
      recording.value = false
      await prefs.refresh()
      flashSaved('Shortcut updated')
    } else {
      try {
        const info = await api.app.info()
        appInfo.value = info
        shortcutOk.value = info.shortcutOk
      } catch {
        shortcutOk.value = false
      }
      failedAccelerator.value = accelerator
      const keptNote = shortcutOk.value ? ' Your previous shortcut is still active.' : ''
      shortcutConflictMessage.value = `Could not use ${formatAcceleratorParts(accelerator).join(' + ')}. Another app may already use it, or the shortcut is not valid.${keptNote}`
      recording.value = false
    }
  } catch (error) {
    failedAccelerator.value = accelerator
    shortcutConflictMessage.value = describeError(error)
    recording.value = false
  } finally {
    savingShortcut.value = false
  }
}

function onRecorderKeydown(event: KeyboardEvent): void {
  if (!recording.value) return
  event.preventDefault()
  event.stopPropagation()

  const captured = keyEventToAccelerator(event)
  if (captured.kind === 'cancel') {
    cancelRecording()
    return
  }
  if (captured.kind === 'ignore') return
  if (captured.kind === 'invalid') {
    shortcutHint.value = captured.message
    return
  }
  void applyShortcut(captured.accelerator)
}

async function resetShortcut(): Promise<void> {
  await applyShortcut(DEFAULT_HOTKEY)
}

async function openDataFolder(): Promise<void> {
  if (openingFolder.value) return
  openingFolder.value = true
  storageError.value = ''
  try {
    await api.app.openDataFolder()
  } catch (error) {
    storageError.value = describeError(error)
  } finally {
    openingFolder.value = false
  }
}

async function backupNow(): Promise<void> {
  if (backingUp.value) return
  backingUp.value = true
  storageError.value = ''
  backupPath.value = ''
  try {
    const result = await api.app.backup()
    backupPath.value = result.path
    flashSaved('Backup created')
  } catch (error) {
    storageError.value = describeError(error)
  } finally {
    backingUp.value = false
  }
}

async function copyDataPath(): Promise<void> {
  const path = appInfo.value?.dataDir
  if (path === undefined || path === '') return
  try {
    await navigator.clipboard.writeText(path)
    copiedPath.value = true
    if (copiedTimer !== null) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      copiedPath.value = false
      copiedTimer = null
    }, 1800)
  } catch {
    // Clipboard may be unavailable in restricted contexts; ignore quietly.
  }
}

function backupFileName(fullPath: string): string {
  const parts = fullPath.split(/[\\/]/)
  return parts[parts.length - 1] ?? fullPath
}

async function load(): Promise<void> {
  loadError.value = ''
  try {
    await prefs.refresh()
    const [info, sessions, workspaces] = await Promise.all([
      api.app.info(),
      api.sessions.list({}),
      api.workspaces.list({ includeArchived: true })
    ])
    appInfo.value = info
    shortcutOk.value = info.shortcutOk
    sessionCount.value = sessions.length
    workspaceCount.value = workspaces.length
  } catch (error) {
    loadError.value = describeError(error)
  }
}

onMounted(() => {
  void load()
  stopConflictEvents = api.events.onShortcutConflict((status) => {
    if (!savingShortcut.value) {
      shortcutOk.value = status.ok
    }
    if (status.conflict && shortcutConflictMessage.value === '') {
      shortcutConflictMessage.value =
        'This global shortcut is not available. Another app may already be using it.'
    } else if (status.ok && !status.conflict) {
      shortcutConflictMessage.value = ''
      failedAccelerator.value = null
    }
  })
})

onBeforeUnmount(() => {
  stopConflictEvents?.()
  stopConflictEvents = null
  if (savedTimer !== null) clearTimeout(savedTimer)
  if (copiedTimer !== null) clearTimeout(copiedTimer)
})
</script>

<template>
  <div data-testid="settings-view" class="space-y-6">
    <!-- Header -->
    <header class="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--aureon-border)] pb-6">
      <div>
        <h1 class="font-display text-[36px] font-medium leading-[1.08] tracking-[-0.03em] text-slate-100">
          Settings
        </h1>
        <p class="mt-2 text-[14.5px] text-slate-400">
          Tailor how {{ APP_NAME }} looks, launches your workspaces, and stores local data.
        </p>
      </div>

      <Transition name="toast">
        <div
          v-if="savedNotice"
          data-testid="settings-saved-pill"
          class="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-3 py-1 text-xs font-medium text-emerald-300"
        >
          <AppIcon name="check" class="h-3.5 w-3.5" />
          <span>{{ savedNotice }}</span>
        </div>
      </Transition>
    </header>

    <p
      v-if="loadError"
      data-testid="settings-error"
      class="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
    >
      {{ loadError }}
    </p>

    <div class="grid gap-8 lg:grid-cols-[196px_minmax(0,1fr)]">
      <!-- Sticky section navigation -->
      <nav aria-label="Settings sections" class="lg:sticky lg:top-6 lg:self-start">
        <ul class="flex flex-wrap gap-1 lg:flex-col">
          <li v-for="section in SECTIONS" :key="section.id">
            <button
              type="button"
              :data-testid="`settings-nav-${section.id}`"
              class="relative flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13.5px] font-medium transition-colors"
              :class="
                activeSection === section.id
                  ? 'bg-[var(--aureon-accent-soft)] text-slate-100 ring-1 ring-inset ring-[var(--aureon-accent)]/25 shadow-[var(--aureon-highlight)]'
                  : 'text-slate-400 hover:bg-[var(--aureon-surface-1)] hover:text-slate-100'
              "
              @click="jumpToSection(section.id)"
            >
              <span
                v-if="activeSection === section.id"
                class="hidden lg:block absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--aureon-accent)]"
                aria-hidden="true"
              ></span>
              <AppIcon
                :name="section.icon"
                class="h-4 w-4 shrink-0"
                :class="activeSection === section.id ? 'text-[var(--aureon-accent-ink)]' : 'text-slate-400'"
              />
              <span>{{ section.label }}</span>
            </button>
          </li>
        </ul>
      </nav>

      <!-- Sections content -->
      <div class="min-w-0 space-y-6">
        <!-- 1. General -->
        <section
          id="settings-general"
          data-testid="settings-section-general"
          class="aureon-card overflow-hidden"
        >
          <div class="border-b border-[var(--aureon-border)] px-5 py-4">
            <h2 class="text-sm font-semibold text-slate-100">General</h2>
            <p class="mt-0.5 text-xs text-slate-400">
              Startup, window closing, and where you land when {{ APP_NAME }} opens.
            </p>
          </div>

          <div class="divide-y divide-[var(--aureon-border)] px-5">
            <div class="flex items-center justify-between gap-4 py-4">
              <div class="min-w-0">
                <p class="text-sm font-medium text-slate-100">Start with Windows</p>
                <p class="mt-0.5 text-xs text-slate-400">
                  Start {{ APP_NAME }} automatically when you sign in to Windows.
                </p>
              </div>
              <ToggleSwitch
                data-testid="pref-startWithWindows"
                label="Start with Windows"
                :model-value="prefs.startWithWindows"
                @update:model-value="updatePref('startWithWindows', $event)"
              />
            </div>

            <div class="flex items-center justify-between gap-4 py-4">
              <div class="min-w-0">
                <p class="text-sm font-medium text-slate-100">Close to system tray</p>
                <p class="mt-0.5 text-xs text-slate-400">
                  Keep {{ APP_NAME }} running in the tray when you close the main window.
                </p>
              </div>
              <ToggleSwitch
                data-testid="pref-closeToTray"
                label="Close to system tray"
                :model-value="prefs.closeToTray"
                @update:model-value="updatePref('closeToTray', $event)"
              />
            </div>

            <div class="flex items-center justify-between gap-4 py-4">
              <div class="min-w-0">
                <p class="text-sm font-medium text-slate-100">Confirm before exit</p>
                <p class="mt-0.5 text-xs text-slate-400">
                  Show a confirmation dialog before quitting {{ APP_NAME }}.
                </p>
                <p
                  v-if="prefs.closeToTray"
                  data-testid="pref-confirmOnExit-tray-hint"
                  class="mt-1 text-xs text-amber-300"
                >
                  Close to system tray is on, so closing the window only hides it. This dialog
                  appears when you exit from the system tray.
                </p>
              </div>
              <ToggleSwitch
                data-testid="pref-confirmOnExit"
                label="Confirm before exit"
                :model-value="prefs.confirmOnExit"
                @update:model-value="updatePref('confirmOnExit', $event)"
              />
            </div>

            <div class="flex flex-wrap items-center justify-between gap-4 py-4">
              <div class="min-w-0">
                <p class="text-sm font-medium text-slate-100">Landing screen</p>
                <p class="mt-0.5 text-xs text-slate-400">
                  The first screen shown when {{ APP_NAME }} starts.
                </p>
              </div>
              <div
                data-testid="pref-landingScreen"
                class="inline-flex rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] p-0.5"
              >
                <button
                  v-for="option in LANDING_OPTIONS"
                  :key="option.value"
                  type="button"
                  :data-testid="`pref-landingScreen-${option.value}`"
                  :aria-pressed="prefs.landingScreen === option.value"
                  class="rounded-md px-3 py-1 text-xs font-medium transition-colors"
                  :class="
                    prefs.landingScreen === option.value
                      ? 'bg-[var(--aureon-accent)] text-[var(--aureon-accent-fg)]'
                      : 'text-slate-400 hover:text-slate-100'
                  "
                  @click="updatePref('landingScreen', option.value)"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- 2. Appearance -->
        <section
          id="settings-appearance"
          data-testid="settings-section-appearance"
          class="aureon-card overflow-hidden"
        >
          <div class="border-b border-[var(--aureon-border)] px-5 py-4">
            <h2 class="text-sm font-semibold text-slate-100">Appearance</h2>
            <p class="mt-0.5 text-xs text-slate-400">
              Changes apply live across the main window and the Quick Launcher.
            </p>
          </div>

          <div class="divide-y divide-[var(--aureon-border)] px-5">
            <!-- Theme with mini visual UI preview thumbnails -->
            <div class="py-4">
              <p class="text-sm font-medium text-slate-100">Theme</p>
              <p class="mt-0.5 text-xs text-slate-400">
                Choose a fixed colour mode or follow your Windows setting.
              </p>

              <div data-testid="pref-theme" class="mt-3 grid gap-3 sm:grid-cols-3">
                <button
                  v-for="option in THEME_OPTIONS"
                  :key="option.value"
                  type="button"
                  :data-testid="`pref-theme-${option.value}`"
                  :aria-pressed="prefs.theme === option.value"
                  class="group overflow-hidden rounded-xl border p-2.5 text-left transition-all"
                  :class="
                    prefs.theme === option.value
                      ? 'border-[var(--aureon-accent)] bg-[var(--aureon-accent-soft)] ring-1 ring-[var(--aureon-accent)]/40'
                      : 'border-[var(--aureon-border-strong)] bg-[var(--aureon-bg)]/60 hover:bg-[var(--aureon-surface-2)]'
                  "
                  @click="updatePref('theme', option.value)"
                >
                  <!-- Mini desktop preview window -->
                  <div class="mb-2.5 flex h-14 overflow-hidden rounded-lg border border-black/15">
                    <template v-if="option.value === 'system'">
                      <div class="flex w-1/2 bg-[#141311]">
                        <div class="w-3 border-r border-white/10 bg-[#100f0d]"></div>
                        <div class="flex-1 space-y-1 p-1.5">
                          <div class="h-1.5 w-6 rounded-full bg-[#f3efe8]/30"></div>
                          <div class="h-5 rounded border border-white/10 bg-[#1c1a17]"></div>
                        </div>
                      </div>
                      <div class="flex w-1/2 bg-[#f6f3ee]">
                        <div class="flex-1 space-y-1 p-1.5">
                          <div class="h-1.5 w-6 rounded-full bg-[#1d1a16]/25"></div>
                          <div class="h-5 rounded border border-black/10 bg-[#fcfaf6]"></div>
                        </div>
                      </div>
                    </template>
                    <template v-else-if="option.value === 'dark'">
                      <div class="flex w-full bg-[#141311]">
                        <div class="w-7 space-y-1 border-r border-white/10 bg-[#100f0d] p-1.5">
                          <div class="h-1.5 w-full rounded-full bg-[#f3efe8]/30"></div>
                          <div class="h-1 w-3 rounded-full bg-[#f3efe8]/12"></div>
                          <div class="h-1 w-4 rounded-full bg-[#f3efe8]/12"></div>
                        </div>
                        <div class="flex-1 space-y-1.5 p-2">
                          <div class="h-1.5 w-10 rounded-full bg-[#f3efe8]/35"></div>
                          <div class="h-6 rounded border border-white/10 bg-[#1c1a17]"></div>
                        </div>
                      </div>
                    </template>
                    <template v-else>
                      <div class="flex w-full bg-[#f6f3ee]">
                        <div class="w-7 space-y-1 border-r border-black/10 bg-[#eee9e1] p-1.5">
                          <div class="h-1.5 w-full rounded-full bg-[#1d1a16]/25"></div>
                          <div class="h-1 w-3 rounded-full bg-[#1d1a16]/12"></div>
                          <div class="h-1 w-4 rounded-full bg-[#1d1a16]/12"></div>
                        </div>
                        <div class="flex-1 space-y-1.5 p-2">
                          <div class="h-1.5 w-10 rounded-full bg-[#1d1a16]/25"></div>
                          <div class="h-6 rounded border border-black/10 bg-[#fcfaf6]"></div>
                        </div>
                      </div>
                    </template>
                  </div>

                  <div class="flex items-center justify-between gap-2 px-0.5">
                    <div class="min-w-0">
                      <p class="text-sm font-semibold text-slate-100">{{ option.label }}</p>
                      <p class="text-[11px] text-slate-400">{{ option.hint }}</p>
                    </div>
                    <span
                      v-if="prefs.theme === option.value"
                      class="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[var(--aureon-accent)] text-[var(--aureon-accent-fg)]"
                    >
                      <AppIcon name="check" class="h-3 w-3" />
                    </span>
                  </div>
                </button>
              </div>
            </div>

            <!-- Accent -->
            <div class="py-4">
              <p class="text-sm font-medium text-slate-100">Accent colour</p>
              <p class="mt-0.5 text-xs text-slate-400">
                Used for primary actions, active toggles, and highlights.
              </p>

              <div data-testid="pref-accent" class="mt-3 flex flex-wrap gap-2">
                <button
                  v-for="option in ACCENT_OPTIONS"
                  :key="option.key"
                  type="button"
                  :data-testid="`pref-accent-${option.key}`"
                  :aria-pressed="prefs.accent === option.key"
                  class="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all"
                  :class="
                    prefs.accent === option.key
                      ? 'border-[var(--aureon-accent)] bg-[var(--aureon-surface-2)] text-slate-100 ring-1 ring-[var(--aureon-accent)]/40'
                      : 'border-[var(--aureon-border-strong)] bg-[var(--aureon-bg)]/60 text-slate-300 hover:bg-[var(--aureon-surface-2)]'
                  "
                  @click="updatePref('accent', option.key)"
                >
                  <span
                    class="grid h-3.5 w-3.5 place-items-center rounded-full shadow-inner"
                    :style="{ backgroundColor: option.base }"
                  >
                    <AppIcon
                      v-if="prefs.accent === option.key"
                      name="check"
                      class="h-2.5 w-2.5"
                      :style="{ color: option.fg }"
                    />
                  </span>
                  <span>{{ option.label }}</span>
                </button>
              </div>
            </div>

            <!-- Density -->
            <div class="flex flex-wrap items-center justify-between gap-4 py-4">
              <div class="min-w-0">
                <p class="text-sm font-medium text-slate-100">Density</p>
                <p class="mt-0.5 text-xs text-slate-400">
                  Adjust spacing and text scale across screens.
                </p>
              </div>
              <div
                data-testid="pref-density"
                class="inline-flex rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] p-0.5"
              >
                <button
                  v-for="option in DENSITY_OPTIONS"
                  :key="option.value"
                  type="button"
                  :data-testid="`pref-density-${option.value}`"
                  :aria-pressed="prefs.density === option.value"
                  :title="option.hint"
                  class="rounded-md px-3 py-1 text-xs font-medium transition-colors"
                  :class="
                    prefs.density === option.value
                      ? 'bg-[var(--aureon-accent)] text-[var(--aureon-accent-fg)]'
                      : 'text-slate-400 hover:text-slate-100'
                  "
                  @click="updatePref('density', option.value)"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>

            <!-- Sidebar -->
            <div class="flex items-center justify-between gap-4 py-4">
              <div class="min-w-0">
                <p class="text-sm font-medium text-slate-100">Collapse sidebar</p>
                <p class="mt-0.5 text-xs text-slate-400">
                  Show icons only in the sidebar for extra horizontal space.
                </p>
              </div>
              <ToggleSwitch
                data-testid="pref-sidebarCollapsed"
                label="Collapse sidebar"
                :model-value="prefs.sidebarCollapsed"
                @update:model-value="updatePref('sidebarCollapsed', $event)"
              />
            </div>
          </div>
        </section>

        <!-- 3. Shortcuts -->
        <section
          id="settings-shortcuts"
          data-testid="settings-section-shortcuts"
          class="aureon-card overflow-hidden"
        >
          <div class="border-b border-[var(--aureon-border)] px-5 py-4">
            <h2 class="text-sm font-semibold text-slate-100">Shortcuts</h2>
            <p class="mt-0.5 text-xs text-slate-400">
              Open the Quick Launcher from anywhere on Windows.
            </p>
          </div>

          <div class="space-y-4 px-5 py-4">
            <div class="flex flex-wrap items-center justify-between gap-4">
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <p class="text-sm font-medium text-slate-100">Quick Launcher shortcut</p>
                  <span
                    v-if="shortcutOk"
                    data-testid="shortcut-status-active"
                    class="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-300"
                  >
                    Active
                  </span>
                  <span
                    v-else
                    data-testid="shortcut-status-conflict"
                    class="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-300"
                  >
                    Conflict
                  </span>
                </div>
                <p class="mt-0.5 text-xs text-slate-400">
                  Press this key combination to search and launch workspaces or restore a recent
                  session.
                </p>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <div
                  v-if="recording"
                  ref="recorderEl"
                  tabindex="0"
                  data-testid="shortcut-recorder"
                  class="flex items-center gap-2 rounded-lg border border-[var(--aureon-accent)] bg-[var(--aureon-accent-soft)] px-3 py-1.5 text-xs font-medium text-slate-100 outline-none ring-2 ring-[var(--aureon-accent)]/30"
                  @keydown="onRecorderKeydown"
                  @blur="cancelRecording"
                >
                  <span class="h-2 w-2 animate-pulse rounded-full bg-[var(--aureon-accent)]"></span>
                  <span>Press keys… (Esc to cancel)</span>
                </div>

                <div v-else data-testid="shortcut-current" class="flex items-center gap-1">
                  <template v-for="(part, idx) in shortcutParts" :key="`${part}-${idx}`">
                    <span v-if="idx > 0" class="text-xs text-slate-500">+</span>
                    <kbd class="aureon-kbd px-2 py-1 font-mono text-xs text-slate-100">
                      {{ part }}
                    </kbd>
                  </template>
                </div>

                <button
                  v-if="!recording"
                  type="button"
                  data-testid="shortcut-change-btn"
                  :disabled="savingShortcut"
                  class="aureon-btn-secondary px-3 py-1.5 text-xs"
                  @click="startRecording"
                >
                  Change
                </button>
                <button
                  v-else
                  type="button"
                  data-testid="shortcut-cancel-btn"
                  class="aureon-btn-secondary px-3 py-1.5 text-xs"
                  @click="cancelRecording"
                >
                  Cancel
                </button>

                <button
                  v-if="!isDefaultShortcut && !recording"
                  type="button"
                  data-testid="shortcut-reset-btn"
                  :disabled="savingShortcut"
                  class="rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-400 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
                  @click="resetShortcut"
                >
                  Reset
                </button>
              </div>
            </div>

            <p v-if="shortcutHint" data-testid="shortcut-hint" class="text-xs text-amber-300">
              {{ shortcutHint }}
            </p>

            <div
              v-if="showConflictWarning"
              data-testid="shortcut-conflict-warning"
              class="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-300"
            >
              <div class="flex items-start gap-2">
                <AppIcon name="warning" class="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  {{
                    shortcutConflictMessage ||
                    'This shortcut is currently unavailable because another app may already use it.'
                  }}
                </p>
              </div>
              <button
                type="button"
                data-testid="shortcut-conflict-retry"
                class="shrink-0 rounded-md border border-amber-500/40 px-2.5 py-1 text-[11px] font-medium hover:bg-amber-500/15"
                @click="applyShortcut(failedAccelerator ?? prefs.globalShortcut)"
              >
                Retry
              </button>
            </div>
          </div>
        </section>

        <!-- 4. Launch behaviour -->
        <section
          id="settings-launch"
          data-testid="settings-section-launch"
          class="aureon-card overflow-hidden"
        >
          <div class="border-b border-[var(--aureon-border)] px-5 py-4">
            <h2 class="text-sm font-semibold text-slate-100">Launch behaviour</h2>
            <p class="mt-0.5 text-xs text-slate-400">
              Defaults used when you launch a Workspace.
            </p>
          </div>

          <div class="divide-y divide-[var(--aureon-border)] px-5">
            <div class="py-4">
              <p class="text-sm font-medium text-slate-100">Default launch mode</p>
              <p class="mt-0.5 text-xs text-slate-400">
                You can still switch modes for an individual Launch on the Workspace screen.
              </p>

              <div data-testid="pref-defaultLaunchMode" class="mt-3 grid gap-2.5 sm:grid-cols-2">
                <button
                  v-for="option in LAUNCH_MODE_OPTIONS"
                  :key="option.value"
                  type="button"
                  :data-testid="`pref-defaultLaunchMode-${option.value}`"
                  :aria-pressed="prefs.defaultLaunchMode === option.value"
                  class="rounded-xl border px-3.5 py-3 text-left transition-all"
                  :class="
                    prefs.defaultLaunchMode === option.value
                      ? 'border-[var(--aureon-accent)] bg-[var(--aureon-accent-soft)] ring-1 ring-[var(--aureon-accent)]/40'
                      : 'border-[var(--aureon-border-strong)] bg-[var(--aureon-bg)]/60 hover:bg-[var(--aureon-surface-2)]'
                  "
                  @click="updatePref('defaultLaunchMode', option.value)"
                >
                  <p class="text-sm font-semibold text-slate-100">{{ option.label }}</p>
                  <p class="mt-0.5 text-xs text-slate-400">{{ option.hint }}</p>
                </button>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-4 py-4">
              <div class="min-w-0 flex-1">
                <p class="text-sm font-medium text-slate-100">Command approval default</p>
                <p class="mt-0.5 text-xs text-slate-400">
                  Every new or edited command asks before it runs. You can mark individual commands
                  as approved when prompted.
                </p>
              </div>
              <span
                data-testid="command-approval-readonly"
                class="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[var(--aureon-border-strong)] bg-[var(--aureon-bg)]/70 px-3 py-1.5 text-xs font-medium text-slate-300"
              >
                <AppIcon name="lock" class="h-3.5 w-3.5 text-slate-400" />
                Always ask
              </span>
            </div>
          </div>
        </section>

        <!-- 5. Storage -->
        <section
          id="settings-storage"
          data-testid="settings-section-storage"
          class="aureon-card overflow-hidden"
        >
          <div class="border-b border-[var(--aureon-border)] px-5 py-4">
            <h2 class="text-sm font-semibold text-slate-100">Storage</h2>
            <p class="mt-0.5 text-xs text-slate-400">
              All workspaces, notes, and sessions stay local on this machine.
            </p>
          </div>

          <div class="space-y-4 px-5 py-4">
            <div>
              <p class="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                Data folder
              </p>
              <div class="mt-2 flex flex-wrap items-center gap-2">
                <code
                  data-testid="storage-data-dir"
                  class="min-w-0 flex-1 truncate rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] px-3 py-2 font-mono text-xs text-slate-200"
                >
                  {{ appInfo?.dataDir ?? 'Loading…' }}
                </code>
                <button
                  type="button"
                  data-testid="storage-copy-path"
                  class="aureon-btn-secondary px-3 py-2 text-xs"
                  @click="copyDataPath"
                >
                  <AppIcon :name="copiedPath ? 'check' : 'copy'" class="h-3.5 w-3.5" />
                  <span>{{ copiedPath ? 'Copied' : 'Copy' }}</span>
                </button>
                <button
                  type="button"
                  data-testid="storage-open-folder"
                  :disabled="openingFolder"
                  class="aureon-btn-secondary px-3 py-2 text-xs"
                  @click="openDataFolder"
                >
                  <AppIcon name="folder" class="h-3.5 w-3.5" />
                  <span>{{ openingFolder ? 'Opening…' : 'Open data folder' }}</span>
                </button>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--aureon-border)] pt-4">
              <div class="flex flex-wrap items-center gap-4 text-xs text-slate-400">
                <div class="flex items-center gap-1.5">
                  <span class="text-slate-500">Saved sessions:</span>
                  <span
                    data-testid="storage-session-count"
                    class="rounded-md bg-[var(--aureon-surface-2)] px-2 py-0.5 font-semibold tabular-nums text-slate-100 ring-1 ring-inset ring-[var(--aureon-border)]"
                  >
                    {{ sessionCount ?? '—' }}
                  </span>
                </div>
                <div class="flex items-center gap-1.5">
                  <span class="text-slate-500">Workspaces:</span>
                  <span
                    data-testid="storage-workspace-count"
                    class="rounded-md bg-[var(--aureon-surface-2)] px-2 py-0.5 font-semibold tabular-nums text-slate-100 ring-1 ring-inset ring-[var(--aureon-border)]"
                  >
                    {{ workspaceCount ?? '—' }}
                  </span>
                </div>
              </div>

              <button
                type="button"
                data-testid="storage-backup-btn"
                :disabled="backingUp"
                class="aureon-btn-primary px-3.5 py-1.5 text-xs"
                @click="backupNow"
              >
                {{ backingUp ? 'Backing up…' : 'Back up database now' }}
              </button>
            </div>

            <div
              v-if="backupPath"
              data-testid="storage-backup-result"
              class="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-300"
            >
              <AppIcon name="check" class="h-4 w-4 shrink-0" />
              <span class="truncate">
                Backup saved to <code class="font-mono">{{ backupFileName(backupPath) }}</code>
              </span>
            </div>

            <p
              v-if="storageError"
              data-testid="storage-error"
              class="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-300"
            >
              {{ storageError }}
            </p>
          </div>
        </section>

        <!-- 6. About -->
        <section
          id="settings-about"
          data-testid="settings-section-about"
          class="aureon-hero-card"
        >
          <div class="flex items-center gap-4 border-b border-[var(--aureon-border)] px-5 py-4">
            <div class="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-2)] shadow-[var(--aureon-highlight)]">
              <img :src="logoUrl" alt="" class="h-10 w-10 object-contain" />
            </div>
            <div>
              <div class="flex items-center gap-2">
                <h2 class="text-base font-semibold tracking-[-0.015em] text-slate-100">
                  {{ APP_NAME }}
                </h2>
                <span
                  data-testid="about-version"
                  class="rounded-full border border-[var(--aureon-border-strong)] bg-[var(--aureon-bg)] px-2 py-0.5 font-mono text-[11px] text-slate-300"
                >
                  v{{ appInfo?.version ?? '1.0.0' }}
                </span>
              </div>
              <p class="mt-0.5 text-xs text-slate-400">
                Local-first workspace launcher and session manager for Windows.
              </p>
            </div>
          </div>

          <div class="space-y-4 px-5 py-4">
            <dl class="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div class="rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-bg)]/70 px-3 py-2.5">
                <dt class="text-[11px] text-slate-500">Electron</dt>
                <dd data-testid="about-electron" class="mt-0.5 font-mono text-xs tabular-nums text-slate-200">
                  {{ appInfo?.electron || '—' }}
                </dd>
              </div>
              <div class="rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-bg)]/70 px-3 py-2.5">
                <dt class="text-[11px] text-slate-500">Chrome</dt>
                <dd data-testid="about-chrome" class="mt-0.5 font-mono text-xs tabular-nums text-slate-200">
                  {{ appInfo?.chrome || '—' }}
                </dd>
              </div>
              <div class="rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-bg)]/70 px-3 py-2.5">
                <dt class="text-[11px] text-slate-500">Node</dt>
                <dd data-testid="about-node" class="mt-0.5 font-mono text-xs tabular-nums text-slate-200">
                  {{ appInfo?.node || '—' }}
                </dd>
              </div>
              <div class="rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-bg)]/70 px-3 py-2.5">
                <dt class="text-[11px] text-slate-500">SQLite</dt>
                <dd data-testid="about-sqlite" class="mt-0.5 font-mono text-xs tabular-nums text-slate-200">
                  {{ appInfo?.sqlite || '—' }}
                </dd>
              </div>
            </dl>

            <div>
              <p class="text-[11px] text-slate-500">Database file</p>
              <code
                data-testid="about-db-path"
                class="mt-1 block truncate font-mono text-xs text-slate-400"
              >
                {{ appInfo?.dbPath ?? '—' }}
              </code>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>
