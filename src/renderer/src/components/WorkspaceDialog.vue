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
  <Transition name="dialog" appear>
    <div
      data-testid="workspace-dialog"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      @click.self="emit('close')"
    >
      <form
        class="aureon-dialog w-[480px] max-w-full overflow-hidden"
        @submit.prevent="submit"
      >
        <header class="flex items-center gap-3 border-b border-[var(--aureon-border)] px-5 py-4">
          <span class="grid h-10 w-10 shrink-0 place-items-center rounded-lg" :style="previewStyle">
            <AppIcon :name="form.icon" class="h-5 w-5" />
          </span>
          <h2 class="text-base font-semibold tracking-[-0.015em] text-slate-100">{{ title }}</h2>
        </header>

        <div class="space-y-4 px-5 py-4">
          <label class="block text-sm font-medium text-slate-300">
            Name
            <input
              ref="nameInput"
              v-model="form.name"
              data-testid="workspace-dialog-name"
              class="aureon-input mt-1.5 w-full px-3 py-2 text-sm font-normal"
              placeholder="Development"
              maxlength="120"
            />
          </label>

          <label class="block text-sm font-medium text-slate-300">
            Description
            <textarea
              v-model="form.description"
              data-testid="workspace-dialog-description"
              rows="2"
              class="aureon-input mt-1.5 w-full resize-none px-3 py-2 text-sm font-normal"
              placeholder="What this workspace is for (optional)"
              maxlength="2000"
            ></textarea>
          </label>

          <div class="grid grid-cols-2 gap-4">
            <label class="block text-sm font-medium text-slate-300">
              Icon
              <select
                v-model="form.icon"
                data-testid="workspace-dialog-icon"
                class="aureon-input mt-1.5 w-full px-3 py-2 text-sm font-normal"
              >
                <option v-for="icon in WORKSPACE_ICONS" :key="icon" :value="icon">{{ icon }}</option>
              </select>
            </label>
            <label class="block text-sm font-medium text-slate-300">
              Accent
              <select
                v-model="form.accent"
                data-testid="workspace-dialog-accent"
                class="aureon-input mt-1.5 w-full px-3 py-2 text-sm font-normal"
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

        <footer class="flex justify-end gap-2 border-t border-[var(--aureon-border)] px-5 py-3">
          <button
            type="button"
            data-testid="workspace-dialog-cancel"
            class="aureon-btn-secondary px-3.5 py-1.5 text-sm"
            @click="emit('close')"
          >
            Cancel
          </button>
          <button
            type="submit"
            data-testid="workspace-dialog-save"
            :disabled="busy"
            class="aureon-btn-primary px-4 py-1.5 text-sm"
          >
            {{ submitLabel }}
          </button>
        </footer>
      </form>
    </div>
  </Transition>
</template>
