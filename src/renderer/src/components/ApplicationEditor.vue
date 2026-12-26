<script setup lang="ts">
/**
 * Add or edit an Application item: name, executable path (Browse or the
 * installed-app picker), arguments one per line, working directory and a
 * delay. Shape problems from items:validate stop the save; a path that is
 * not on disk yet is only a warning, so a not-yet-installed app can be saved
 * and marked in the list.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { applicationConfigurationSchema } from '@shared/schemas'
import type { InstalledApp, WorkspaceItem } from '@shared/types'
import { api, describeError } from '../services/api'
import { problemsText, saveErrorMessage } from '../services/problems'
import AppIcon from './AppIcon.vue'
import InstalledAppPicker from './InstalledAppPicker.vue'

const props = defineProps<{ workspaceId: string; item?: WorkspaceItem | null }>()

const emit = defineEmits<{
  (event: 'saved', item: WorkspaceItem): void
  (event: 'close'): void
}>()

function initial(): {
  name: string
  exePath: string
  argsText: string
  workingDir: string
  delayMs: string
} {
  const parsed = applicationConfigurationSchema.safeParse(props.item?.configuration ?? {})
  const configuration = parsed.success
    ? parsed.data
    : { exePath: '', args: [] as string[], workingDir: '', delayMs: 0 }
  return {
    name: props.item?.name ?? '',
    exePath: configuration.exePath,
    argsText: configuration.args.join('\n'),
    workingDir: configuration.workingDir,
    delayMs: String(configuration.delayMs)
  }
}

const form = reactive(initial())
const error = ref('')
const warnings = ref<string[]>([])
const busy = ref(false)
const pickerOpen = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)

const title = computed(() => (props.item ? 'Edit application' : 'Add application'))

function parseArgs(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
}

async function browseExecutable(): Promise<void> {
  try {
    const picked = await api.items.pickExecutable()
    if (picked !== null) form.exePath = picked.path
  } catch (browseError) {
    error.value = describeError(browseError)
  }
}

async function browseWorkingDir(): Promise<void> {
  try {
    const picked = await api.items.pickFolder()
    if (picked !== null) form.workingDir = picked.path
  } catch (browseError) {
    error.value = describeError(browseError)
  }
}

function chooseInstalledApp(app: InstalledApp): void {
  if (form.name.trim() === '') form.name = app.name
  form.exePath = app.exePath
  pickerOpen.value = false
}

async function submit(): Promise<void> {
  if (busy.value) return
  error.value = ''
  warnings.value = []

  const name = form.name.trim()
  if (name === '') {
    error.value = 'A name is required.'
    return
  }

  const delayText = form.delayMs.trim() === '' ? '0' : form.delayMs.trim()
  if (!/^\d+$/.test(delayText)) {
    error.value = 'Delay must be a whole number from 0 to 10000.'
    return
  }

  const configuration = {
    exePath: form.exePath.trim(),
    args: parseArgs(form.argsText),
    workingDir: form.workingDir.trim(),
    delayMs: Number(delayText)
  }

  busy.value = true
  try {
    const validation = await api.items.validate('application', configuration)
    if (!validation.valid) {
      error.value = problemsText(validation.problems)
      return
    }
    warnings.value = validation.problems.map((problem) => problem.message)

    const saved = props.item
      ? await api.items.update(props.item.id, { name, configuration })
      : await api.items.create({
          workspaceId: props.workspaceId,
          itemType: 'application',
          name,
          configuration
        })
    emit('saved', saved)
  } catch (submitError) {
    error.value = saveErrorMessage(submitError)
  } finally {
    busy.value = false
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && !pickerOpen.value) emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void nextTick(() => nameInput.value?.focus())
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div
    data-testid="application-editor"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    @click.self="emit('close')"
  >
    <form
      class="w-[560px] max-w-full rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50"
      @submit.prevent="submit"
    >
      <header class="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
        <div class="flex items-center gap-3">
          <span class="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-sky-500/15 text-sky-400">
            <AppIcon name="app-window" class="h-5 w-5" />
          </span>
          <h2 class="text-base font-medium text-slate-100">{{ title }}</h2>
        </div>
        <button
          type="button"
          data-testid="app-editor-pick-installed"
          class="rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
          @click="pickerOpen = true"
        >
          Pick installed app…
        </button>
      </header>

      <div class="space-y-3 px-5 py-4">
        <label class="block text-sm text-slate-300">
          Name
          <input
            ref="nameInput"
            v-model="form.name"
            data-testid="app-editor-name"
            class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            placeholder="Notepad"
            maxlength="120"
          />
        </label>

        <label class="block text-sm text-slate-300">
          Executable path
          <span class="mt-1 flex gap-2">
            <input
              v-model="form.exePath"
              data-testid="app-editor-exe"
              class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
              placeholder="C:/Windows/System32/notepad.exe"
            />
            <button
              type="button"
              data-testid="app-editor-exe-browse"
              class="shrink-0 rounded-md border border-slate-700 px-2.5 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
              @click="browseExecutable"
            >
              Browse…
            </button>
          </span>
        </label>

        <label class="block text-sm text-slate-300">
          Arguments <span class="text-xs text-slate-500">(one per line)</span>
          <textarea
            v-model="form.argsText"
            data-testid="app-editor-args"
            rows="3"
            class="mt-1 w-full resize-y rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            placeholder="C:/Users/USER/Documents/notes.txt"
          ></textarea>
        </label>

        <label class="block text-sm text-slate-300">
          Working directory <span class="text-xs text-slate-500">(optional)</span>
          <span class="mt-1 flex gap-2">
            <input
              v-model="form.workingDir"
              data-testid="app-editor-workdir"
              class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
              placeholder="C:/Users/USER/Documents"
            />
            <button
              type="button"
              data-testid="app-editor-workdir-browse"
              class="shrink-0 rounded-md border border-slate-700 px-2.5 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
              @click="browseWorkingDir"
            >
              Browse…
            </button>
          </span>
        </label>

        <label class="block text-sm text-slate-300">
          Delay before opening <span class="text-xs text-slate-500">(ms, 0–10000)</span>
          <input
            v-model="form.delayMs"
            data-testid="app-editor-delay"
            inputmode="numeric"
            class="mt-1 w-32 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
            placeholder="0"
          />
        </label>

        <p v-if="error" data-testid="app-editor-error" class="text-sm text-red-400">
          {{ error }}
        </p>
        <p
          v-for="warning in warnings"
          :key="warning"
          data-testid="app-editor-warning"
          class="text-xs text-amber-300"
        >
          {{ warning }}
        </p>
      </div>

      <footer class="flex justify-end gap-2 border-t border-slate-800 px-5 py-3">
        <button
          type="button"
          data-testid="app-editor-cancel"
          class="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          type="submit"
          data-testid="app-editor-save"
          :disabled="busy"
          class="rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          {{ props.item ? 'Save changes' : 'Add application' }}
        </button>
      </footer>
    </form>

    <InstalledAppPicker
      v-if="pickerOpen"
      @select="chooseInstalledApp"
      @close="pickerOpen = false"
    />
  </div>
</template>
