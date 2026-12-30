<script setup lang="ts">
/**
 * Renders a Workspace's identity badge: a Fraunces monogram, an emoji, or an
 * outline AppIcon inside a matte tinted square matching its accent colour.
 */
import { computed } from 'vue'
import { chipStyle, parseWorkspaceIdentity } from '../ui/workspaceStyle'
import AppIcon from './AppIcon.vue'

const props = withDefaults(
  defineProps<{
    icon: string
    accent: string
    size?: 'xs' | 'sm' | 'md' | 'lg'
  }>(),
  { size: 'md' }
)

const identity = computed(() => parseWorkspaceIdentity(props.icon))
const style = computed(() => chipStyle(props.icon, props.accent))

const boxClass = computed(() => {
  switch (props.size) {
    case 'xs':
      return 'h-7 w-7 rounded-md'
    case 'sm':
      return 'h-9 w-9 rounded-lg'
    case 'lg':
      return 'h-[52px] w-[52px] rounded-xl'
    default:
      return 'h-11 w-11 rounded-xl'
  }
})

const iconClass = computed(() => {
  switch (props.size) {
    case 'xs':
      return 'h-3.5 w-3.5'
    case 'sm':
      return 'h-4 w-4'
    case 'lg':
      return 'h-6 w-6'
    default:
      return 'h-5 w-5'
  }
})

const monogramClass = computed(() => {
  switch (props.size) {
    case 'xs':
      return 'text-[11px]'
    case 'sm':
      return 'text-[13px]'
    case 'lg':
      return 'text-[19px]'
    default:
      return 'text-[15px]'
  }
})

const emojiClass = computed(() => {
  switch (props.size) {
    case 'xs':
      return 'text-[14px]'
    case 'sm':
      return 'text-[17px]'
    case 'lg':
      return 'text-[24px]'
    default:
      return 'text-[20px]'
  }
})
</script>

<template>
  <span
    class="grid shrink-0 place-items-center select-none"
    :class="boxClass"
    :style="style"
  >
    <span
      v-if="identity.kind === 'monogram'"
      class="font-display font-medium leading-none tracking-tight"
      :class="monogramClass"
    >
      {{ identity.text }}
    </span>
    <span
      v-else-if="identity.kind === 'emoji'"
      class="leading-none"
      :class="emojiClass"
    >
      {{ identity.emoji }}
    </span>
    <AppIcon
      v-else
      :name="identity.icon"
      :class="iconClass"
    />
  </span>
</template>
