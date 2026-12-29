<script setup lang="ts">
/**
 * Accessible toggle switch for boolean preferences.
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
    class="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 disabled:cursor-not-allowed disabled:opacity-50"
    :class="
      modelValue
        ? 'border-sky-500 bg-sky-500'
        : 'border-slate-700 bg-slate-800 hover:border-slate-600'
    "
    @click="emit('update:modelValue', !modelValue)"
  >
    <span
      class="pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150"
      :class="modelValue ? 'translate-x-5.5' : 'translate-x-0.5'"
    ></span>
  </button>
</template>
