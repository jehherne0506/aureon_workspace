<script setup lang="ts">
/**
 * Watches every Launch for an unapproved Command (launch:progress, state
 * 'awaiting') and asks the user with the first-run dialog. It sits in the
 * app frame so a Launch started from Home or a Workspace is asked the same
 * way (ADR 0008). The answer goes back with launch:respond.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { CommandApprovalRequest } from '@shared/types'
import { api } from '../services/api'
import CommandApprovalDialog from './CommandApprovalDialog.vue'

interface PendingApproval {
  launchId: string
  stepIndex: number
  request: CommandApprovalRequest
}

const pending = ref<PendingApproval | null>(null)
let stopListening: (() => void) | null = null
let answering = false

async function answer(allow: boolean, always: boolean): Promise<void> {
  const current = pending.value
  if (current === null || answering) return
  answering = true
  try {
    await api.launch.respond(current.launchId, current.stepIndex, allow, always)
  } catch {
    // The step is no longer waiting; the Launch moved on without this answer.
  } finally {
    answering = false
    if (pending.value === current) pending.value = null
  }
}

onMounted(() => {
  stopListening = api.events.onLaunchProgress((event) => {
    if (event.state === 'awaiting' && event.approval !== undefined) {
      pending.value = {
        launchId: event.launchId,
        stepIndex: event.stepIndex,
        request: event.approval
      }
      return
    }
    const current = pending.value
    if (
      current !== null &&
      current.launchId === event.launchId &&
      current.stepIndex === event.stepIndex
    ) {
      pending.value = null
    }
  })
})

onBeforeUnmount(() => {
  stopListening?.()
  stopListening = null
})
</script>

<template>
  <CommandApprovalDialog
    v-if="pending !== null"
    :request="pending.request"
    @run-once="answer(true, false)"
    @always-allow="answer(true, true)"
    @cancel="answer(false, false)"
  />
</template>
