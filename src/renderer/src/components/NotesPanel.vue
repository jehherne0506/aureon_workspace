<script setup lang="ts">
/**
 * The Workspace Note: Current objective, Next action, and a Markdown body.
 *
 * Editable on Workspace Overview: typing debounces 500 ms before calling
 * `notes:save` (one write per pause, never per keystroke). Any pending save
 * flushes on blur, when switching workspaces or tabs, and before leaving the
 * route. Plain text is the default view; Preview renders basic Markdown
 * through `marked` and `DOMPurify`.
 *
 * Read-only on Home's Continue working card (`readonly: true`).
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import type { Note, SessionNote } from '@shared/types'
import { api, describeError } from '../services/api'
import { formatTime } from '../services/format'
import { renderMarkdown } from '../services/markdown'

const AUTOSAVE_DEBOUNCE_MS = 500

const props = withDefaults(
  defineProps<{
    /** Required when editable; omitted on Home's read-only Continue working card. */
    workspaceId?: string
    /** The current Note (or SessionNote in read-only mode), or null if never saved. */
    note: Note | SessionNote | null
    /** Read-only view used on Home's Continue working card. */
    readonly?: boolean
  }>(),
  { readonly: false }
)

const emit = defineEmits<{
  saved: [note: Note]
}>()

const currentObjective = ref('')
const nextAction = ref('')
const content = ref('')
const savedAt = ref('')
const preview = ref(false)
const saving = ref(false)
const saveError = ref('')
const dirty = ref(false)

let debounceTimer: ReturnType<typeof setTimeout> | null = null
let inflight: Promise<void> | null = null
let activeWorkspaceId = props.workspaceId

function extractUpdatedAt(note: Note | SessionNote | null): string {
  if (note !== null && 'updatedAt' in note) return note.updatedAt
  return ''
}

function syncFromProp(note: Note | SessionNote | null): void {
  currentObjective.value = note?.currentObjective ?? ''
  nextAction.value = note?.nextAction ?? ''
  content.value = note?.content ?? ''
  savedAt.value = extractUpdatedAt(note)
  dirty.value = false
  saveError.value = ''
}

syncFromProp(props.note)

const savedTimeLabel = computed(() => {
  if (savedAt.value === '') return ''
  const hhmm = formatTime(savedAt.value)
  return hhmm === '' ? '' : `Saved ${hhmm}`
})

const renderedMarkdown = computed(() => renderMarkdown(content.value))

const isReadonlyEmpty = computed(
  () =>
    props.readonly &&
    currentObjective.value.trim() === '' &&
    nextAction.value.trim() === '' &&
    content.value.trim() === ''
)

function clearDebounce(): void {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

interface DraftSnapshot {
  currentObjective: string
  nextAction: string
  content: string
}

function captureDraft(): DraftSnapshot {
  return {
    currentObjective: currentObjective.value,
    nextAction: nextAction.value,
    content: content.value
  }
}

async function persist(
  targetWorkspaceId: string | undefined,
  snapshot?: DraftSnapshot
): Promise<void> {
  if (props.readonly || targetWorkspaceId === undefined || targetWorkspaceId === '') return
  const draft = snapshot ?? captureDraft()
  if (inflight !== null) {
    await inflight
  }
  if (snapshot === undefined && !dirty.value) return

  const payload = {
    workspaceId: targetWorkspaceId,
    current_objective: draft.currentObjective,
    next_action: draft.nextAction,
    content: draft.content
  }
  if (snapshot === undefined) {
    dirty.value = false
  }
  saving.value = true
  saveError.value = ''

  const run = (async () => {
    try {
      const saved = await api.notes.save(payload)
      if (targetWorkspaceId === props.workspaceId) {
        savedAt.value = saved.updatedAt
        emit('saved', saved)
      }
    } catch (error) {
      if (targetWorkspaceId === props.workspaceId) {
        dirty.value = true
        saveError.value = describeError(error)
      }
    } finally {
      saving.value = false
      inflight = null
    }
  })()

  inflight = run
  await run
}

/** Saves any pending edits immediately (used on blur, tab switch and navigation). */
async function flush(
  targetWorkspaceId: string | undefined = activeWorkspaceId,
  snapshot?: DraftSnapshot
): Promise<void> {
  if (props.readonly) return
  clearDebounce()
  if (snapshot !== undefined) {
    await persist(targetWorkspaceId, snapshot)
    return
  }
  if (inflight !== null) {
    await inflight
  }
  while (dirty.value && saveError.value === '') {
    await persist(targetWorkspaceId)
  }
}

function onInput(): void {
  if (props.readonly) return
  dirty.value = true
  saveError.value = ''
  clearDebounce()
  const targetId = activeWorkspaceId
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    void persist(targetId)
  }, AUTOSAVE_DEBOUNCE_MS)
}

function onBlur(): void {
  if (props.readonly) return
  void flush(activeWorkspaceId)
}

watch(
  () => props.workspaceId,
  (nextId, prevId) => {
    if (!props.readonly && prevId !== undefined && prevId !== nextId && dirty.value) {
      const draft = captureDraft()
      dirty.value = false
      void flush(prevId, draft)
    }
    activeWorkspaceId = nextId
    preview.value = false
    syncFromProp(props.note)
  }
)

watch(
  () => props.note,
  (nextNote) => {
    if (props.readonly || (!dirty.value && !saving.value)) {
      syncFromProp(nextNote)
    }
  }
)

onBeforeRouteLeave(async () => {
  if (!props.readonly) {
    await flush(activeWorkspaceId)
  }
})

onBeforeUnmount(() => {
  if (!props.readonly) {
    void flush(activeWorkspaceId)
  }
})
</script>

<template>
  <section
    data-testid="notes-panel"
    :data-readonly="props.readonly ? 'true' : 'false'"
    class="rounded-xl border border-slate-800 bg-slate-900/40 p-4"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="text-xs font-medium uppercase tracking-wider text-slate-500">Notes</h3>

      <div class="flex items-center gap-2">
        <template v-if="!props.readonly">
          <span v-if="saving" data-testid="notes-saving" class="text-xs text-slate-400">
            Saving…
          </span>
          <span
            v-else-if="savedTimeLabel !== ''"
            data-testid="notes-saved-at"
            class="text-xs text-slate-500"
          >
            {{ savedTimeLabel }}
          </span>
        </template>

        <button
          v-if="!isReadonlyEmpty"
          type="button"
          data-testid="notes-preview-toggle"
          :aria-pressed="preview ? 'true' : 'false'"
          class="rounded-md border border-slate-700 px-2 py-0.5 text-xs text-slate-300 hover:border-slate-600 hover:bg-slate-800"
          @click="preview = !preview"
        >
          {{ preview ? 'Plain text' : 'Preview' }}
        </button>
      </div>
    </div>

    <p v-if="saveError" data-testid="notes-error" class="mt-2 text-xs text-red-400">
      {{ saveError }}
    </p>

    <!-- Read-only empty state (Home's Continue working card). -->
    <p
      v-if="isReadonlyEmpty"
      data-testid="continue-no-note"
      class="mt-2 text-sm text-slate-500"
    >
      This session has no note.
    </p>

    <!-- Read-only fields -->
    <div v-else-if="props.readonly" class="mt-3 space-y-3">
      <div v-if="currentObjective.trim() !== ''">
        <p class="text-[11px] font-medium uppercase tracking-wider text-slate-500">
          Current objective
        </p>
        <p data-testid="notes-objective" class="mt-0.5 text-sm text-slate-200">
          {{ currentObjective }}
        </p>
      </div>

      <div v-if="nextAction.trim() !== ''">
        <p class="text-[11px] font-medium uppercase tracking-wider text-slate-500">
          Next action
        </p>
        <p data-testid="notes-next-action" class="mt-0.5 text-sm text-slate-200">
          {{ nextAction }}
        </p>
      </div>

      <div v-if="content.trim() !== ''">
        <p class="text-[11px] font-medium uppercase tracking-wider text-slate-500">Notes</p>
        <div
          v-if="preview"
          data-testid="notes-preview"
          class="aureon-markdown mt-1 text-sm text-slate-300"
          v-html="renderedMarkdown"
        />
        <p
          v-else
          data-testid="notes-content"
          class="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-300"
        >
          {{ content }}
        </p>
      </div>
    </div>

    <!-- Editable fields (Workspace Overview) -->
    <div v-else class="mt-3 space-y-3">
      <label class="block">
        <span class="text-xs font-medium text-slate-400">Current objective</span>
        <input
          v-model="currentObjective"
          type="text"
          maxlength="1000"
          data-testid="notes-objective"
          placeholder="What are you working towards?"
          class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
          @input="onInput"
          @blur="onBlur"
        />
      </label>

      <label class="block">
        <span class="text-xs font-medium text-slate-400">Next action</span>
        <input
          v-model="nextAction"
          type="text"
          maxlength="1000"
          data-testid="notes-next-action"
          placeholder="What is the very next step?"
          class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950/70 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
          @input="onInput"
          @blur="onBlur"
        />
      </label>

      <div>
        <span class="block text-xs font-medium text-slate-400">Notes</span>
        <div
          v-if="preview"
          data-testid="notes-preview"
          class="aureon-markdown mt-1 min-h-32 rounded-md border border-slate-800 bg-slate-950/50 px-3 py-2 text-sm text-slate-200"
        >
          <div v-if="renderedMarkdown !== ''" v-html="renderedMarkdown" />
          <p v-else class="text-slate-500">Nothing to preview yet.</p>
        </div>
        <textarea
          v-else
          v-model="content"
          rows="6"
          maxlength="200000"
          data-testid="notes-content"
          placeholder="Where you left off. Plain text or basic Markdown."
          class="mt-1 w-full resize-y rounded-md border border-slate-700 bg-slate-950/70 px-2.5 py-2 text-sm leading-relaxed text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
          @input="onInput"
          @blur="onBlur"
        />
      </div>
    </div>
  </section>
</template>
