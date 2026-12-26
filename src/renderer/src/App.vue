<script setup lang="ts">
import { APP_NAME } from '@shared/constants'
</script>

<template>
  <div class="flex h-full flex-col">
    <header class="border-b border-slate-800 px-6 py-4">
      <h1 class="text-xl font-semibold tracking-tight text-slate-100">{{ APP_NAME }}</h1>
      <p class="text-sm text-slate-400">Keeps a working environment persistent.</p>
    </header>

    <main class="flex-1 overflow-auto px-6 py-6">
      <router-view />
    </main>
  </div>
</template>
