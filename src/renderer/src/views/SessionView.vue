<script setup lang="ts">
/**
 * Placeholder for one Session. The session detail screen arrives in P10 and
 * Restore in P11.
 */
defineProps<{ id: string }>()
</script>

<template>
  <div class="space-y-3" data-testid="session-placeholder">
    <router-link
      :to="{ name: 'home' }"
      class="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
    >
      ← Home
    </router-link>
    <h1 class="text-2xl font-semibold tracking-tight text-slate-100">Session</h1>
    <p class="max-w-lg text-sm leading-relaxed text-slate-400">
      The session detail screen is not built yet.
    </p>
  </div>
</template>
