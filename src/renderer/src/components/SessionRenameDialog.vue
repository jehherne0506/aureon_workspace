<script setup lang="ts">
/**
 * Modal dialog to rename an existing Session.
 */
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Session } from '@shared/types'
import { api, describeError } from '../services/api'

const props = defineProps<{
  sessionId: string
  currentName: string
}>()

const emit = defineEmits<{
  saved: [session: Session]
  close: []
}>()

const name = ref(props.currentName)
const error = ref('')
const busy = ref(false)
const inputEl = ref<HTMLInputElement | null>(null)

async function submit(): Promise<void> {
  if (busy.value) return
  error.value = ''
  const trimmed = name.value.trim()
  if (trimmed === '') {
    error.value = 'A session name is required.'
    return
  }

  busy.value = true
  try {
    const updated = await api.sessions.rename(props.sessionId, trimmed)
    emit('saved', updated)
  } catch (renameError) {
    error.value = describeError(renameError)
  } finally {
    busy.value = false
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void nextTick(() => {
    inputEl.value?.focus()
    inputEl.value?.select()
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div
    data-testid="session-rename-dialog"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    @click.self="emit('close')"
  >
    <form
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-rename-heading"
      class="w-[420px] max-w-full rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50"
      @submit.prevent="submit"
    >
      <header class="border-b border-slate-800 px-5 py-4">
        <h2 id="session-rename-heading" class="text-base font-medium text-slate-100">
          Rename session
        </h2>
      </header>

      <div class="space-y-3 px-5 py-4">
        <label class="block text-sm text-slate-300">
          Name
          <input
            ref="inputEl"
            v-model="name"
            data-testid="session-rename-input"
            maxlength="120"
            class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
          />
        </label>

        <p v-if="error" data-testid="session-rename-error" class="text-sm text-red-400">
          {{ error }}
        </p>
      </div>

      <footer class="flex justify-end gap-2 border-t border-slate-800 px-5 py-3">
        <button
          type="button"
          data-testid="session-rename-cancel"
          class="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          type="submit"
          data-testid="session-rename-submit"
          :disabled="busy"
          class="rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          {{ busy ? 'Saving…' : 'Save name' }}
        </button>
      </footer>
    </form>
  </div>
</template>
