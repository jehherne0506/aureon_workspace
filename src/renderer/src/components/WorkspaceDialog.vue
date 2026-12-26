<script setup lang="ts">
/**
 * One dialog for creating and editing a Workspace: name, description, icon
 * key and accent key. It talks to the main process directly and hands the
 * saved Workspace back through the `saved` event.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { Workspace } from '@shared/types'
import { api, describeError } from '../services/api'
import {
  WORKSPACE_ACCENTS,
  WORKSPACE_ICONS,
  chipStyle,
  iconKeyFor
} from '../ui/workspaceStyle'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  mode: 'create' | 'edit'
  workspace?: Workspace | null
}>()

const emit = defineEmits<{
  (event: 'saved', workspace: Workspace): void
  (event: 'close'): void
}>()

const form = reactive({
  name: props.workspace?.name ?? '',
  description: props.workspace?.description ?? '',
  icon: iconKeyFor(props.workspace?.icon ?? 'folder'),
  accent: props.workspace?.accent ?? 'slate'
})

const error = ref('')
const busy = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)

const title = computed(() => (props.mode === 'create' ? 'New workspace' : 'Edit workspace'))
const submitLabel = computed(() => (props.mode === 'create' ? 'Create workspace' : 'Save changes'))
const previewStyle = computed(() => chipStyle(form.icon, form.accent))

async function submit(): Promise<void> {
  if (busy.value) return
  error.value = ''
  const name = form.name.trim()
  if (name === '') {
    error.value = 'A name is required.'
    return
  }

  busy.value = true
  try {
    const payload = {
      name,
      description: form.description.trim(),
      icon: form.icon,
      accent: form.accent
    }
    const saved =
      props.mode === 'create'
        ? await api.workspaces.create(payload)
        : await api.workspaces.update(String(props.workspace?.id), payload)
    emit('saved', saved)
  } catch (submitError) {
    error.value = describeError(submitError)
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
    data-testid="workspace-dialog"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    @click.self="emit('close')"
  >
    <form
      class="w-[480px] max-w-full rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50"
      @submit.prevent="submit"
    >
      <header class="flex items-center gap-3 border-b border-slate-800 px-5 py-4">
        <span class="grid h-10 w-10 shrink-0 place-items-center rounded-lg" :style="previewStyle">
          <AppIcon :name="form.icon" class="h-5 w-5" />
        </span>
        <h2 class="text-base font-medium text-slate-100">{{ title }}</h2>
      </header>

      <div class="space-y-4 px-5 py-4">
        <label class="block text-sm text-slate-300">
          Name
          <input
            ref="nameInput"
            v-model="form.name"
            data-testid="workspace-dialog-name"
            class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            placeholder="Development"
            maxlength="120"
          />
        </label>

        <label class="block text-sm text-slate-300">
          Description
          <textarea
            v-model="form.description"
            data-testid="workspace-dialog-description"
            rows="2"
            class="mt-1 w-full resize-none rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            placeholder="What this workspace is for (optional)"
            maxlength="2000"
          ></textarea>
        </label>

        <div class="grid grid-cols-2 gap-4">
          <label class="block text-sm text-slate-300">
            Icon
            <select
              v-model="form.icon"
              data-testid="workspace-dialog-icon"
              class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option v-for="icon in WORKSPACE_ICONS" :key="icon" :value="icon">{{ icon }}</option>
            </select>
          </label>
          <label class="block text-sm text-slate-300">
            Accent
            <select
              v-model="form.accent"
              data-testid="workspace-dialog-accent"
              class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
            >
              <option v-for="accent in WORKSPACE_ACCENTS" :key="accent.key" :value="accent.key">
                {{ accent.key }}
              </option>
            </select>
          </label>
        </div>

        <p v-if="error" data-testid="workspace-dialog-error" class="text-sm text-red-400">
          {{ error }}
        </p>
      </div>

      <footer class="flex justify-end gap-2 border-t border-slate-800 px-5 py-3">
        <button
          type="button"
          data-testid="workspace-dialog-cancel"
          class="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          type="submit"
          data-testid="workspace-dialog-save"
          :disabled="busy"
          class="rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          {{ submitLabel }}
        </button>
      </footer>
    </form>
  </div>
</template>
