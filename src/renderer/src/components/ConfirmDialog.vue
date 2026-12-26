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
  <div
    data-testid="confirm-dialog"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    @click.self="emit('cancel')"
  >
    <div
      role="alertdialog"
      aria-modal="true"
      class="w-[420px] max-w-full rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-2xl shadow-black/50"
    >
      <h2 class="text-base font-medium text-slate-100">{{ title }}</h2>
      <p class="mt-2 text-sm leading-relaxed text-slate-400">{{ message }}</p>
      <div class="mt-5 flex justify-end gap-2">
        <button
          type="button"
          data-testid="confirm-cancel"
          class="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
          @click="emit('cancel')"
        >
          {{ cancelLabel }}
        </button>
        <button
          type="button"
          data-testid="confirm-accept"
          class="rounded-md px-3 py-1.5 text-sm font-medium"
          :class="
            danger
              ? 'bg-red-500 text-slate-950 hover:bg-red-400'
              : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
          "
          @click="emit('confirm')"
        >
          {{ confirmLabel }}
        </button>
      </div>
    </div>
  </div>
</template>
