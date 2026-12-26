<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type {
  InstalledApp,
  LaunchResult,
  LaunchStatus,
  WorkspaceDetail,
  WorkspaceItem
} from '@shared/types'
import InstalledAppPicker from '../components/InstalledAppPicker.vue'
import { api, describeError } from '../services/api'

const props = defineProps<{ id: string }>()

const workspace = ref<WorkspaceDetail | null>(null)
const loadError = ref('')

const form = reactive({ name: '', exePath: '', args: '', workingDir: '' })
const formError = ref('')
const saving = ref(false)
const pickerOpen = ref(false)

function chooseInstalledApp(app: InstalledApp): void {
  form.name = app.name
  form.exePath = app.exePath
  pickerOpen.value = false
}

const launching = ref(false)
const pendingLaunchId = ref<string | null>(null)
const launchError = ref('')
const result = ref<LaunchResult | null>(null)

async function load(): Promise<void> {
  loadError.value = ''
  try {
    workspace.value = await api.workspaces.get(props.id)
  } catch (error) {
    loadError.value = describeError(error)
  }
}

function parseArgs(text: string): string[] {
  const trimmed = text.trim()
  return trimmed === '' ? [] : trimmed.split(/\s+/)
}

async function browseExecutable(): Promise<void> {
  try {
    const picked = await api.items.pickExecutable()
    if (picked !== null) form.exePath = picked.path
  } catch (error) {
    formError.value = describeError(error)
  }
}

async function addApplication(): Promise<void> {
  if (workspace.value === null || saving.value) return
  formError.value = ''
  saving.value = true
  try {
    await api.items.create({
      workspaceId: workspace.value.id,
      itemType: 'application',
      name: form.name,
      configuration: {
        exePath: form.exePath,
        args: parseArgs(form.args),
        workingDir: form.workingDir,
        delayMs: 0
      }
    })
    form.name = ''
    form.exePath = ''
    form.args = ''
    form.workingDir = ''
    await load()
  } catch (error) {
    formError.value = describeError(error)
  } finally {
    saving.value = false
  }
}

async function launch(): Promise<void> {
  if (workspace.value === null || launching.value) return
  launchError.value = ''
  result.value = null
  launching.value = true
  try {
    const started = await api.launch.start({ workspaceId: workspace.value.id })
    pendingLaunchId.value = started.launchId
  } catch (error) {
    launching.value = false
    launchError.value = describeError(error)
  }
}

let stopListening: (() => void) | null = null

onMounted(() => {
  stopListening = api.events.onLaunchResult((launchResult) => {
    if (!launching.value) return
    if (pendingLaunchId.value !== null && launchResult.launchId !== pendingLaunchId.value) return
    result.value = launchResult
    launching.value = false
    pendingLaunchId.value = null
    void load()
  })
  void load()
})

onBeforeUnmount(() => {
  stopListening?.()
  stopListening = null
})

function itemSummary(item: WorkspaceItem): string {
  const exePath = item.configuration.exePath
  const args = item.configuration.args
  const pathText = typeof exePath === 'string' ? exePath : ''
  const argText = Array.isArray(args) ? args.map(String).join(' ') : ''
  return argText === '' ? pathText : `${pathText} ${argText}`
}

function statusLabel(status: LaunchStatus): string {
  switch (status) {
    case 'completed':
      return 'Completed'
    case 'partially-completed':
      return 'Partially completed'
    case 'failed':
      return 'Failed'
    case 'cancelled':
      return 'Cancelled'
  }
}
</script>

<template>
  <div class="space-y-6">
    <router-link
      :to="{ name: 'workspaces' }"
      class="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
    >
      ← Workspaces
    </router-link>

    <p v-if="loadError" data-testid="workspace-error" class="text-sm text-red-400">
      {{ loadError }}
    </p>

    <template v-if="workspace !== null">
      <header class="space-y-1">
        <h2 data-testid="workspace-title" class="text-lg font-medium text-slate-100">
          {{ workspace.name }}
        </h2>
        <p v-if="workspace.description" class="text-sm text-slate-400">
          {{ workspace.description }}
        </p>
      </header>

      <section class="space-y-2">
        <h3 class="text-base font-medium text-slate-200">Items</h3>
        <p v-if="workspace.items.length === 0" data-testid="items-empty" class="text-sm text-slate-500">
          No items yet. Add an application below.
        </p>
        <ul v-else data-testid="item-list" class="space-y-1">
          <li
            v-for="item in workspace.items"
            :key="item.id"
            class="rounded border border-slate-800 px-3 py-2 text-sm text-slate-200"
          >
            <span class="font-medium">{{ item.name }}</span>
            <span class="ml-2 text-slate-500">({{ item.itemType }})</span>
            <div class="text-xs text-slate-400">{{ itemSummary(item) }}</div>
          </li>
        </ul>
      </section>

      <section class="space-y-2">
        <button
          type="button"
          data-testid="launch-button"
          :disabled="launching"
          class="rounded bg-sky-500 px-3 py-1 text-sm font-medium text-slate-950 disabled:opacity-50"
          @click="launch"
        >
          {{ launching ? 'Launching…' : 'Launch' }}
        </button>
        <p v-if="launchError" class="text-sm text-red-400">{{ launchError }}</p>
      </section>

      <section
        v-if="result !== null"
        data-testid="launch-result"
        class="space-y-2 rounded border border-slate-800 p-3"
      >
        <h3 class="text-base font-medium text-slate-200">Launch result</h3>
        <p data-testid="launch-summary" class="text-sm text-slate-300">
          {{ result.counts.opened }} opened, {{ result.counts.failed }} failed —
          {{ statusLabel(result.status) }}
        </p>
        <ul class="space-y-1">
          <li
            v-for="step in result.steps"
            :key="step.stepIndex"
            :data-step-state="step.state"
            class="text-sm"
            :class="step.state === 'failed' ? 'text-red-400' : 'text-slate-300'"
          >
            {{ step.name }} — {{ step.state }}
            <span v-if="step.message"> — {{ step.message }}</span>
            <span v-if="step.error" class="text-xs"> [{{ step.error.code }}]</span>
          </li>
        </ul>
      </section>

      <section class="max-w-lg space-y-3 rounded border border-slate-800 p-4">
        <div class="flex items-center justify-between">
          <h3 class="text-base font-medium text-slate-200">Add application</h3>
          <button
            type="button"
            data-testid="pick-app-button"
            class="rounded border border-slate-600 px-2 py-1 text-sm text-slate-200"
            @click="pickerOpen = true"
          >
            Pick installed app…
          </button>
        </div>
        <form class="space-y-2" @submit.prevent="addApplication">
          <label class="block text-sm text-slate-300">
            Name
            <input
              v-model="form.name"
              data-testid="app-name-input"
              class="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
              placeholder="Notepad"
            />
          </label>
          <label class="block text-sm text-slate-300">
            Executable path
            <span class="flex gap-2">
              <input
                v-model="form.exePath"
                data-testid="app-exe-input"
                class="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
                placeholder="C:/Windows/System32/notepad.exe"
              />
              <button
                type="button"
                data-testid="app-browse-button"
                class="mt-1 shrink-0 rounded border border-slate-600 px-2 py-1 text-sm text-slate-200"
                @click="browseExecutable"
              >
                Browse…
              </button>
            </span>
          </label>
          <label class="block text-sm text-slate-300">
            Arguments (space-separated)
            <input
              v-model="form.args"
              data-testid="app-args-input"
              class="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
              placeholder="Optional"
            />
          </label>
          <label class="block text-sm text-slate-300">
            Working directory
            <input
              v-model="form.workingDir"
              data-testid="app-workdir-input"
              class="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
              placeholder="Optional"
            />
          </label>
          <button
            type="submit"
            data-testid="add-application-button"
            :disabled="saving"
            class="rounded bg-slate-200 px-3 py-1 text-sm font-medium text-slate-900 disabled:opacity-50"
          >
            Add application
          </button>
          <p v-if="formError" data-testid="app-error" class="text-sm text-red-400">
            {{ formError }}
          </p>
        </form>
      </section>
    </template>

    <InstalledAppPicker
      v-if="pickerOpen"
      @select="chooseInstalledApp"
      @close="pickerOpen = false"
    />
  </div>
</template>
