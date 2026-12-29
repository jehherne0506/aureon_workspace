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
  <Transition name="dialog" appear>
    <div
      data-testid="website-editor"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      @click.self="emit('close')"
    >
      <form
        class="aureon-dialog w-[500px] max-w-full overflow-hidden"
        @submit.prevent="submit"
      >
        <header class="flex items-center gap-3 border-b border-[var(--aureon-border)] px-5 py-4">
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
            class="aureon-input mt-1 w-full px-3 py-2 text-sm"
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
            class="aureon-input mt-1 w-full px-3 py-2 text-sm"
            placeholder="https://tryhackme.com"
          />
        </label>

        <label class="block text-sm text-slate-300">
          Browser
          <select
            v-model="form.browser"
            data-testid="website-editor-browser"
            class="aureon-input mt-1 w-full px-3 py-2 text-sm"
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

      <footer class="flex justify-end gap-2 border-t border-[var(--aureon-border)] px-5 py-3">
        <button
          type="button"
          data-testid="website-editor-cancel"
          class="aureon-btn-secondary px-3.5 py-1.5 text-sm"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          type="submit"
          data-testid="website-editor-save"
          :disabled="busy"
          class="aureon-btn-primary px-4 py-1.5 text-sm"
        >
          {{ props.item ? 'Save changes' : 'Add website' }}
        </button>
      </footer>
      </form>
    </div>
  </Transition>
</template>
