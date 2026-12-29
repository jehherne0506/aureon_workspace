<script setup lang="ts">
/**
 * The Workspace Note: Current objective (focus callout), Next actions
 * (interactive checklist stored in `next_action`), and a Markdown body.
 *
 * Editable on Workspace Overview: typing debounces 500 ms before calling
 * `notes:save` (one write per pause, never per keystroke). Pending edits flush
 * on blur, when switching workspaces or tabs, and before leaving the route.
 * Plain text is the default view; Preview renders sanitized Markdown with
 * interactive task checkboxes, and clicking Preview jumps back to editing.
 *
 * Read-only on Home's Continue working card (`readonly: true`).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import type { Note, SessionNote } from '@shared/types'
import { api, describeError } from '../services/api'
import {
  parseChecklist,
  serializeChecklist,
  type ChecklistItem
} from '../services/checklist'
import { formatTime } from '../services/format'
import { renderMarkdown, toggleMarkdownTask } from '../services/markdown'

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
const nextActions = ref<ChecklistItem[]>([])
const newActionText = ref('')
const content = ref('')
const savedAt = ref('')
const preview = ref(false)
const saving = ref(false)
const saveError = ref('')
const dirty = ref(false)

const objectiveEl = ref<HTMLTextAreaElement | null>(null)
const newActionEl = ref<HTMLInputElement | null>(null)
const contentEl = ref<HTMLTextAreaElement | null>(null)
const previewEl = ref<HTMLDivElement | null>(null)

let debounceTimer: ReturnType<typeof setTimeout> | null = null
let inflight: Promise<void> | null = null
let activeWorkspaceId = props.workspaceId
let localActionCounter = 0

function extractUpdatedAt(note: Note | SessionNote | null): string {
  if (note !== null && 'updatedAt' in note) return note.updatedAt
  return ''
}

function autoResizeObjective(): void {
  const el = objectiveEl.value
  if (el === null) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

function syncFromProp(note: Note | SessionNote | null): void {
  currentObjective.value = note?.currentObjective ?? ''
  nextActions.value = parseChecklist(note?.nextAction ?? '')
  newActionText.value = ''
  content.value = note?.content ?? ''
  savedAt.value = extractUpdatedAt(note)
  dirty.value = false
  saveError.value = ''
  void nextTick(autoResizeObjective)
}

syncFromProp(props.note)

const savedTimeLabel = computed(() => {
  if (savedAt.value === '') return ''
  const hhmm = formatTime(savedAt.value)
  return hhmm === '' ? '' : `Saved ${hhmm}`
})

const renderedMarkdown = computed(() => renderMarkdown(content.value))

const doneCount = computed(() => nextActions.value.filter((item) => item.done).length)

const isReadonlyEmpty = computed(
  () =>
    props.readonly &&
    currentObjective.value.trim() === '' &&
    nextActions.value.length === 0 &&
    content.value.trim() === ''
)

function buildNextActionText(): string {
  const items = [...nextActions.value]
  const pending = newActionText.value.trim()
  if (pending !== '') {
    items.push({ id: 'pending', text: pending, done: false })
  }
  return serializeChecklist(items)
}

interface DraftSnapshot {
  currentObjective: string
  nextAction: string
  content: string
}

function captureDraft(): DraftSnapshot {
  return {
    currentObjective: currentObjective.value,
    nextAction: buildNextActionText(),
    content: content.value
  }
}

function clearDebounce(): void {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer)
    debounceTimer = null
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

/** Saves any pending edits immediately (used on blur, Save session, tab switch and navigation). */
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

defineExpose({
  /**
   * Used before saving a Session: keeps a half-typed next action as a list
   * item, then writes every pending edit.
   */
  commitAndFlush: async (): Promise<void> => {
    if (props.readonly) return
    if (newActionText.value.trim() !== '') addAction()
    await flush(activeWorkspaceId)
  }
})

function scheduleSave(): void {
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

function onObjectiveInput(): void {
  autoResizeObjective()
  scheduleSave()
}

function onObjectiveKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    newActionEl.value?.focus()
  }
}

// ---------------------------------------------------------------------------
// Next actions checklist
// ---------------------------------------------------------------------------

function addAction(): boolean {
  const text = newActionText.value.trim()
  if (text === '') return false
  localActionCounter += 1
  nextActions.value.push({
    id: `added-${localActionCounter}`,
    text,
    done: false
  })
  newActionText.value = ''
  scheduleSave()
  return true
}

function onNewActionKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault()
    addAction()
  }
}

function onNewActionBlur(): void {
  if (newActionText.value.trim() !== '') {
    addAction()
  }
  void flush(activeWorkspaceId)
}

function toggleAction(item: ChecklistItem): void {
  if (props.readonly) return
  item.done = !item.done
  scheduleSave()
}

function removeAction(id: string): void {
  if (props.readonly) return
  nextActions.value = nextActions.value.filter((item) => item.id !== id)
  scheduleSave()
}

function clearDoneActions(): void {
  if (props.readonly) return
  nextActions.value = nextActions.value.filter((item) => !item.done)
  scheduleSave()
}

function onActionTextBlur(item: ChecklistItem): void {
  if (item.text.trim() === '') {
    removeAction(item.id)
  }
  void flush(activeWorkspaceId)
}

// ---------------------------------------------------------------------------
// Markdown editor helpers: toolbar, smart Enter, Tab, Ctrl+E, preview clicks
// ---------------------------------------------------------------------------

function wrapSelection(prefix: string, suffix: string, placeholder: string): void {
  const el = contentEl.value
  if (el === null) return
  const start = el.selectionStart
  const end = el.selectionEnd
  const selected = content.value.slice(start, end)
  const inner = selected || placeholder
  const replacement = `${prefix}${inner}${suffix}`
  content.value = content.value.slice(0, start) + replacement + content.value.slice(end)
  scheduleSave()
  void nextTick(() => {
    el.focus()
    const selectStart = start + prefix.length
    el.setSelectionRange(selectStart, selectStart + inner.length)
  })
}

function insertLinePrefix(prefix: string): void {
  const el = contentEl.value
  if (el === null) return
  const start = el.selectionStart
  const lineStart = content.value.lastIndexOf('\n', start - 1) + 1
  content.value = content.value.slice(0, lineStart) + prefix + content.value.slice(lineStart)
  scheduleSave()
  void nextTick(() => {
    el.focus()
    const cursor = start + prefix.length
    el.setSelectionRange(cursor, cursor)
  })
}

function onContentKeydown(event: KeyboardEvent): void {
  const el = contentEl.value
  if (el === null) return

  if (event.key === 'Tab') {
    event.preventDefault()
    const start = el.selectionStart
    const end = el.selectionEnd
    content.value = `${content.value.slice(0, start)}  ${content.value.slice(end)}`
    scheduleSave()
    void nextTick(() => el.setSelectionRange(start + 2, start + 2))
    return
  }

  if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
    const start = el.selectionStart
    const end = el.selectionEnd
    if (start !== end) return

    const lineStart = content.value.lastIndexOf('\n', start - 1) + 1
    const currentLine = content.value.slice(lineStart, start)

    // Empty bullet or task line: clear the prefix instead of stacking empty bullets.
    if (/^(\s*)([-*+]\s+(?:\[[ xX]\]\s+)?)$/.test(currentLine)) {
      event.preventDefault()
      content.value = content.value.slice(0, lineStart) + content.value.slice(start)
      scheduleSave()
      void nextTick(() => el.setSelectionRange(lineStart, lineStart))
      return
    }

    // Task list line: continue with a fresh unchecked box.
    const taskMatch = /^(\s*)([-*+])\s+\[[ xX]\]\s+/.exec(currentLine)
    if (taskMatch !== null) {
      event.preventDefault()
      const nextPrefix = `\n${taskMatch[1] ?? ''}${taskMatch[2] ?? '-'} [ ] `
      content.value = content.value.slice(0, start) + nextPrefix + content.value.slice(end)
      scheduleSave()
      const cursor = start + nextPrefix.length
      void nextTick(() => el.setSelectionRange(cursor, cursor))
      return
    }

    // Plain bullet line: continue with the same bullet.
    const bulletMatch = /^(\s*)([-*+])\s+/.exec(currentLine)
    if (bulletMatch !== null) {
      event.preventDefault()
      const nextPrefix = `\n${bulletMatch[1] ?? ''}${bulletMatch[2] ?? '-'} `
      content.value = content.value.slice(0, start) + nextPrefix + content.value.slice(end)
      scheduleSave()
      const cursor = start + nextPrefix.length
      void nextTick(() => el.setSelectionRange(cursor, cursor))
    }
  }
}

function togglePreview(): void {
  preview.value = !preview.value
  if (!preview.value && !props.readonly) {
    void nextTick(() => contentEl.value?.focus())
  }
}

function onPanelKeydown(event: KeyboardEvent): void {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'e') {
    event.preventDefault()
    togglePreview()
  }
}

function onPreviewClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  if (target === null) return

  // Interactive task checkbox inside Markdown preview.
  if (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'checkbox') {
    event.stopPropagation()
    if (props.readonly) {
      event.preventDefault()
      return
    }
    const container = previewEl.value
    if (container === null) return
    const boxes = Array.from(container.querySelectorAll('input[type="checkbox"]'))
    const index = boxes.indexOf(target as HTMLInputElement)
    if (index !== -1) {
      content.value = toggleMarkdownTask(content.value, index)
      scheduleSave()
    }
    return
  }

  // Clicking a link should not switch modes.
  if (target.closest('a') !== null) return

  // Clicking anywhere else in editable preview jumps straight into editing.
  if (!props.readonly) {
    preview.value = false
    void nextTick(() => contentEl.value?.focus())
  }
}

function onBlur(): void {
  if (props.readonly) return
  void flush(activeWorkspaceId)
}

onMounted(() => {
  autoResizeObjective()
})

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
    if (newActionText.value.trim() !== '') {
      addAction()
    }
    await flush(activeWorkspaceId)
  }
})

onBeforeUnmount(() => {
  if (!props.readonly) {
    if (newActionText.value.trim() !== '') {
      const draft = captureDraft()
      dirty.value = false
      void flush(activeWorkspaceId, draft)
    } else {
      void flush(activeWorkspaceId)
    }
  }
})
</script>

<template>
  <section
    data-testid="notes-panel"
    :data-readonly="props.readonly ? 'true' : 'false'"
    :class="props.readonly ? 'rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-0)]/60 p-4' : 'aureon-card p-4'"
    @keydown="onPanelKeydown"
  >
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2.5">
        <h3 class="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">Notes</h3>

        <template v-if="!props.readonly">
          <span
            v-if="saving"
            data-testid="notes-saving"
            class="inline-flex items-center gap-1.5 text-xs text-sky-400"
          >
            <span class="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />
            Saving…
          </span>
          <span
            v-else-if="dirty"
            data-testid="notes-unsaved"
            class="inline-flex items-center gap-1.5 text-xs text-amber-400"
          >
            <span class="h-1.5 w-1.5 rounded-full bg-amber-400" />
            Unsaved
          </span>
          <span
            v-else-if="savedTimeLabel !== ''"
            data-testid="notes-saved-at"
            class="inline-flex items-center gap-1.5 text-xs text-slate-400"
          >
            <span class="h-1.5 w-1.5 rounded-full bg-emerald-400/80" />
            {{ savedTimeLabel }}
          </span>
        </template>
      </div>

      <div
        v-if="!isReadonlyEmpty"
        role="group"
        aria-label="Notes view mode"
        class="inline-flex rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] p-0.5"
      >
        <button
          type="button"
          :aria-pressed="!preview ? 'true' : 'false'"
          class="rounded-md px-2.5 py-0.5 text-xs font-medium transition-colors"
          :class="!preview ? 'bg-[var(--aureon-surface-2)] text-slate-100 shadow-[var(--aureon-highlight)]' : 'text-slate-400 hover:text-slate-100'"
          @click="preview && togglePreview()"
        >
          Plain text
        </button>
        <button
          type="button"
          data-testid="notes-preview-toggle"
          :aria-pressed="preview ? 'true' : 'false'"
          title="Toggle Markdown preview (Ctrl+E)"
          class="rounded-md px-2.5 py-0.5 text-xs font-medium transition-colors"
          :class="preview ? 'bg-[var(--aureon-surface-2)] text-slate-100 shadow-[var(--aureon-highlight)]' : 'text-slate-400 hover:text-slate-100'"
          @click="togglePreview"
        >
          Preview
        </button>
      </div>
    </div>

    <p v-if="saveError" data-testid="notes-error" class="mt-2 text-xs text-red-400">
      {{ saveError }}
    </p>

    <!-- Read-only empty state (Home's Continue working card) -->
    <p
      v-if="isReadonlyEmpty"
      data-testid="continue-no-note"
      class="mt-2 text-sm text-slate-500"
    >
      This session has no note.
    </p>

    <!-- Read-only view (Home's Continue working card) -->
    <div v-else-if="props.readonly" class="mt-3 space-y-3">
      <div
        v-if="currentObjective.trim() !== ''"
        class="rounded-lg border-l-[3px] border-[var(--aureon-accent)] bg-[var(--aureon-accent-soft)]/50 px-3.5 py-2.5"
      >
        <p class="text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--aureon-accent-ink)]">
          Current objective
        </p>
        <p data-testid="notes-objective" class="mt-0.5 text-sm font-medium text-slate-100">
          {{ currentObjective }}
        </p>
      </div>

      <div v-if="nextActions.length > 0">
        <p class="text-[11px] font-medium uppercase tracking-wider text-slate-500">
          Next actions
        </p>
        <ul data-testid="notes-next-actions" class="mt-1.5 space-y-1">
          <li
            v-for="item in nextActions"
            :key="item.id"
            class="flex items-start gap-2 text-sm"
            :class="item.done ? 'text-slate-500 line-through' : 'text-slate-200'"
          >
            <span
              class="mt-0.5 grid h-3.5 w-3.5 shrink-0 place-items-center rounded border text-[9px] font-bold leading-none"
              :class="
                item.done
                  ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300'
                  : 'border-slate-600'
              "
            >
              {{ item.done ? '✓' : '' }}
            </span>
            <span>{{ item.text }}</span>
          </li>
        </ul>
      </div>

      <div v-if="content.trim() !== ''">
        <p class="text-[11px] font-medium uppercase tracking-wider text-slate-500">Notes</p>
        <div
          v-if="preview"
          ref="previewEl"
          data-testid="notes-preview"
          class="aureon-markdown mt-1 text-sm text-slate-300"
          @click="onPreviewClick"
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

    <!-- Editable view (Workspace Overview) -->
    <div v-else class="mt-3 space-y-4">
      <!-- Current objective: calm focus callout -->
      <div
        class="rounded-lg border border-[var(--aureon-border)] border-l-[3px] border-l-[var(--aureon-accent)] bg-[var(--aureon-accent-soft)]/40 px-3.5 py-2.5 transition-colors focus-within:border-[var(--aureon-accent)]/60"
      >
        <label class="block">
          <span class="text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--aureon-accent-ink)]">
            Current objective
          </span>
          <textarea
            ref="objectiveEl"
            v-model="currentObjective"
            rows="1"
            maxlength="1000"
            data-testid="notes-objective"
            placeholder="What is the main goal for this workspace?"
            class="mt-1 block w-full resize-none overflow-hidden bg-transparent text-sm font-medium text-slate-100 placeholder:font-normal placeholder:text-slate-500 focus:outline-none"
            @input="onObjectiveInput"
            @keydown="onObjectiveKeydown"
            @blur="onBlur"
          />
        </label>
      </div>

      <!-- Next actions: interactive checklist -->
      <div class="space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-medium text-slate-400">Next actions</span>
          <div v-if="nextActions.length > 0" class="flex items-center gap-2 text-xs">
            <span class="text-slate-500">{{ doneCount }}/{{ nextActions.length }} done</span>
            <button
              v-if="doneCount > 0"
              type="button"
              data-testid="next-action-clear-done"
              class="text-slate-400 hover:text-slate-200"
              @click="clearDoneActions"
            >
              Clear done
            </button>
          </div>
        </div>

        <ul v-if="nextActions.length > 0" data-testid="notes-next-actions" class="space-y-1.5">
          <li
            v-for="item in nextActions"
            :key="item.id"
            data-testid="next-action-item"
            class="group flex items-center gap-2.5 rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] px-2.5 py-1.5 transition-colors hover:border-[var(--aureon-border-strong)] focus-within:border-[var(--aureon-accent)]"
          >
            <input
              type="checkbox"
              :checked="item.done"
              data-testid="next-action-checkbox"
              class="h-3.5 w-3.5 shrink-0 cursor-pointer accent-sky-500"
              @change="toggleAction(item)"
            />
            <input
              v-model="item.text"
              type="text"
              maxlength="300"
              data-testid="next-action-text"
              class="min-w-0 flex-1 bg-transparent text-sm focus:outline-none"
              :class="item.done ? 'text-slate-500 line-through' : 'text-slate-200'"
              @input="scheduleSave"
              @blur="onActionTextBlur(item)"
            />
            <button
              type="button"
              data-testid="next-action-remove"
              aria-label="Remove next action"
              class="shrink-0 rounded px-1 text-xs text-slate-500 opacity-0 transition-opacity hover:text-red-300 group-hover:opacity-100 focus:opacity-100"
              @click="removeAction(item.id)"
            >
              ×
            </button>
          </li>
        </ul>

        <div
          class="flex items-center gap-2 rounded-lg border border-dashed border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-well)]/60 px-2.5 py-1.5 transition-colors focus-within:border-solid focus-within:border-[var(--aureon-accent)]"
        >
          <span class="text-xs text-slate-500">+</span>
          <input
            ref="newActionEl"
            v-model="newActionText"
            type="text"
            maxlength="300"
            data-testid="notes-next-action"
            placeholder="Add a next action and press Enter…"
            class="min-w-0 flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none"
            @input="scheduleSave"
            @keydown="onNewActionKeydown"
            @blur="onNewActionBlur"
          />
        </div>
      </div>

      <!-- Markdown notes body -->
      <div class="space-y-1.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs font-medium text-slate-400">Notes</span>

          <!-- Compact formatting toolbar (only when writing) -->
          <div
            v-if="!preview"
            role="toolbar"
            aria-label="Markdown formatting"
            class="flex items-center gap-0.5 text-xs text-slate-400"
          >
            <button
              type="button"
              title="Bold"
              class="rounded px-1.5 py-0.5 font-semibold hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
              @click="wrapSelection('**', '**', 'bold')"
            >
              B
            </button>
            <button
              type="button"
              title="Italic"
              class="rounded px-1.5 py-0.5 italic hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
              @click="wrapSelection('*', '*', 'italic')"
            >
              I
            </button>
            <button
              type="button"
              title="Inline code"
              class="rounded px-1.5 py-0.5 font-mono text-[11px] hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
              @click="wrapSelection('`', '`', 'code')"
            >
              &lt;/&gt;
            </button>
            <button
              type="button"
              title="Bullet list"
              class="rounded px-1.5 py-0.5 hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
              @click="insertLinePrefix('- ')"
            >
              • List
            </button>
            <button
              type="button"
              title="Task item"
              class="rounded px-1.5 py-0.5 hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
              @click="insertLinePrefix('- [ ] ')"
            >
              ☑ Task
            </button>
          </div>
          <span v-else class="text-[11px] text-slate-500">Click preview to edit · Ctrl+E</span>
        </div>

        <div
          v-if="preview"
          ref="previewEl"
          data-testid="notes-preview"
          class="aureon-markdown min-h-40 cursor-text rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-bg)]/60 px-3.5 py-2.5 text-sm text-slate-200 transition-colors hover:border-[var(--aureon-border-strong)]"
          @click="onPreviewClick"
        >
          <div v-if="renderedMarkdown !== ''" v-html="renderedMarkdown" />
          <p v-else class="text-slate-500">Nothing to preview yet. Click here to start writing.</p>
        </div>

        <textarea
          v-else
          ref="contentEl"
          v-model="content"
          rows="7"
          maxlength="200000"
          data-testid="notes-content"
          placeholder="Where you left off. Supports plain text, Markdown, bullets (- ), and tasks (- [ ] )."
          class="aureon-input block w-full resize-y px-3 py-2.5 text-sm leading-relaxed"
          @input="scheduleSave"
          @keydown="onContentKeydown"
          @blur="onBlur"
        />
      </div>
    </div>
  </section>
</template>
