<script setup lang="ts">
/**
 * Geometric Aureon brand mark: a precision folded A / Möbius prism ribbon
 * with a warm golden-amber apex spark at the right gap. Crisp at every size
 * and tuned for both dark ("Obsidian Studio") and light ("Alabaster Paper").
 */
import { computed, useId } from 'vue'

const props = withDefaults(
  defineProps<{
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  }>(),
  { size: 'md' }
)

const uid = useId()
const gradLeft = computed(() => `aureon-left-${uid}`)
const gradBottom = computed(() => `aureon-bottom-${uid}`)
const gradRight = computed(() => `aureon-right-${uid}`)
const gradSpark = computed(() => `aureon-spark-${uid}`)
const glowId = computed(() => `aureon-glow-${uid}`)

const sizeClass = computed(() => {
  switch (props.size) {
    case 'xs':
      return 'h-4 w-4'
    case 'sm':
      return 'h-6 w-6'
    case 'md':
      return 'h-8 w-8'
    case 'lg':
      return 'h-11 w-11'
    case 'xl':
      return 'h-14 w-14'
  }
})
</script>

<template>
  <svg
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    :class="[sizeClass, 'shrink-0']"
    aria-hidden="true"
  >
    <defs>
      <linearGradient :id="gradLeft" x1="12" y1="54" x2="34" y2="8" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="var(--aureon-mark-dark, #5a6478)" />
        <stop offset="55%" stop-color="var(--aureon-mark-mid, #9aa4b6)" />
        <stop offset="100%" stop-color="var(--aureon-mark-light, #e6eaf2)" />
      </linearGradient>

      <linearGradient :id="gradBottom" x1="10" y1="50" x2="54" y2="48" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="var(--aureon-mark-edge, #464f62)" />
        <stop offset="50%" stop-color="var(--aureon-mark-mid, #8c96a8)" />
        <stop offset="100%" stop-color="var(--aureon-mark-light, #cfd6e2)" />
      </linearGradient>

      <linearGradient :id="gradRight" x1="32" y1="10" x2="52" y2="52" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="var(--aureon-mark-light, #e8ecf4)" />
        <stop offset="100%" stop-color="var(--aureon-mark-dark, #687387)" />
      </linearGradient>

      <linearGradient :id="gradSpark" x1="37" y1="22" x2="49" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#ffd26a" />
        <stop offset="55%" stop-color="#f5b83d" />
        <stop offset="100%" stop-color="#d98a06" />
      </linearGradient>

      <radialGradient :id="glowId" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#f5b83d" stop-opacity="0.55" />
        <stop offset="100%" stop-color="#f5b83d" stop-opacity="0" />
      </radialGradient>
    </defs>

    <!-- Subtle warm halo behind the amber gap -->
    <circle cx="43.5" cy="27.5" r="10.5" :fill="`url(#${glowId})`" />

    <!-- Bottom fold / crossbar ribbon -->
    <path
      d="M15.2 49.5L47.8 49.5C51.6 49.5 53.9 45.4 52 42.1L47.2 33.9L38.6 38.9L42.8 46.2C43.1 46.8 42.7 47.5 42 47.5H20.8C20 47.5 19.6 46.6 20 46L30.8 27.3L22.2 22.3L11.4 41.2C9.2 45 11.9 49.5 15.2 49.5Z"
      :fill="`url(#${gradBottom})`"
    />

    <!-- Right upper bevel leading into the spark gap -->
    <path
      d="M36.3 11.6C34.4 8.3 29.6 8.3 27.7 11.6L21.8 21.8L30.4 26.8L32.8 22.6L36.2 28.5L44.8 23.5L36.3 11.6Z"
      :fill="`url(#${gradRight})`"
    />

    <!-- Left primary ascending facet -->
    <path
      d="M11.6 49.5C8.5 49.5 6.6 46.1 8.2 43.4L27.7 11.5C29.4 8.7 33.3 8.5 35.3 11L21.1 35.6L16.2 44.1C14.7 46.7 13.1 49.5 11.6 49.5Z"
      :fill="`url(#${gradLeft})`"
    />

    <!-- Inner crisp bevel shadow line for architectural depth -->
    <path
      d="M21.8 21.8L30.4 26.8L20 44.8"
      stroke="rgba(0,0,0,0.16)"
      stroke-width="0.9"
      stroke-linecap="round"
      stroke-linejoin="round"
    />

    <!-- Right gap warm amber core -->
    <path
      d="M37.4 29.9L46.1 24.9C46.8 24.5 47.7 24.7 48.1 25.4L49.4 27.6C49.8 28.3 49.6 29.2 48.9 29.6L40.2 34.6C39.5 35 38.6 34.8 38.2 34.1L36.9 31.9C36.5 31.2 36.7 30.3 37.4 29.9Z"
      :fill="`url(#${gradSpark})`"
    />
  </svg>
</template>
