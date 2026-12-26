<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { Workspace } from '@shared/types'
import { api, describeError } from '../services/api'

const router = useRouter()

const workspaces = ref<Workspace[]>([])
const name = ref('')
const description = ref('')
const error = ref('')
const busy = ref(false)

async function loadWorkspaces(): Promise<void> {
  try {
    workspaces.value = await api.workspaces.list({})
  } catch (loadError) {
    error.value = describeError(loadError)
  }
}

async function createWorkspace(): Promise<void> {
  if (busy.value) return
  error.value = ''
  busy.value = true
  try {
    const created = await api.workspaces.create({
      name: name.value,
      description: description.value
    })
    await router.push({ name: 'workspace', params: { id: created.id } })
  } catch (createError) {
    error.value = describeError(createError)
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  void loadWorkspaces()
})
</script>

<template>
  <div class="space-y-8">
    <section class="space-y-2">
      <h2 class="text-lg font-medium text-slate-200">Home</h2>
      <p class="text-sm text-slate-400">
        A workspace holds the applications, folders, websites and commands of one activity.
      </p>
    </section>

    <section class="max-w-md space-y-3 rounded border border-slate-800 p-4">
      <h3 class="text-base font-medium text-slate-100">New workspace</h3>
      <form class="space-y-2" @submit.prevent="createWorkspace">
        <label class="block text-sm text-slate-300">
          Name
          <input
            v-model="name"
            data-testid="workspace-name-input"
            class="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
            placeholder="Development"
          />
        </label>
        <label class="block text-sm text-slate-300">
          Description
          <input
            v-model="description"
            data-testid="workspace-description-input"
            class="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
            placeholder="Optional"
          />
        </label>
        <button
          type="submit"
          data-testid="create-workspace-button"
          :disabled="busy"
          class="rounded bg-slate-200 px-3 py-1 text-sm font-medium text-slate-900 disabled:opacity-50"
        >
          Create workspace
        </button>
        <p v-if="error" data-testid="home-error" class="text-sm text-red-400">{{ error }}</p>
      </form>
    </section>

    <section v-if="workspaces.length > 0" class="max-w-md space-y-2">
      <h3 class="text-base font-medium text-slate-100">Your workspaces</h3>
      <ul class="space-y-1" data-testid="workspace-links">
        <li v-for="workspace in workspaces" :key="workspace.id">
          <router-link
            :to="{ name: 'workspace', params: { id: workspace.id } }"
            class="text-sm text-sky-400 hover:underline"
          >
            {{ workspace.name }}
          </router-link>
          <span v-if="workspace.description" class="text-sm text-slate-500">
            — {{ workspace.description }}
          </span>
        </li>
      </ul>
    </section>
  </div>
</template>
