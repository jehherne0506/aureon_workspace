<script setup lang="ts">
/**
 * One Workspace item row, shared by every item tab.
 */
import { computed, ref } from 'vue'
import { commandConfigurationSchema } from '@shared/schemas'
import type { CommandApprovalRequest, StepResult, WorkspaceItem } from '@shared/types'
import { api, describeError } from '../services/api'
import {
  formatItemConfigurationSummary,
  ITEM_TYPE_ICON,
  ITEM_TYPE_LABEL
} from '../services/itemView'
import AppIcon from './AppIcon.vue'
import CommandApprovalDialog from './CommandApprovalDialog.vue'

const props = withDefaults(
  defineProps<{
    item: WorkspaceItem
    canMoveUp?: boolean
    canMoveDown?: boolean
    warning?: string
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
  (event: 'changed'): void
  (event: 'notify', kind: 'success' | 'error', text: string): void
}>()

const typeLabel = computed(() => ITEM_TYPE_LABEL[props.item.itemType])
const typeIcon = computed(() => ITEM_TYPE_ICON[props.item.itemType])
const summary = computed(() =>
  formatItemConfigurationSummary(props.item.itemType, props.item.configuration)
)

const testing = ref(false)
const approval = ref<CommandApprovalRequest | null>(null)

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function commandConfiguration(item: WorkspaceItem): Record<string, unknown> | null {
  const parsed = commandConfigurationSchema.safeParse(item.configuration)
  return parsed.success ? { ...parsed.data } : null
}

function notifyResult(result: StepResult): void {
  const detail = result.message ?? result.error?.message ?? 'unknown error'
  if (result.state === 'opened' || result.state === 'stillRunning') {
    emit('notify', 'success', `${result.name} — ${detail}`)
  } else if (result.state === 'failed') {
    emit('notify', 'error', `${result.name} failed — ${detail}`)
  } else {
    emit('notify', 'success', `${result.name}: ${result.state}`)
  }
}

async function runTest(approved: boolean): Promise<void> {
  if (testing.value) return
  testing.value = true
  try {
    const result = await api.items.testLaunch(props.item.id, approved)
    notifyResult(result)
  } catch (error) {
    emit('notify', 'error', describeError(error))
  } finally {
    testing.value = false
  }
}

async function testLaunch(): Promise<void> {
  if (testing.value) return
  if (props.item.itemType === 'command') {
    const configuration = commandConfiguration(props.item)
    if (configuration === null) {
      emit('notify', 'error', `${props.item.name}: the command settings are invalid.`)
      return
    }
    if (configuration.autoRun !== true) {
      approval.value = {
        itemId: props.item.id,
        name: props.item.name,
        shell: configuration.shell === 'powershell' ? 'powershell' : 'cmd',
        script: text(configuration.script),
        workingDirectory: text(configuration.workingDirectory)
      }
      return
    }
  }
  await runTest(false)
}

async function runOnce(): Promise<void> {
  approval.value = null
  await runTest(true)
}

async function alwaysAllow(): Promise<void> {
  approval.value = null
  const configuration = commandConfiguration(props.item)
  if (configuration === null) return
  try {
    await api.items.update(props.item.id, {
      configuration: { ...configuration, autoRun: true }
    })
    emit('changed')
  } catch (error) {
    emit('notify', 'error', describeError(error))
    return
  }
  await runTest(false)
}
</script>

<template>
  <li
    data-testid="item-row"
    :data-item-id="item.id"
    :data-item-type="item.itemType"
    :data-item-name="item.name"
    :data-enabled="item.enabled ? 'true' : 'false'"
    class="aureon-card px-3.5 py-3 transition-colors duration-150 hover:bg-[var(--aureon-surface-2)]"
    :class="item.enabled ? '' : 'opacity-65'"
  >
    <div class="flex items-start gap-3">
      <span
        class="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--aureon-surface-2)] text-slate-300 ring-1 ring-inset ring-[var(--aureon-border)]"
      >
        <AppIcon :name="typeIcon" class="h-4 w-4" />
      </span>

      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <span data-testid="item-name" class="max-w-full truncate text-sm font-medium text-slate-100">
            {{ item.name }}
          </span>
          <span
            class="rounded-md bg-[var(--aureon-surface-3)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-400"
          >
            {{ typeLabel }}
          </span>
          <span
            v-if="!item.enabled"
            data-testid="item-disabled-badge"
            class="rounded-md bg-[var(--aureon-surface-3)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500"
          >
            Off
          </span>
          <span
            v-if="warning !== ''"
            data-testid="item-warning"
            :title="warning"
            class="inline-flex max-w-[24rem] items-center gap-1 rounded-md bg-amber-400/12 px-2 py-0.5 text-[11px] font-medium text-amber-300 ring-1 ring-inset ring-amber-400/30"
          >
            <AppIcon name="warning" class="h-3 w-3 shrink-0" />
            <span class="truncate">{{ warning }}</span>
          </span>
        </div>
        <p data-testid="item-summary" :title="summary" class="mt-0.5 truncate font-mono text-xs text-slate-400">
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
          class="relative mr-2 h-5 w-9 rounded-full border transition-colors duration-150"
          :class="
            item.enabled
              ? 'border-[var(--aureon-accent)] bg-[var(--aureon-accent)]'
              : 'border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-3)]'
          "
          @click="emit('toggle', !item.enabled)"
        >
          <span
            class="pointer-events-none absolute top-[1.5px] h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
            :style="{ transform: item.enabled ? 'translateX(1px)' : 'translateX(-14px)' }"
          ></span>
        </button>

        <button
          v-if="warning !== ''"
          type="button"
          data-testid="item-fix"
          class="mr-1 rounded-md border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-400/20"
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
          class="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-slate-100 disabled:opacity-30 disabled:hover:bg-transparent"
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
          class="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-slate-100 disabled:opacity-30 disabled:hover:bg-transparent"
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
          class="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-[var(--aureon-accent-ink)] disabled:opacity-40"
          @click="testLaunch"
        >
          <AppIcon name="play" class="h-4 w-4" />
        </button>
        <button
          type="button"
          data-testid="item-edit"
          aria-label="Edit"
          title="Edit"
          class="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-[var(--aureon-surface-3)] hover:text-slate-100"
          @click="emit('edit')"
        >
          <AppIcon name="pencil" class="h-4 w-4" />
        </button>
        <button
          type="button"
          data-testid="item-remove"
          aria-label="Remove"
          title="Remove"
          class="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-500/12 hover:text-red-300"
          @click="emit('remove')"
        >
          <AppIcon name="trash" class="h-4 w-4" />
        </button>
      </div>
    </div>
  </li>

  <CommandApprovalDialog
    v-if="approval !== null"
    :request="approval"
    @run-once="runOnce"
    @always-allow="alwaysAllow"
    @cancel="approval = null"
  />
</template>
