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
  <div
    data-testid="app-picker"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
    @click.self="emit('close')"
  >
    <div class="flex max-h-[70vh] w-[560px] flex-col rounded border border-slate-700 bg-slate-900 p-4">
      <div class="flex items-center justify-between">
        <h3 class="text-base font-medium text-slate-100">Installed applications</h3>
        <button
          type="button"
          data-testid="app-picker-close"
          class="text-sm text-slate-400 hover:text-slate-200"
          @click="emit('close')"
        >
          Close
        </button>
      </div>

      <input
        ref="searchInput"
        v-model="query"
        data-testid="app-picker-search"
        class="mt-2 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-100"
        placeholder="Search by name or path"
      />

      <p v-if="loading" data-testid="app-picker-loading" class="mt-2 text-sm text-slate-400">
        Reading the Start Menu…
      </p>
      <p v-else-if="error" data-testid="app-picker-error" class="mt-2 text-sm text-red-400">
        {{ error }}
      </p>
      <p
        v-else-if="filtered.length === 0"
        data-testid="app-picker-empty"
        class="mt-2 text-sm text-slate-500"
      >
        No installed application matches. Use Browse… for an executable outside the Start Menu.
      </p>
      <ul v-else data-testid="app-picker-list" class="mt-2 flex-1 space-y-1 overflow-auto">
        <li v-for="app in filtered" :key="app.exePath">
          <button
            type="button"
            data-testid="app-picker-item"
            class="block w-full rounded px-2 py-1 text-left text-sm text-slate-200 hover:bg-slate-800"
            @click="emit('select', app)"
          >
            <span class="font-medium">{{ app.name }}</span>
            <span class="block truncate text-xs text-slate-500">{{ app.exePath }}</span>
          </button>
        </li>
      </ul>
    </div>
  </div>
</template>
