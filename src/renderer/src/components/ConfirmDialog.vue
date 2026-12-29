<script setup lang="ts">
/**
 * A yes/no dialog for actions that cannot be undone (deleting a Workspace).
 */
import { onBeforeUnmount, onMounted } from 'vue'

withDefaults(
  defineProps<{
    title: string
    message: string
    confirmLabel?: string
    cancelLabel?: string
    danger?: boolean
  }>(),
  { confirmLabel: 'Delete', cancelLabel: 'Cancel', danger: true }
)

const emit = defineEmits<{
  (event: 'confirm'): void
  (event: 'cancel'): void
}>()

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('cancel')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Transition name="dialog" appear>
    <div
      data-testid="confirm-dialog"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      @click.self="emit('cancel')"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        class="aureon-dialog w-[420px] max-w-full p-5"
      >
        <h2 class="text-base font-semibold tracking-[-0.015em] text-slate-100">{{ title }}</h2>
        <p class="mt-2 text-sm leading-relaxed text-slate-400">{{ message }}</p>
        <div class="mt-5 flex justify-end gap-2">
          <button
            type="button"
            data-testid="confirm-cancel"
            class="aureon-btn-secondary px-3.5 py-1.5 text-sm"
            @click="emit('cancel')"
          >
            {{ cancelLabel }}
          </button>
          <button
            type="button"
            data-testid="confirm-accept"
            class="rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-all active:scale-[0.98]"
            :class="
              danger
                ? 'bg-red-500 text-white hover:bg-red-400'
                : 'aureon-btn-primary'
            "
            @click="emit('confirm')"
          >
            {{ confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>
