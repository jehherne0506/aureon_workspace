<script setup lang="ts">
/**
 * Add or edit a Folder item: display name, absolute path (Browse) and an
 * optional description. A relative path is rejected; a path that is not on
 * disk yet is a warning and may still be saved (the list marks it).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { folderConfigurationSchema } from '@shared/schemas'
import type { WorkspaceItem } from '@shared/types'
import { api, describeError } from '../services/api'
import { problemsText, saveErrorMessage } from '../services/problems'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ workspaceId: string; item?: WorkspaceItem | null }>()

const emit = defineEmits<{
  (event: 'saved', item: WorkspaceItem): void
  (event: 'close'): void
}>()

function initial(): { name: string; path: string; description: string } {
  const parsed = folderConfigurationSchema.safeParse(props.item?.configuration ?? {})
  return {
    name: props.item?.name ?? '',
    path: parsed.success ? parsed.data.path : '',
    description: parsed.success ? parsed.data.description : ''
  }
}

const form = reactive(initial())
const error = ref('')
const warnings = ref<string[]>([])
const busy = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)

const title = computed(() => (props.item ? 'Edit folder' : 'Add folder'))

async function browse(): Promise<void> {
  try {
    const picked = await api.items.pickFolder()
    if (picked !== null) form.path = picked.path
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

  const configuration = { path: form.path.trim(), description: form.description.trim() }

  busy.value = true
  try {
    const validation = await api.items.validate('folder', configuration)
    if (!validation.valid) {
      error.value = problemsText(validation.problems)
      return
    }
    warnings.value = validation.problems.map((problem) => problem.message)

    const saved = props.item
      ? await api.items.update(props.item.id, { name, configuration })
      : await api.items.create({
          workspaceId: props.workspaceId,
          itemType: 'folder',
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
    data-testid="folder-editor"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    @click.self="emit('close')"
  >
    <form
      class="w-[520px] max-w-full rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50"
      @submit.prevent="submit"
    >
      <header class="flex items-center gap-3 border-b border-slate-800 px-5 py-4">
        <span class="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-amber-400/10 text-amber-300">
          <AppIcon name="folder" class="h-5 w-5" />
        </span>
        <h2 class="text-base font-medium text-slate-100">{{ title }}</h2>
      </header>

      <div class="space-y-3 px-5 py-4">
        <label class="block text-sm text-slate-300">
          Display name
          <input
            ref="nameInput"
            v-model="form.name"
            data-testid="folder-editor-name"
            class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            placeholder="Personal portfolio"
            maxlength="120"
          />
        </label>

        <label class="block text-sm text-slate-300">
          Path
          <span class="mt-1 flex gap-2">
            <input
              v-model="form.path"
              data-testid="folder-editor-path"
              class="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
              placeholder="C:/Users/USER/Documents/Web Dev/personal-portfolio"
            />
            <button
              type="button"
              data-testid="folder-editor-browse"
              class="shrink-0 rounded-md border border-slate-700 px-2.5 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
              @click="browse"
            >
              Browse…
            </button>
          </span>
        </label>

        <label class="block text-sm text-slate-300">
          Description <span class="text-xs text-slate-500">(optional)</span>
          <input
            v-model="form.description"
            data-testid="folder-editor-description"
            class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            placeholder="What lives in this folder"
            maxlength="2000"
          />
        </label>

        <p v-if="error" data-testid="folder-editor-error" class="text-sm text-red-400">
          {{ error }}
        </p>
        <p
          v-for="warning in warnings"
          :key="warning"
          data-testid="folder-editor-warning"
          class="text-xs text-amber-300"
        >
          {{ warning }}
        </p>
      </div>

      <footer class="flex justify-end gap-2 border-t border-slate-800 px-5 py-3">
        <button
          type="button"
          data-testid="folder-editor-cancel"
          class="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          type="submit"
          data-testid="folder-editor-save"
          :disabled="busy"
          class="rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          {{ props.item ? 'Save changes' : 'Add folder' }}
        </button>
      </footer>
    </form>
  </div>
</template>
