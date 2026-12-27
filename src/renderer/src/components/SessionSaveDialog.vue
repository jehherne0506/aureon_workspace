<script setup lang="ts">
/**
 * Dialog to save a new Session from the current Workspace.
 *
 * Pre-fills a suggested name ("<Workspace> — <d MMM>"), offers quick-pick
 * alternatives (including the current objective when set), and shows a summary
 * of the items and Note that will be frozen into this Session.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { Session, WorkspaceDetail } from '@shared/types'
import { api, describeError } from '../services/api'
import { excerpt, itemCountLabel } from '../services/format'
import {
  countSnapshotBreakdown,
  suggestSessionName,
  suggestSessionNames
} from '../services/sessionView'
import { chipStyle } from '../ui/workspaceStyle'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  workspace: WorkspaceDetail
}>()

const emit = defineEmits<{
  saved: [session: Session]
  close: []
}>()

const now = new Date()

const suggestions = computed(() =>
  suggestSessionNames(props.workspace.name, props.workspace.note?.currentObjective ?? '', now)
)

const form = reactive({
  name: suggestSessionName(props.workspace.name, now),
  description: ''
})

const error = ref('')
const busy = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)

const breakdown = computed(() => countSnapshotBreakdown(props.workspace.items))

const hasNoteContent = computed(() => {
  const note = props.workspace.note
  if (note === null) return false
  return (
    note.currentObjective.trim() !== '' ||
    note.nextAction.trim() !== '' ||
    note.content.trim() !== ''
  )
})

const noteSummary = computed(() => {
  const note = props.workspace.note
  if (note === null || !hasNoteContent.value) return 'No note saved yet'
  if (note.currentObjective.trim() !== '') {
    return `Objective: ${excerpt(note.currentObjective, 68)}`
  }
  if (note.nextAction.trim() !== '') {
    return `Next actions included`
  }
  return `Note: ${excerpt(note.content, 68)}`
})

const kindChips = computed(() => {
  const b = breakdown.value
  const chips: Array<{ label: string; icon: string }> = []
  if (b.applications > 0) {
    chips.push({
      label: b.applications === 1 ? '1 application' : `${b.applications} applications`,
      icon: 'app-window'
    })
  }
  if (b.folders > 0) {
    chips.push({
      label: b.folders === 1 ? '1 folder' : `${b.folders} folders`,
      icon: 'folder'
    })
  }
  if (b.websites > 0) {
    chips.push({
      label: b.websites === 1 ? '1 website' : `${b.websites} websites`,
      icon: 'globe'
    })
  }
  if (b.commands > 0) {
    chips.push({
      label: b.commands === 1 ? '1 command' : `${b.commands} commands`,
      icon: 'terminal'
    })
  }
  return chips
})

function pickSuggestion(value: string): void {
  form.name = value
  error.value = ''
  void nextTick(() => nameInput.value?.focus())
}

async function submit(): Promise<void> {
  if (busy.value) return
  error.value = ''
  const name = form.name.trim()
  if (name === '') {
    error.value = 'A session name is required.'
    return
  }

  busy.value = true
  try {
    const description = form.description.trim()
    const created = await api.sessions.create({
      workspaceId: props.workspace.id,
      name,
      ...(description !== '' ? { description } : {})
    })
    emit('saved', created)
  } catch (submitError) {
    error.value = describeError(submitError)
  } finally {
    busy.value = false
  }
}

function onDescriptionKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault()
    void submit()
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void nextTick(() => {
    nameInput.value?.focus()
    nameInput.value?.select()
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div
    data-testid="session-save-dialog"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    @click.self="emit('close')"
  >
    <form
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-save-heading"
      class="w-[500px] max-w-full rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50"
      @submit.prevent="submit"
    >
      <header class="flex items-center gap-3 border-b border-slate-800 px-5 py-4">
        <span
          class="grid h-10 w-10 shrink-0 place-items-center rounded-lg"
          :style="chipStyle(workspace.icon, workspace.accent)"
        >
          <AppIcon :name="workspace.icon" class="h-5 w-5" />
        </span>
        <div class="min-w-0">
          <h2 id="session-save-heading" class="text-base font-medium text-slate-100">
            Save session
          </h2>
          <p class="truncate text-xs text-slate-400">
            Freezes a snapshot of {{ workspace.name }} as it stands right now.
          </p>
        </div>
      </header>

      <div class="space-y-4 px-5 py-4">
        <div>
          <label class="block text-sm text-slate-300">
            Session name
            <input
              ref="nameInput"
              v-model="form.name"
              data-testid="session-save-name"
              maxlength="120"
              placeholder="Development — 27 Dec"
              class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            />
          </label>

          <div v-if="suggestions.length > 1" class="mt-2 flex flex-wrap items-center gap-1.5">
            <span class="text-[11px] text-slate-500">Suggestions:</span>
            <button
              v-for="suggestion in suggestions"
              :key="suggestion"
              type="button"
              data-testid="session-save-suggestion"
              class="max-w-full truncate rounded-full border px-2.5 py-0.5 text-xs transition-colors"
              :class="
                form.name.trim() === suggestion
                  ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                  : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
              "
              @click="pickSuggestion(suggestion)"
            >
              {{ suggestion }}
            </button>
          </div>
        </div>

        <label class="block text-sm text-slate-300">
          Description
          <span class="ml-1 text-xs font-normal text-slate-500">(optional)</span>
          <textarea
            v-model="form.description"
            data-testid="session-save-description"
            rows="2"
            maxlength="2000"
            placeholder="Context for why you saved this session…"
            class="mt-1 w-full resize-none rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            @keydown="onDescriptionKeydown"
          ></textarea>
        </label>

        <!-- Snapshot preview card -->
        <section
          data-testid="session-save-preview"
          class="space-y-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3.5 py-3"
        >
          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="flex items-center gap-1.5 font-medium text-slate-300">
              <AppIcon name="lock" class="h-3.5 w-3.5 text-sky-400" />
              Frozen snapshot
            </span>
            <span class="text-slate-400">
              {{ itemCountLabel(breakdown.total) }}
              <template v-if="breakdown.disabled > 0">
                ({{ breakdown.enabled }} enabled, {{ breakdown.disabled }} off)
              </template>
            </span>
          </div>

          <div v-if="kindChips.length > 0" class="flex flex-wrap gap-1.5">
            <span
              v-for="chip in kindChips"
              :key="chip.label"
              class="inline-flex items-center gap-1 rounded bg-slate-800/80 px-2 py-0.5 text-[11px] text-slate-300"
            >
              <AppIcon :name="chip.icon" class="h-3 w-3 text-slate-400" />
              {{ chip.label }}
            </span>
          </div>
          <p v-else class="text-xs text-slate-500">
            This workspace currently has no items configured.
          </p>

          <p class="truncate text-xs text-slate-400">
            {{ noteSummary }}
          </p>
          <p class="text-[11px] text-slate-500">
            Later edits to {{ workspace.name }} will never change this saved session.
          </p>
        </section>

        <p v-if="error" data-testid="session-save-error" class="text-sm text-red-400">
          {{ error }}
        </p>
      </div>

      <footer class="flex justify-end gap-2 border-t border-slate-800 px-5 py-3">
        <button
          type="button"
          data-testid="session-save-cancel"
          class="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          type="submit"
          data-testid="session-save-submit"
          :disabled="busy"
          class="rounded-md bg-sky-500 px-3.5 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          {{ busy ? 'Saving…' : 'Save session' }}
        </button>
      </footer>
    </form>
  </div>
</template>
