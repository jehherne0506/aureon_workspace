<script setup lang="ts">
/**
 * RestoreDialog: the three-stage Session Restore flow (Preview -> Run -> Report).
 *
 * 1. Preview calls `sessions:restorePreview` and groups every planned step into
 *    Will open, Will run, Will ask (unapproved commands, shown separately and
 *    never pre-checked), and Missing (red, with reason).
 * 2. Confirm starts `launch:restore` through the shared launch store. Any
 *    unapproved command is prompted one at a time by LaunchApprovalWatcher.
 * 3. Running & Report show the Session's Note at the top, followed by the
 *    result counts (opened / failed / skipped / still running) and per-step
 *    progress/reasons inside LaunchPanel.
 *
 * Restore reads the saved Session snapshot and never edits the Workspace.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { RestorePreview } from '@shared/types'
import { api, describeError } from '../services/api'
import { formatWhen } from '../services/format'
import { preferredLaunchMode } from '../services/launchView'
import { groupPreviewSteps, hasSessionNote } from '../services/restoreView'
import { workspaceBadge } from '../services/sessionView'
import { useLaunchStore } from '../stores/launch'
import { usePreferencesStore } from '../stores/preferences'
import { useWorkspacesStore } from '../stores/workspaces'
import { chipStyle } from '../ui/workspaceStyle'
import AppIcon from './AppIcon.vue'
import LaunchPanel from './LaunchPanel.vue'
import NotesPanel from './NotesPanel.vue'

const props = withDefaults(
  defineProps<{
    sessionId: string
    showViewSessionLink?: boolean
  }>(),
  { showViewSessionLink: false }
)

const emit = defineEmits<{
  close: []
}>()

const launchStore = useLaunchStore()
const prefs = usePreferencesStore()
const workspacesStore = useWorkspacesStore()

const loading = ref(true)
const loadError = ref('')
const startError = ref('')
const starting = ref(false)
const started = ref(false)
const preview = ref<RestorePreview | null>(null)

const groups = computed(() => (preview.value === null ? null : groupPreviewSteps(preview.value)))

const workspace = computed(() => {
  if (preview.value === null) return null
  return workspacesStore.find(preview.value.session.workspaceId)
})

const badge = computed(() => workspaceBadge(workspace.value))

const isRunningThisRestore = computed(
  () => started.value && launchStore.sessionId === props.sessionId && launchStore.running
)

const finishedResult = computed(() => {
  if (!started.value || launchStore.sessionId !== props.sessionId || launchStore.running) {
    return null
  }
  return launchStore.result
})

const canConfirmRestore = computed(
  () =>
    !loading.value &&
    !starting.value &&
    !launchStore.running &&
    preview.value !== null &&
    groups.value !== null &&
    groups.value.totalPlanned > 0
)

const notePresent = computed(() =>
  preview.value !== null ? hasSessionNote(preview.value.session.note) : false
)

async function loadPreview(): Promise<void> {
  loading.value = true
  loadError.value = ''
  startError.value = ''
  preview.value = null
  try {
    preview.value = await api.sessions.restorePreview(props.sessionId)
  } catch (error) {
    loadError.value = describeError(error)
  } finally {
    loading.value = false
  }
}

async function confirmRestore(): Promise<void> {
  if (!canConfirmRestore.value || preview.value === null) return
  startError.value = ''
  starting.value = true
  try {
    const mode = preferredLaunchMode(prefs.values.defaultLaunchMode)
    started.value = true
    await launchStore.restore(preview.value.session, mode)
  } catch (error) {
    started.value = false
    startError.value = describeError(error)
  } finally {
    starting.value = false
  }
}

function requestClose(): void {
  if (isRunningThisRestore.value || starting.value) return
  emit('close')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    requestClose()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void loadPreview()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})

watch(
  () => props.sessionId,
  () => {
    started.value = false
    starting.value = false
    void loadPreview()
  }
)
</script>

<template>
  <div
    data-testid="restore-dialog"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
    @click.self="requestClose"
  >
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="restore-dialog-title"
      class="flex max-h-[88vh] w-[700px] max-w-full flex-col overflow-hidden rounded-xl border border-slate-700/90 bg-slate-900 shadow-2xl shadow-black/70"
    >
      <!-- Header -->
      <header class="flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-4">
        <div class="flex min-w-0 items-start gap-3">
          <span
            class="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-lg"
            :style="chipStyle(badge.icon, badge.accent)"
          >
            <AppIcon :name="badge.icon" class="h-5 w-5" />
          </span>

          <div class="min-w-0">
            <h2
              id="restore-dialog-title"
              data-testid="restore-dialog-title"
              class="truncate text-base font-semibold text-slate-100"
            >
              <template v-if="preview !== null">
                {{ started ? 'Restore' : 'Restore preview' }} — {{ preview.session.name }}
              </template>
              <template v-else>Restore session</template>
            </h2>

            <p v-if="preview !== null" class="mt-0.5 text-xs text-slate-400">
              <span class="font-medium text-slate-300">{{ badge.name }}</span>
              <span> · Saved {{ formatWhen(preview.session.createdAt) }}</span>
              <span v-if="!started"> · Your workspace will not be changed.</span>
            </p>
            <p v-else class="mt-0.5 text-xs text-slate-400">
              Checking saved items before anything runs…
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="restore-close-x"
          :disabled="isRunningThisRestore || starting"
          title="Close"
          class="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          @click="requestClose"
        >
          <AppIcon name="x-mark" class="h-4 w-4" />
        </button>
      </header>

      <!-- Scrollable body -->
      <div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
        <!-- Loading state -->
        <div v-if="loading" data-testid="restore-loading" class="space-y-3 py-4">
          <div class="h-4 w-48 animate-pulse rounded bg-slate-800"></div>
          <div class="h-14 w-full animate-pulse rounded-lg bg-slate-800/70"></div>
          <div class="h-14 w-full animate-pulse rounded-lg bg-slate-800/70"></div>
        </div>

        <!-- Load error -->
        <div
          v-else-if="loadError"
          data-testid="restore-load-error"
          class="space-y-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200"
        >
          <p>{{ loadError }}</p>
          <button
            type="button"
            class="rounded-md border border-red-400/40 px-3 py-1 text-xs font-medium text-red-200 hover:bg-red-500/15"
            @click="loadPreview"
          >
            Try again
          </button>
        </div>

        <!-- PHASE 1: PREVIEW -->
        <template v-else-if="preview !== null && groups !== null && !started">
          <p
            v-if="startError"
            data-testid="restore-start-error"
            class="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300"
          >
            {{ startError }}
          </p>

          <!-- Summary pills -->
          <div
            v-if="groups.totalPlanned > 0"
            data-testid="restore-preview-summary"
            class="flex flex-wrap items-center gap-2 text-xs"
          >
            <span
              v-if="groups.willOpen.length > 0"
              class="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 font-medium text-emerald-300 ring-1 ring-inset ring-emerald-500/25"
            >
              <AppIcon name="check" class="h-3.5 w-3.5" />
              {{ groups.willOpen.length }} will open
            </span>
            <span
              v-if="groups.willRun.length > 0"
              class="inline-flex items-center gap-1.5 rounded-full bg-sky-500/10 px-2.5 py-0.5 font-medium text-sky-300 ring-1 ring-inset ring-sky-500/25"
            >
              <AppIcon name="terminal" class="h-3.5 w-3.5" />
              {{ groups.willRun.length }} will run
            </span>
            <span
              v-if="groups.willAsk.length > 0"
              class="inline-flex items-center gap-1.5 rounded-full bg-amber-400/10 px-2.5 py-0.5 font-medium text-amber-300 ring-1 ring-inset ring-amber-400/25"
            >
              <AppIcon name="shield" class="h-3.5 w-3.5" />
              {{ groups.willAsk.length }} will ask
            </span>
            <span
              v-if="groups.missing.length > 0"
              class="inline-flex items-center gap-1.5 rounded-full bg-red-500/10 px-2.5 py-0.5 font-medium text-red-300 ring-1 ring-inset ring-red-500/25"
            >
              <AppIcon name="warning" class="h-3.5 w-3.5" />
              {{ groups.missing.length }} missing
            </span>
          </div>

          <!-- Empty planned items -->
          <div
            v-if="groups.totalPlanned === 0"
            data-testid="restore-preview-empty"
            class="rounded-xl border border-dashed border-slate-700 bg-slate-950/40 px-5 py-8 text-center text-sm text-slate-400"
          >
            This session has no enabled items to restore.
          </div>

          <!-- Group 1: Will open -->
          <section
            v-if="groups.willOpen.length > 0"
            data-testid="restore-group-will-open"
            class="space-y-2"
          >
            <h3 class="text-xs font-medium uppercase tracking-wider text-emerald-400/90">
              Will open ({{ groups.willOpen.length }})
            </h3>
            <ul class="space-y-1.5">
              <li
                v-for="entry in groups.willOpen"
                :key="entry.step.index"
                data-testid="restore-preview-step"
                :data-step-index="entry.step.index"
                :data-step-name="entry.step.name"
                data-preview-group="will-open"
                class="flex items-start gap-3 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2"
              >
                <span class="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-emerald-500/10 text-emerald-300">
                  <AppIcon :name="entry.typeIcon" class="h-4 w-4" />
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="truncate text-sm font-medium text-slate-100">
                      {{ entry.step.name }}
                    </span>
                    <span class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-slate-400">
                      {{ entry.typeLabel }}
                    </span>
                  </div>
                  <p v-if="entry.summary" class="mt-0.5 truncate font-mono text-xs text-slate-400">
                    {{ entry.summary }}
                  </p>
                </div>
              </li>
            </ul>
          </section>

          <!-- Group 2: Will run (approved commands) -->
          <section
            v-if="groups.willRun.length > 0"
            data-testid="restore-group-will-run"
            class="space-y-2"
          >
            <h3 class="text-xs font-medium uppercase tracking-wider text-sky-400/90">
              Will run ({{ groups.willRun.length }})
            </h3>
            <ul class="space-y-1.5">
              <li
                v-for="entry in groups.willRun"
                :key="entry.step.index"
                data-testid="restore-preview-step"
                :data-step-index="entry.step.index"
                :data-step-name="entry.step.name"
                data-preview-group="will-run"
                class="flex items-start gap-3 rounded-lg border border-sky-500/25 bg-sky-500/[0.04] px-3 py-2"
              >
                <span class="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-sky-500/10 text-sky-300">
                  <AppIcon name="terminal" class="h-4 w-4" />
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="truncate text-sm font-medium text-slate-100">
                      {{ entry.step.name }}
                    </span>
                    <span class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-300">
                      {{ entry.shellLabel }}
                    </span>
                    <span class="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                      Approved
                    </span>
                  </div>
                  <p v-if="entry.summary" class="mt-0.5 truncate font-mono text-xs text-slate-400">
                    {{ entry.summary }}
                  </p>
                </div>
              </li>
            </ul>
          </section>

          <!-- Group 3: Will ask (unapproved commands — shown separately, never pre-checked) -->
          <section
            v-if="groups.willAsk.length > 0"
            data-testid="restore-group-will-ask"
            class="space-y-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.04] p-3.5"
          >
            <div class="flex items-start gap-2">
              <AppIcon name="shield" class="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div>
                <h3 class="text-xs font-medium uppercase tracking-wider text-amber-300">
                  Will ask before running ({{ groups.willAsk.length }})
                </h3>
                <p class="mt-0.5 text-xs text-slate-400">
                  These commands are not approved. Aureon will show each script and ask you one at
                  a time before it runs.
                </p>
              </div>
            </div>

            <ul class="space-y-1.5">
              <li
                v-for="entry in groups.willAsk"
                :key="entry.step.index"
                data-testid="restore-preview-step"
                :data-step-index="entry.step.index"
                :data-step-name="entry.step.name"
                data-preview-group="will-ask"
                class="flex items-start gap-3 rounded-lg border border-amber-400/20 bg-slate-950/60 px-3 py-2"
              >
                <span class="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-amber-400/10 text-amber-300">
                  <AppIcon name="terminal" class="h-4 w-4" />
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="truncate text-sm font-medium text-slate-100">
                      {{ entry.step.name }}
                    </span>
                    <span class="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-300">
                      {{ entry.shellLabel }}
                    </span>
                  </div>
                  <p v-if="entry.summary" class="mt-0.5 truncate font-mono text-xs text-slate-400">
                    {{ entry.summary }}
                  </p>
                </div>
              </li>
            </ul>
          </section>

          <!-- Group 4: Missing (red, with reason) -->
          <section
            v-if="groups.missing.length > 0"
            data-testid="restore-group-missing"
            class="space-y-2 rounded-xl border border-red-500/30 bg-red-500/[0.05] p-3.5"
          >
            <div class="flex items-start gap-2">
              <AppIcon name="warning" class="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <div>
                <h3 class="text-xs font-medium uppercase tracking-wider text-red-300">
                  Missing ({{ groups.missing.length }})
                </h3>
                <p class="mt-0.5 text-xs text-red-200/80">
                  These items cannot be opened right now. Restore will still open the rest and
                  report these as failed.
                </p>
              </div>
            </div>

            <ul class="space-y-1.5">
              <li
                v-for="entry in groups.missing"
                :key="entry.step.index"
                data-testid="restore-preview-step"
                :data-step-index="entry.step.index"
                :data-step-name="entry.step.name"
                data-preview-group="missing"
                :data-preview-problem="entry.step.problem"
                class="flex items-start gap-3 rounded-lg border border-red-500/25 bg-slate-950/60 px-3 py-2"
              >
                <span class="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-md bg-red-500/10 text-red-300">
                  <AppIcon :name="entry.typeIcon" class="h-4 w-4" />
                </span>
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="truncate text-sm font-medium text-red-200">
                      {{ entry.step.name }}
                    </span>
                    <span class="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-red-300">
                      {{ entry.typeLabel }}
                    </span>
                  </div>
                  <p v-if="entry.summary" class="mt-0.5 truncate font-mono text-xs text-slate-400">
                    {{ entry.summary }}
                  </p>
                  <p data-testid="restore-missing-reason" class="mt-1 text-xs text-red-300">
                    {{ entry.reason }}
                  </p>
                </div>
              </li>
            </ul>
          </section>

          <!-- Disabled items footnote -->
          <p v-if="groups.disabledCount > 0" class="text-xs text-slate-500">
            {{
              groups.disabledCount === 1
                ? '1 disabled item from when this session was saved is left out.'
                : `${groups.disabledCount} disabled items from when this session was saved are left out.`
            }}
          </p>

          <!-- Compact Note reminder before running -->
          <section
            v-if="notePresent"
            data-testid="restore-preview-note"
            class="space-y-1.5 rounded-lg border border-slate-800 bg-slate-950/45 px-3.5 py-2.5"
          >
            <p class="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Saved note
            </p>
            <p
              v-if="preview.session.note.currentObjective"
              class="text-xs text-slate-200"
            >
              <span class="text-slate-500">Objective:</span>
              {{ preview.session.note.currentObjective }}
            </p>
            <p v-if="preview.session.note.nextAction" class="text-xs text-slate-300">
              <span class="text-slate-500">Next action:</span>
              {{ preview.session.note.nextAction }}
            </p>
          </section>
        </template>

        <!-- PHASE 2 & 3: RUNNING AND FINAL REPORT -->
        <template v-else-if="preview !== null && started">
          <!-- Session's Note at the top of the Restore report -->
          <div data-testid="restore-report-note">
            <NotesPanel :note="preview.session.note" readonly />
          </div>

          <!-- Result counts tiles once Restore finishes -->
          <div
            v-if="finishedResult !== null"
            data-testid="restore-report-counts"
            class="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
          >
            <div
              class="rounded-lg border px-3 py-2"
              :class="
                finishedResult.counts.opened > 0
                  ? 'border-emerald-500/30 bg-emerald-500/10'
                  : 'border-slate-800 bg-slate-950/50'
              "
            >
              <p class="text-[11px] uppercase tracking-wider text-slate-400">Opened</p>
              <p
                data-testid="restore-count-opened"
                class="mt-0.5 text-lg font-semibold"
                :class="finishedResult.counts.opened > 0 ? 'text-emerald-300' : 'text-slate-400'"
              >
                {{ finishedResult.counts.opened }}
              </p>
            </div>

            <div
              class="rounded-lg border px-3 py-2"
              :class="
                finishedResult.counts.failed > 0
                  ? 'border-red-500/35 bg-red-500/10'
                  : 'border-slate-800 bg-slate-950/50'
              "
            >
              <p class="text-[11px] uppercase tracking-wider text-slate-400">Failed</p>
              <p
                data-testid="restore-count-failed"
                class="mt-0.5 text-lg font-semibold"
                :class="finishedResult.counts.failed > 0 ? 'text-red-300' : 'text-slate-400'"
              >
                {{ finishedResult.counts.failed }}
              </p>
            </div>

            <div
              class="rounded-lg border px-3 py-2"
              :class="
                finishedResult.counts.skipped > 0
                  ? 'border-amber-400/30 bg-amber-400/10'
                  : 'border-slate-800 bg-slate-950/50'
              "
            >
              <p class="text-[11px] uppercase tracking-wider text-slate-400">Skipped</p>
              <p
                data-testid="restore-count-skipped"
                class="mt-0.5 text-lg font-semibold"
                :class="finishedResult.counts.skipped > 0 ? 'text-amber-300' : 'text-slate-400'"
              >
                {{ finishedResult.counts.skipped }}
              </p>
            </div>

            <div
              class="rounded-lg border px-3 py-2"
              :class="
                finishedResult.counts.stillRunning > 0
                  ? 'border-sky-500/30 bg-sky-500/10'
                  : 'border-slate-800 bg-slate-950/50'
              "
            >
              <p class="text-[11px] uppercase tracking-wider text-slate-400">Still running</p>
              <p
                data-testid="restore-count-still-running"
                class="mt-0.5 text-lg font-semibold"
                :class="
                  finishedResult.counts.stillRunning > 0 ? 'text-sky-300' : 'text-slate-400'
                "
              >
                {{ finishedResult.counts.stillRunning }}
              </p>
            </div>
          </div>

          <!-- Per-step progress, errors, Retry/Skip, Stop, Cancel -->
          <LaunchPanel :session-id="preview.session.id" title="Restore" />
        </template>
      </div>

      <!-- Footer -->
      <footer class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 px-5 py-3">
        <p class="flex items-center gap-1.5 text-xs text-slate-500">
          <AppIcon name="lock" class="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span v-if="!started">Reads this saved session only.</span>
          <span v-else-if="isRunningThisRestore">Restoring from the saved session…</span>
          <span v-else>Your workspace was not changed.</span>
        </p>

        <div class="flex items-center gap-2">
          <template v-if="!started">
            <button
              type="button"
              data-testid="restore-cancel"
              class="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
              @click="requestClose"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid="restore-confirm"
              :disabled="!canConfirmRestore"
              class="inline-flex items-center gap-1.5 rounded-md bg-sky-500 px-3.5 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              @click="confirmRestore"
            >
              <AppIcon name="play" class="h-4 w-4" />
              {{ starting ? 'Starting…' : 'Restore session' }}
            </button>
          </template>

          <template v-else>
            <router-link
              v-if="showViewSessionLink && !isRunningThisRestore && preview !== null"
              :to="{ name: 'session', params: { id: preview.session.id } }"
              data-testid="restore-view-session"
              class="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
              @click="emit('close')"
            >
              View session
            </router-link>
            <button
              type="button"
              data-testid="restore-done"
              :disabled="isRunningThisRestore"
              class="rounded-md bg-sky-500 px-3.5 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              @click="requestClose"
            >
              Done
            </button>
          </template>
        </div>
      </footer>
    </div>
  </div>
</template>
