<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { InstalledApp } from '@shared/types'
import { api, describeError } from '../services/api'

const emit = defineEmits<{
  (event: 'select', app: InstalledApp): void
  (event: 'close'): void
}>()

const apps = ref<InstalledApp[]>([])
const query = ref('')
const loading = ref(true)
const error = ref('')
const searchInput = ref<HTMLInputElement | null>(null)

const filtered = computed(() => {
  const needle = query.value.trim().toLowerCase()
  if (needle === '') return apps.value
  return apps.value.filter(
    (app) => app.name.toLowerCase().includes(needle) || app.exePath.toLowerCase().includes(needle)
  )
})

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    apps.value = await api.items.installedApps()
  } catch (loadError) {
    error.value = describeError(loadError)
  } finally {
    loading.value = false
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void load()
  void nextTick(() => searchInput.value?.focus())
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Transition name="dialog" appear>
    <div
      data-testid="app-picker"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      @click.self="emit('close')"
    >
      <div class="aureon-dialog flex max-h-[70vh] w-[560px] flex-col p-5">
        <div class="flex items-center justify-between">
          <h3 class="text-base font-semibold tracking-[-0.015em] text-slate-100">Installed applications</h3>
          <button
            type="button"
            data-testid="app-picker-close"
            class="rounded-md px-2 py-1 text-xs font-medium text-slate-400 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
            @click="emit('close')"
          >
            Close
          </button>
        </div>

        <input
          ref="searchInput"
          v-model="query"
          data-testid="app-picker-search"
          class="aureon-input mt-3 w-full px-3 py-2 text-sm"
          placeholder="Search by name or path"
        />

        <p v-if="loading" data-testid="app-picker-loading" class="mt-3 text-sm text-slate-400">
          Reading the Start Menu…
        </p>
        <p v-else-if="error" data-testid="app-picker-error" class="mt-3 text-sm text-red-400">
          {{ error }}
        </p>
        <p
          v-else-if="filtered.length === 0"
          data-testid="app-picker-empty"
          class="mt-3 text-sm text-slate-500"
        >
          No installed application matches. Use Browse… for an executable outside the Start Menu.
        </p>
        <ul v-else data-testid="app-picker-list" class="mt-3 flex-1 space-y-1 overflow-auto">
          <li v-for="app in filtered" :key="app.exePath">
            <button
              type="button"
              data-testid="app-picker-item"
              class="block w-full rounded-lg px-3 py-2 text-left text-sm text-slate-200 transition-colors hover:bg-[var(--aureon-surface-2)]"
              @click="emit('select', app)"
            >
              <span class="font-medium">{{ app.name }}</span>
              <span class="block truncate font-mono text-xs text-slate-500">{{ app.exePath }}</span>
            </button>
          </li>
        </ul>
      </div>
    </div>
  </Transition>
</template>
