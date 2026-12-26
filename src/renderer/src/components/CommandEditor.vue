<script setup lang="ts">
/**
 * Add or edit a Command item: name, shell (cmd.exe or Windows PowerShell),
 * the exact script, the working directory it starts in, whether it may run
 * without asking (autoRun), whether it outlives Aureon (keepRunning) and an
 * optional timeout.
 *
 * ADR 0008: editing the script clears the approval, so the next run asks
 * again. The editor unticks the box as you type and the main process does
 * the same on save, whatever the form sends.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { commandConfigurationSchema } from '@shared/schemas'
import type { CommandShell, WorkspaceItem } from '@shared/types'
import { api, describeError } from '../services/api'
import { problemsText, saveErrorMessage } from '../services/problems'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ workspaceId: string; item?: WorkspaceItem | null }>()

const emit = defineEmits<{
  (event: 'saved', item: WorkspaceItem): void
  (event: 'close'): void
}>()

const SHELLS: Array<{ value: CommandShell; label: string }> = [
  { value: 'cmd', label: 'Command Prompt (cmd.exe)' },
  { value: 'powershell', label: 'Windows PowerShell' }
]

const originalScript = computed(() => {
  const parsed = commandConfigurationSchema.safeParse(props.item?.configuration ?? {})
  return parsed.success ? parsed.data.script : ''
})

function initial(): {
  name: string
  shell: CommandShell
  script: string
  workingDirectory: string
  autoRun: boolean
  keepRunning: boolean
  timeoutMs: string
} {
  const parsed = commandConfigurationSchema.safeParse(props.item?.configuration ?? {})
  const configuration = parsed.success
    ? parsed.data
    : {
        shell: 'cmd' as CommandShell,
        script: '',
        workingDirectory: '',
        autoRun: false,
        keepRunning: true,
        timeoutMs: null as number | null
      }
  return {
    name: props.item?.name ?? '',
    shell: configuration.shell,
    script: configuration.script,
    workingDirectory: configuration.workingDirectory,
    autoRun: configuration.autoRun,
    keepRunning: configuration.keepRunning,
    timeoutMs: configuration.timeoutMs === null ? '' : String(configuration.timeoutMs)
  }
}

const form = reactive(initial())
const error = ref('')
const warnings = ref<string[]>([])
const busy = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)

const title = computed(() => (props.item ? 'Edit command' : 'Add command'))

/** True when the script no longer matches the saved one (only for an edit). */
const scriptChanged = computed(
  () => props.item !== null && props.item !== undefined && form.script.trim() !== originalScript.value
)

// An edited script is a new command: drop the approval as soon as it differs.
watch(
  () => form.script,
  () => {
    if (scriptChanged.value) form.autoRun = false
  }
)

async function browseWorkingDir(): Promise<void> {
  try {
    const picked = await api.items.pickFolder()
    if (picked !== null) form.workingDirectory = picked.path
  } catch (browseError) {
    error.value = describeError(browseError)
  }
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
  const script = form.script.trim()
  if (script === '') {
    error.value = 'A command needs a script.'
    return
  }

  const timeoutText = form.timeoutMs.trim()
  let timeoutMs: number | null = null
  if (timeoutText !== '') {
    if (!/^\d+$/.test(timeoutText) || Number(timeoutText) < 1) {
      error.value = 'Timeout must be a whole number of milliseconds, or blank for no timeout.'
      return
    }
    timeoutMs = Number(timeoutText)
  }

  const configuration = {
    shell: form.shell,
    script,
    workingDirectory: form.workingDirectory.trim(),
    autoRun: form.autoRun,
    keepRunning: form.keepRunning,
    timeoutMs
  }

  busy.value = true
  try {
    const validation = await api.items.validate('command', configuration)
    if (!validation.valid) {
      error.value = problemsText(validation.problems)
      return
    }
    warnings.value = validation.problems.map((problem) => problem.message)

    const saved = props.item
      ? await api.items.update(props.item.id, { name, configuration })
      : await api.items.create({
          workspaceId: props.workspaceId,
          itemType: 'command',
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
  if (event.key === 'Escape') emit('close')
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
    data-testid="command-editor"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    @click.self="emit('close')"
  >
    <form
      class="w-[600px] max-w-full rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50"
      @submit.prevent="submit"
    >
      <header class="flex items-center gap-3 border-b border-slate-800 px-5 py-4">
        <span class="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-amber-400/10 text-amber-300">
          <AppIcon name="terminal" class="h-5 w-5" />
        </span>
        <h2 class="text-base font-medium text-slate-100">{{ title }}</h2>
      </header>

      <div class="space-y-3 px-5 py-4">
        <label class="block text-sm text-slate-300">
          Name
          <input
            ref="nameInput"
            v-model="form.name"
            data-testid="command-editor-name"
            class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            placeholder="Run the dev server"
            maxlength="120"
          />
        </label>

        <label class="block text-sm text-slate-300">
          Shell
          <select
            v-model="form.shell"
            data-testid="command-editor-shell"
            class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            <option v-for="shell in SHELLS" :key="shell.value" :value="shell.value">
              {{ shell.label }}
            </option>
          </select>
        </label>

        <label class="block text-sm text-slate-300">
          Script
          <textarea
            v-model="form.script"
            data-testid="command-editor-script"
            rows="4"
            spellcheck="false"
            class="mt-1 w-full resize-y rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            placeholder="npm run dev"
          ></textarea>
        </label>
        <p class="text-xs text-slate-500">
          The script runs exactly as written, through the shell above. It is shown again before the
          first run.
        </p>

        <label class="block text-sm text-slate-300">
          Working directory <span class="text-xs text-slate-500">(optional)</span>
          <span class="mt-1 flex gap-2">
            <input
              v-model="form.workingDirectory"
              data-testid="command-editor-workdir"
              class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
              placeholder="C:/Users/USER/Documents/project"
            />
            <button
              type="button"
              data-testid="command-editor-workdir-browse"
              class="shrink-0 rounded-md border border-slate-700 px-2.5 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
              @click="browseWorkingDir"
            >
              Browse…
            </button>
          </span>
        </label>

        <div class="grid gap-3 sm:grid-cols-2">
          <label class="flex items-start gap-2 text-sm text-slate-300">
            <input
              v-model="form.autoRun"
              type="checkbox"
              data-testid="command-editor-autorun"
              class="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-950 accent-sky-500"
            />
            <span>
              Always allow
              <span class="block text-xs text-slate-500">
                Run without asking. Editing the script asks again.
              </span>
            </span>
          </label>

          <label class="flex items-start gap-2 text-sm text-slate-300">
            <input
              v-model="form.keepRunning"
              type="checkbox"
              data-testid="command-editor-keeprunning"
              class="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-950 accent-sky-500"
            />
            <span>
              Keep running after Aureon exits
              <span class="block text-xs text-slate-500">
                Off means the process ends when Aureon ends.
              </span>
            </span>
          </label>
        </div>

        <p
          v-if="scriptChanged"
          data-testid="command-editor-reapprove-hint"
          class="text-xs text-amber-300"
        >
          The script changed, so this command will ask before it runs again.
        </p>

        <label class="block text-sm text-slate-300">
          Timeout <span class="text-xs text-slate-500">(ms, blank = no timeout)</span>
          <input
            v-model="form.timeoutMs"
            data-testid="command-editor-timeout"
            inputmode="numeric"
            class="mt-1 block w-40 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            placeholder="No timeout"
          />
        </label>

        <p v-if="error" data-testid="command-editor-error" class="text-sm text-red-400">
          {{ error }}
        </p>
        <p
          v-for="warning in warnings"
          :key="warning"
          data-testid="command-editor-warning"
          class="text-xs text-amber-300"
        >
          {{ warning }}
        </p>
      </div>

      <footer class="flex justify-end gap-2 border-t border-slate-800 px-5 py-3">
        <button
          type="button"
          data-testid="command-editor-cancel"
          class="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          type="submit"
          data-testid="command-editor-save"
          :disabled="busy"
          class="rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          {{ props.item ? 'Save changes' : 'Add command' }}
        </button>
      </footer>
    </form>
  </div>
</template>
