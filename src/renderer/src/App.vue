<script setup lang="ts">
/**
 * The root component chooses between the full AppShell frame (main window)
 * and the frameless Quick Launcher view (/launcher).
 */
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import AppShell from './components/AppShell.vue'

const route = useRoute()
const isLauncher = computed(() => route.name === 'launcher')
</script>

<template>
  <router-view v-if="isLauncher" />
  <AppShell v-else />
</template>
