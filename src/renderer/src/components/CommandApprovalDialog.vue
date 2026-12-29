<script setup lang="ts">
/**
 * The first-run dialog for a Command that has not been approved yet
 * (ADR 0008). It shows the shell, the exact script text and the working
 * directory, then offers Cancel / Run once / Always allow.
 *
 * The request comes from the main process, so the text on screen is the
 * text the shell will receive.
 */
import { computed, onBeforeUnmount, onMounted } from 'vue'
import type { CommandApprovalRequest } from '@shared/types'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ request: CommandApprovalRequest }>()

const emit = defineEmits<{
  (event: 'run-once'): void
  (event: 'always-allow'): void
  (event: 'cancel'): void
}>()

const SHELL_LABEL: Record<CommandApprovalRequest['shell'], string> = {
  cmd: 'cmd.exe',
  powershell: 'Windows PowerShell'
}

const shellLabel = computed(() => SHELL_LABEL[props.request.shell])
const canAlwaysAllow = computed(() => props.request.canAlwaysAllow !== false)

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('cancel')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Transition name="dialog" appear>
    <div
      data-testid="command-approval-dialog"
      class="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      @click.self="emit('cancel')"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-approval-title"
        class="aureon-dialog w-[560px] max-w-full overflow-hidden border border-amber-400/35"
      >
        <header class="flex items-center gap-3 border-b border-[var(--aureon-border)] px-5 py-4">
        <span class="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-amber-400/10 text-amber-300">
          <AppIcon name="shield" class="h-5 w-5" />
        </span>
        <div class="min-w-0">
          <h2 id="command-approval-title" class="text-base font-medium text-slate-100">
            Run this command?
          </h2>
          <p data-testid="command-approval-name" class="truncate text-xs text-slate-400">
            {{ request.name }} has not been approved yet.
          </p>
        </div>
      </header>

      <div class="space-y-3 px-5 py-4">
        <div class="space-y-1">
          <p class="text-xs uppercase tracking-wider text-slate-500">Shell</p>
          <p data-testid="command-approval-shell" class="font-mono text-sm text-slate-200">
            {{ shellLabel }}
          </p>
        </div>

        <div class="space-y-1">
          <p class="text-xs uppercase tracking-wider text-slate-500">Script</p>
          <pre
            data-testid="command-approval-script"
            class="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
          >{{ request.script }}</pre>
        </div>

        <div class="space-y-1">
          <p class="text-xs uppercase tracking-wider text-slate-500">Working directory</p>
          <p
            data-testid="command-approval-workdir"
            class="break-all font-mono text-xs text-slate-300"
          >
            {{ request.workingDirectory === '' ? 'None set — the folder Aureon runs in' : request.workingDirectory }}
          </p>
        </div>

        <p class="text-xs text-slate-500">
          <template v-if="canAlwaysAllow">
            Nothing runs until you choose. "Always allow" runs this command without asking from now
            on; editing its script asks again.
          </template>
          <template v-else>
            Nothing runs until you choose. Restoring a session never changes your workspace, so this
            choice applies to this restore only.
          </template>
        </p>
      </div>

      <footer class="flex flex-wrap justify-end gap-2 border-t border-[var(--aureon-border)] px-5 py-3">
        <button
          type="button"
          data-testid="command-approval-cancel"
          class="aureon-btn-secondary px-3.5 py-1.5 text-sm"
          @click="emit('cancel')"
        >
          Cancel
        </button>
        <button
          type="button"
          data-testid="command-approval-once"
          :class="
            canAlwaysAllow
              ? 'rounded-lg border border-[var(--aureon-accent)]/50 px-3.5 py-1.5 text-sm font-medium text-[var(--aureon-accent-ink)] transition-colors hover:bg-[var(--aureon-accent-soft)]'
              : 'aureon-btn-primary px-4 py-1.5 text-sm'
          "
          @click="emit('run-once')"
        >
          Run once
        </button>
        <button
          v-if="canAlwaysAllow"
          type="button"
          data-testid="command-approval-always"
          class="aureon-btn-primary px-4 py-1.5 text-sm"
          @click="emit('always-allow')"
        >
          Always allow
        </button>
      </footer>
      </div>
    </div>
  </Transition>
</template>
