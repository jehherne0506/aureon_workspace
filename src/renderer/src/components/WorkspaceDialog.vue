<script setup lang="ts">
/**
 * One dialog for creating and editing a Workspace: name, description,
 * visual identity (Monogram, Emoji, or Icon), and accent colour swatches.
 * Talks to the main process directly and hands the saved Workspace back via
 * the `saved` event.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { Workspace } from '@shared/types'
import { api, describeError } from '../services/api'
import {
  DEFAULT_ICON,
  WORKSPACE_ACCENTS,
  WORKSPACE_EMOJIS,
  WORKSPACE_ICONS,
  formatWorkspaceEmoji,
  formatWorkspaceMonogram,
  initialsForName,
  parseWorkspaceIdentity,
  type WorkspaceIconKey
} from '../ui/workspaceStyle'
import AppIcon from './AppIcon.vue'
import WorkspaceBadge from './WorkspaceBadge.vue'

const props = defineProps<{
  mode: 'create' | 'edit'
  workspace?: Workspace | null
}>()

const emit = defineEmits<{
  (event: 'saved', workspace: Workspace): void
  (event: 'close'): void
}>()

const initialIdentity = parseWorkspaceIdentity(props.workspace?.icon ?? DEFAULT_ICON)

type IdentityMode = 'monogram' | 'emoji' | 'icon'

const identityMode = ref<IdentityMode>(
  props.mode === 'create'
    ? 'monogram'
    : initialIdentity.kind
)

const form = reactive({
  name: props.workspace?.name ?? '',
  description: props.workspace?.description ?? '',
  monogram:
    initialIdentity.kind === 'monogram'
      ? initialIdentity.text
      : initialsForName(props.workspace?.name ?? ''),
  monogramTouched: initialIdentity.kind === 'monogram',
  emoji: initialIdentity.kind === 'emoji' ? initialIdentity.emoji : WORKSPACE_EMOJIS[0],
  icon: (initialIdentity.kind === 'icon' ? initialIdentity.icon : DEFAULT_ICON) as WorkspaceIconKey,
  accent: props.workspace?.accent ?? 'slate'
})

const error = ref('')
const busy = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)

const title = computed(() => (props.mode === 'create' ? 'New workspace' : 'Edit workspace'))
const submitLabel = computed(() => (props.mode === 'create' ? 'Create workspace' : 'Save changes'))

const displayName = computed(() => form.name.trim() || 'Untitled workspace')

const effectiveMonogram = computed(() => {
  const manual = form.monogram.trim().toUpperCase().slice(0, 2)
  if (form.monogramTouched && manual.length > 0) return manual
  return initialsForName(form.name)
})

const encodedIcon = computed(() => {
  if (identityMode.value === 'monogram') {
    return formatWorkspaceMonogram(effectiveMonogram.value)
  }
  if (identityMode.value === 'emoji') {
    return formatWorkspaceEmoji(form.emoji)
  }
  return form.icon
})

function switchMode(next: IdentityMode): void {
  if (next === 'monogram' && !form.monogramTouched) {
    form.monogram = initialsForName(form.name)
  }
  identityMode.value = next
}

function onNameInput(): void {
  if (!form.monogramTouched) {
    form.monogram = initialsForName(form.name)
  }
}

function onMonogramInput(event: Event): void {
  const target = event.target as HTMLInputElement
  form.monogramTouched = true
  form.monogram = target.value.toUpperCase().slice(0, 2)
}

function onCustomEmojiInput(event: Event): void {
  const target = event.target as HTMLInputElement
  const value = target.value.trim()
  if (value.length > 0) {
    form.emoji = value
  }
}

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
      icon: encodedIcon.value,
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
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      @click.self="emit('close')"
    >
      <form
        class="aureon-dialog w-[500px] max-w-full overflow-hidden"
        @submit.prevent="submit"
      >
        <!-- Live preview header -->
        <header class="flex items-center gap-4 border-b border-[var(--aureon-border)] px-6 py-5">
          <WorkspaceBadge :icon="encodedIcon" :accent="form.accent" size="lg" />
          <div class="min-w-0 flex-1">
            <p class="text-[11px] font-medium uppercase tracking-[0.08em] text-slate-500">
              {{ title }}
            </p>
            <h2 class="font-display mt-0.5 truncate text-[22px] font-medium leading-tight text-slate-100">
              {{ displayName }}
            </h2>
          </div>
        </header>

        <div class="space-y-5 px-6 py-5">
          <label class="block text-xs font-medium uppercase tracking-[0.06em] text-slate-400">
            Name
            <input
              ref="nameInput"
              v-model="form.name"
              data-testid="workspace-dialog-name"
              class="aureon-input mt-2 w-full px-3.5 py-2.5 text-sm font-normal normal-case tracking-normal"
              placeholder="Development"
              maxlength="120"
              @input="onNameInput"
            />
          </label>

          <label class="block text-xs font-medium uppercase tracking-[0.06em] text-slate-400">
            Description
            <textarea
              v-model="form.description"
              data-testid="workspace-dialog-description"
              rows="2"
              class="aureon-input mt-2 w-full resize-none px-3.5 py-2.5 text-sm font-normal normal-case tracking-normal"
              placeholder="What this workspace is for (optional)"
              maxlength="2000"
            ></textarea>
          </label>

          <!-- Identity picker: Monogram / Emoji / Icon -->
          <div class="space-y-3">
            <div class="flex items-center justify-between gap-3">
              <span class="text-xs font-medium uppercase tracking-[0.06em] text-slate-400">
                Mark
              </span>
              <div
                role="tablist"
                aria-label="Workspace mark style"
                class="inline-flex rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  data-testid="workspace-dialog-mode-monogram"
                  :aria-selected="identityMode === 'monogram' ? 'true' : 'false'"
                  class="rounded-md px-3 py-1 text-xs font-medium transition-colors"
                  :class="
                    identityMode === 'monogram'
                      ? 'bg-[var(--aureon-surface-2)] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  "
                  @click="switchMode('monogram')"
                >
                  Monogram
                </button>
                <button
                  type="button"
                  role="tab"
                  data-testid="workspace-dialog-mode-emoji"
                  :aria-selected="identityMode === 'emoji' ? 'true' : 'false'"
                  class="rounded-md px-3 py-1 text-xs font-medium transition-colors"
                  :class="
                    identityMode === 'emoji'
                      ? 'bg-[var(--aureon-surface-2)] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  "
                  @click="switchMode('emoji')"
                >
                  Emoji
                </button>
                <button
                  type="button"
                  role="tab"
                  data-testid="workspace-dialog-mode-icon"
                  :aria-selected="identityMode === 'icon' ? 'true' : 'false'"
                  class="rounded-md px-3 py-1 text-xs font-medium transition-colors"
                  :class="
                    identityMode === 'icon'
                      ? 'bg-[var(--aureon-surface-2)] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  "
                  @click="switchMode('icon')"
                >
                  Icon
                </button>
              </div>
            </div>

            <!-- Monogram input -->
            <div
              v-if="identityMode === 'monogram'"
              class="flex items-center gap-3 rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] p-3"
            >
              <input
                :value="form.monogram"
                type="text"
                maxlength="2"
                data-testid="workspace-dialog-monogram"
                placeholder="DE"
                class="aureon-input font-display w-16 px-2 py-2 text-center text-lg font-medium uppercase"
                @input="onMonogramInput"
              />
              <p class="text-xs leading-relaxed text-slate-400">
                Up to two letters set in Fraunces. Automatically follows your workspace name until
                you customize it.
              </p>
            </div>

            <!-- Emoji grid -->
            <div
              v-else-if="identityMode === 'emoji'"
              class="space-y-2.5 rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] p-3"
            >
              <div class="grid grid-cols-8 gap-1.5">
                <button
                  v-for="emoji in WORKSPACE_EMOJIS"
                  :key="emoji"
                  type="button"
                  data-testid="workspace-dialog-emoji-option"
                  :aria-pressed="form.emoji === emoji"
                  class="grid h-9 w-full place-items-center rounded-md text-lg transition-colors"
                  :class="
                    form.emoji === emoji
                      ? 'bg-[var(--aureon-surface-3)] ring-1 ring-inset ring-[var(--aureon-accent)]'
                      : 'hover:bg-[var(--aureon-surface-2)]'
                  "
                  @click="form.emoji = emoji"
                >
                  {{ emoji }}
                </button>
              </div>
              <div class="flex items-center gap-2 pt-1">
                <span class="text-xs text-slate-500">Custom:</span>
                <input
                  :value="form.emoji"
                  type="text"
                  data-testid="workspace-dialog-emoji-input"
                  placeholder="Paste an emoji"
                  class="aureon-input w-28 px-2.5 py-1 text-center text-sm"
                  @input="onCustomEmojiInput"
                />
              </div>
            </div>

            <!-- Icon grid -->
            <div
              v-else
              class="grid grid-cols-6 gap-1.5 rounded-lg border border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] p-3"
            >
              <button
                v-for="icon in WORKSPACE_ICONS"
                :key="icon"
                type="button"
                :data-testid="`workspace-dialog-icon-${icon}`"
                :title="icon"
                :aria-label="icon"
                :aria-pressed="form.icon === icon"
                class="grid h-10 w-full place-items-center rounded-md transition-colors"
                :class="
                  form.icon === icon
                    ? 'bg-[var(--aureon-surface-3)] text-[var(--aureon-accent-ink)] ring-1 ring-inset ring-[var(--aureon-accent)]'
                    : 'text-slate-400 hover:bg-[var(--aureon-surface-2)] hover:text-slate-100'
                "
                @click="form.icon = icon"
              >
                <AppIcon :name="icon" class="h-[18px] w-[18px]" />
              </button>
            </div>
          </div>

          <!-- Accent swatches -->
          <div class="space-y-2.5">
            <span class="block text-xs font-medium uppercase tracking-[0.06em] text-slate-400">
              Colour
            </span>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="accent in WORKSPACE_ACCENTS"
                :key="accent.key"
                type="button"
                :data-testid="`workspace-dialog-accent-${accent.key}`"
                :aria-pressed="form.accent === accent.key"
                class="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors"
                :class="
                  form.accent === accent.key
                    ? 'border-[var(--aureon-fg)] bg-[var(--aureon-surface-2)] text-slate-100'
                    : 'border-[var(--aureon-border)] bg-[var(--aureon-surface-well)] text-slate-400 hover:border-[var(--aureon-border-strong)] hover:text-slate-200'
                "
                @click="form.accent = accent.key"
              >
                <span
                  class="h-2.5 w-2.5 rounded-full"
                  :style="{ backgroundColor: accent.color }"
                ></span>
                <span>{{ accent.label }}</span>
              </button>
            </div>
          </div>

          <p v-if="error" data-testid="workspace-dialog-error" class="text-sm text-red-400">
            {{ error }}
          </p>
        </div>

        <footer class="flex justify-end gap-2.5 border-t border-[var(--aureon-border)] px-6 py-4">
          <button
            type="button"
            data-testid="workspace-dialog-cancel"
            class="aureon-btn-secondary px-4 py-2 text-sm"
            @click="emit('close')"
          >
            Cancel
          </button>
          <button
            type="submit"
            data-testid="workspace-dialog-save"
            :disabled="busy"
            class="aureon-btn-primary px-4 py-2 text-sm"
          >
            {{ submitLabel }}
          </button>
        </footer>
      </form>
    </div>
  </Transition>
</template>
