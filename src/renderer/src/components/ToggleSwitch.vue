<script setup lang="ts">
/**
 * Accessible toggle switch for boolean preferences with a spring-eased thumb.
 */
defineProps<{
  modelValue: boolean
  disabled?: boolean
  label?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="label"
    :disabled="disabled"
    class="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--aureon-accent-light)]/70 disabled:cursor-not-allowed disabled:opacity-50"
    :class="
      modelValue
        ? 'border-[var(--aureon-accent)] bg-[var(--aureon-accent)]'
        : 'border-[var(--aureon-border-strong)] bg-[var(--aureon-surface-3)] hover:border-slate-600'
    "
    @click="emit('update:modelValue', !modelValue)"
  >
    <span
      class="pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.28)] ring-1 ring-black/10 transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)]"
      :class="modelValue ? 'translate-x-[22px]' : 'translate-x-[3px]'"
    ></span>
  </button>
</template>
