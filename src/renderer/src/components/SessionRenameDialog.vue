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
  <Transition name="dialog" appear>
    <div
      data-testid="session-rename-dialog"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      @click.self="emit('close')"
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="session-rename-heading"
        class="aureon-dialog w-[420px] max-w-full overflow-hidden"
        @submit.prevent="submit"
      >
        <header class="border-b border-[var(--aureon-border)] px-5 py-4">
          <h2 id="session-rename-heading" class="text-base font-semibold tracking-[-0.015em] text-slate-100">
            Rename session
          </h2>
        </header>

        <div class="space-y-3 px-5 py-4">
          <label class="block text-sm font-medium text-slate-300">
            Name
            <input
              ref="inputEl"
              v-model="name"
              data-testid="session-rename-input"
              maxlength="120"
              class="aureon-input mt-1.5 w-full px-3 py-2 text-sm font-normal"
            />
          </label>

          <p v-if="error" data-testid="session-rename-error" class="text-sm text-red-400">
            {{ error }}
          </p>
        </div>

        <footer class="flex justify-end gap-2 border-t border-[var(--aureon-border)] px-5 py-3">
          <button
            type="button"
            data-testid="session-rename-cancel"
            class="aureon-btn-secondary px-3.5 py-1.5 text-sm"
            @click="emit('close')"
          >
            Cancel
          </button>
          <button
            type="submit"
            data-testid="session-rename-submit"
            :disabled="busy"
            class="aureon-btn-primary px-4 py-1.5 text-sm"
          >
            {{ busy ? 'Saving…' : 'Save name' }}
          </button>
        </footer>
      </form>
    </div>
  </Transition>
</template>
