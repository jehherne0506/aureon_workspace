<script setup lang="ts">
/**
 * One Workspace item row, shared by every item tab.
 *
 * It shows the name, its kind, a warning badge when a configured path is not
 * on disk, the enabled switch, move up/down, Test launch, Edit and Remove.
 * The row performs the calls itself and tells the parent through events;
 * the parent owns the workspace reload and the toast.
 */
import { computed, ref } from 'vue'
import type { WorkspaceItem } from '@shared/types'
import { api, describeError } from '../services/api'
import AppIcon from './AppIcon.vue'

const props = withDefaults(
  defineProps<{
    item: WorkspaceItem
    canMoveUp?: boolean
    canMoveDown?: boolean
    /** A path warning from items:validate; empty when everything is present. */
    warning?: string
    /** Commands cannot be test-launched until their approval flow exists (P6). */
    testable?: boolean
  }>(),
  { canMoveUp: false, canMoveDown: false, warning: '', testable: true }
)

const emit = defineEmits<{
  (event: 'move-up'): void
  (event: 'move-down'): void
  (event: 'edit'): void
  (event: 'remove'): void
  (event: 'fix'): void
  (event: 'toggle', enabled: boolean): void
  (event: 'notify', kind: 'success' | 'error', text: string): void
}>()

const TYPE_LABEL: Record<WorkspaceItem['itemType'], string> = {
  application: 'Application',
  folder: 'Folder',
  website: 'Website',
  command: 'Command'
}

const TYPE_ICON: Record<WorkspaceItem['itemType'], string> = {
  application: 'app-window',
  folder: 'folder',
  website: 'globe',
  command: 'terminal'
}

const typeLabel = computed(() => TYPE_LABEL[props.item.itemType])
const typeIcon = computed(() => TYPE_ICON[props.item.itemType])
const summary = computed(() => itemSummary(props.item))

const testing = ref(false)

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function itemSummary(item: WorkspaceItem): string {
  const configuration = item.configuration
  switch (item.itemType) {
    case 'application': {
      const exePath = text(configuration.exePath)
      const args = Array.isArray(configuration.args) ? configuration.args.map(String) : []
      const delay = typeof configuration.delayMs === 'number' ? configuration.delayMs : 0
      const line = [exePath, ...args].filter((part) => part !== '').join(' ')
      return delay > 0 ? `${line} · ${delay} ms delay` : line
    }
    case 'folder': {
      const path = text(configuration.path)
      const description = text(configuration.description)
      return description === '' ? path : `${path} — ${description}`
    }
    case 'website': {
      const url = text(configuration.url)
      const browser = text(configuration.browser)
      return browser === '' || browser === 'default' ? url : `${url} · ${browser}`
    }
    case 'command':
      return `${text(configuration.shell)}: ${text(configuration.script)}`
  }
}

async function testLaunch(): Promise<void> {
  if (testing.value) return
  testing.value = true
  try {
    const result = await api.items.testLaunch(props.item.id)
    if (result.state === 'opened') {
      emit('notify', 'success', `${result.name} opened.`)
    } else if (result.state === 'failed') {
      const reason = result.message ?? result.error?.message ?? 'unknown error'
      emit('notify', 'error', `${result.name} failed — ${reason}`)
    } else {
      emit('notify', 'success', `${result.name}: ${result.state}`)
    }
  } catch (error) {
    emit('notify', 'error', describeError(error))
  } finally {
    testing.value = false
  }
}
</script>

<template>
  <li
    data-testid="item-row"
    :data-item-id="item.id"
    :data-item-type="item.itemType"
    :data-item-name="item.name"
    :data-enabled="item.enabled ? 'true' : 'false'"
    class="rounded-lg border border-slate-800 bg-slate-900/40 px-3 py-2.5 transition-colors hover:border-slate-700"
    :class="item.enabled ? '' : 'opacity-70'"
  >
    <div class="flex items-start gap-3">
      <span
        class="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-md bg-slate-800/70 text-slate-300"
      >
        <AppIcon :name="typeIcon" class="h-4 w-4" />
      </span>

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <span data-testid="item-name" class="max-w-full truncate text-sm font-medium text-slate-100">
            {{ item.name }}
          </span>
          <span
            class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-slate-400"
          >
            {{ typeLabel }}
          </span>
          <span
            v-if="!item.enabled"
            data-testid="item-disabled-badge"
            class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-slate-500"
          >
            Off
          </span>
          <span
            v-if="warning !== ''"
            data-testid="item-warning"
            :title="warning"
            class="inline-flex max-w-[24rem] items-center gap-1 rounded bg-amber-400/10 px-1.5 py-0.5 text-[11px] text-amber-300 ring-1 ring-inset ring-amber-400/30"
          >
            <AppIcon name="warning" class="h-3 w-3 shrink-0" />
            <span class="truncate">{{ warning }}</span>
          </span>
        </div>
        <p data-testid="item-summary" :title="summary" class="mt-0.5 truncate text-xs text-slate-400">
          {{ summary }}
        </p>
      </div>

      <div class="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          role="switch"
          data-testid="item-enabled"
          :aria-checked="item.enabled ? 'true' : 'false'"
          :aria-label="item.enabled ? `Disable ${item.name}` : `Enable ${item.name}`"
          :title="item.enabled ? 'Enabled — click to disable' : 'Disabled — click to enable'"
          class="relative mr-2 h-5 w-9 rounded-full transition-colors"
          :class="item.enabled ? 'bg-sky-500' : 'bg-slate-700'"
          @click="emit('toggle', !item.enabled)"
        >
          <span
            class="absolute top-0.5 h-4 w-4 rounded-full bg-white shadow"
            :style="{ left: item.enabled ? '18px' : '2px' }"
          ></span>
        </button>

        <button
          v-if="warning !== ''"
          type="button"
          data-testid="item-fix"
          class="mr-1 rounded-md border border-amber-400/40 px-2 py-1 text-xs text-amber-300 hover:bg-amber-400/10"
          @click="emit('fix')"
        >
          Fix path
        </button>

        <button
          type="button"
          data-testid="item-move-up"
          :disabled="!canMoveUp"
          aria-label="Move up"
          title="Move up"
          class="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-30 disabled:hover:bg-transparent"
          @click="emit('move-up')"
        >
          <AppIcon name="arrow-up" class="h-4 w-4" />
        </button>
        <button
          type="button"
          data-testid="item-move-down"
          :disabled="!canMoveDown"
          aria-label="Move down"
          title="Move down"
          class="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 disabled:opacity-30 disabled:hover:bg-transparent"
          @click="emit('move-down')"
        >
          <AppIcon name="arrow-down" class="h-4 w-4" />
        </button>
        <button
          v-if="testable"
          type="button"
          data-testid="item-test"
          :disabled="testing"
          :aria-label="`Test ${item.name}`"
          title="Test launch"
          class="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-sky-300 disabled:opacity-40"
          @click="testLaunch"
        >
          <AppIcon name="play" class="h-4 w-4" />
        </button>
        <button
          type="button"
          data-testid="item-edit"
          aria-label="Edit"
          title="Edit"
          class="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          @click="emit('edit')"
        >
          <AppIcon name="pencil" class="h-4 w-4" />
        </button>
        <button
          type="button"
          data-testid="item-remove"
          aria-label="Remove"
          title="Remove"
          class="rounded-md p-1.5 text-slate-400 hover:bg-red-500/10 hover:text-red-300"
          @click="emit('remove')"
        >
          <AppIcon name="trash" class="h-4 w-4" />
        </button>
      </div>
    </div>
  </li>
</template>
