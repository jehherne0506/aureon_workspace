<script setup lang="ts">
/**
 * Add or edit a Website item: name, URL (http/https only) and the browser.
 * "default" hands the URL to Windows; Chrome or Edge opens that browser when
 * it is installed, otherwise the default browser is used.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { websiteConfigurationSchema } from '@shared/schemas'
import type { BrowserChoice, WorkspaceItem } from '@shared/types'
import { api, describeError } from '../services/api'
import { problemsText, saveErrorMessage } from '../services/problems'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ workspaceId: string; item?: WorkspaceItem | null }>()

const emit = defineEmits<{
  (event: 'saved', item: WorkspaceItem): void
  (event: 'close'): void
}>()

const BROWSERS: Array<{ value: BrowserChoice; label: string }> = [
  { value: 'default', label: 'Default browser' },
  { value: 'chrome', label: 'Google Chrome' },
  { value: 'edge', label: 'Microsoft Edge' }
]

function initial(): { name: string; url: string; browser: BrowserChoice } {
  const parsed = websiteConfigurationSchema.safeParse(props.item?.configuration ?? {})
  return {
    name: props.item?.name ?? '',
    url: parsed.success ? parsed.data.url : '',
    browser: parsed.success ? parsed.data.browser : 'default'
  }
}

const form = reactive(initial())
const error = ref('')
const busy = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)

const title = computed(() => (props.item ? 'Edit website' : 'Add website'))

async function submit(): Promise<void> {
  if (busy.value) return
  error.value = ''

  const name = form.name.trim()
  if (name === '') {
    error.value = 'A name is required.'
    return
  }

  const configuration = { url: form.url.trim(), browser: form.browser }

  busy.value = true
  try {
    const validation = await api.items.validate('website', configuration)
    if (!validation.valid) {
      error.value = problemsText(validation.problems)
      return
    }

    const saved = props.item
      ? await api.items.update(props.item.id, { name, configuration })
      : await api.items.create({
          workspaceId: props.workspaceId,
          itemType: 'website',
          name,
          configuration
        })
    emit('saved', saved)
  } catch (submitError) {
    error.value = saveErrorMessage(submitError)
  } finally {
    busy.value = false
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void nextTick(() => nameInput.value?.focus())
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div
    data-testid="website-editor"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    @click.self="emit('close')"
  >
    <form
      class="w-[500px] max-w-full rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50"
      @submit.prevent="submit"
    >
      <header class="flex items-center gap-3 border-b border-slate-800 px-5 py-4">
        <span class="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-emerald-400/10 text-emerald-300">
          <AppIcon name="globe" class="h-5 w-5" />
        </span>
        <h2 class="text-base font-medium text-slate-100">{{ title }}</h2>
      </header>

      <div class="space-y-3 px-5 py-4">
        <label class="block text-sm text-slate-300">
          Name
          <input
            ref="nameInput"
            v-model="form.name"
            data-testid="website-editor-name"
            class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            placeholder="TryHackMe"
            maxlength="120"
          />
        </label>

        <label class="block text-sm text-slate-300">
          URL
          <input
            v-model="form.url"
            data-testid="website-editor-url"
            type="text"
            class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-600 focus:border-sky-500 focus:outline-none"
            placeholder="https://tryhackme.com"
          />
        </label>

        <label class="block text-sm text-slate-300">
          Browser
          <select
            v-model="form.browser"
            data-testid="website-editor-browser"
            class="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
          >
            <option v-for="browser in BROWSERS" :key="browser.value" :value="browser.value">
              {{ browser.label }}
            </option>
          </select>
        </label>

        <p class="text-xs text-slate-500">
          Only http:// and https:// addresses are accepted. A named browser is used when it is
          installed; otherwise the default browser opens the page.
        </p>

        <p v-if="error" data-testid="website-editor-error" class="text-sm text-red-400">
          {{ error }}
        </p>
      </div>

      <footer class="flex justify-end gap-2 border-t border-slate-800 px-5 py-3">
        <button
          type="button"
          data-testid="website-editor-cancel"
          class="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          type="submit"
          data-testid="website-editor-save"
          :disabled="busy"
          class="rounded-md bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          {{ props.item ? 'Save changes' : 'Add website' }}
        </button>
      </footer>
    </form>
  </div>
</template>
