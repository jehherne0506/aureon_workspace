/**
 * Pure view-model helpers for RestoreDialog.vue, kept out of Vue so grouping,
 * copy, and edge cases are covered by unit tests.
 */

import { orderPlan } from '@shared/plan'
import type {
  PreviewProblem,
  PreviewStep,
  RestorePreview,
  SessionNote,
  SnapshotItem
} from '@shared/types'
import { formatItemConfigurationSummary, ITEM_TYPE_ICON, ITEM_TYPE_LABEL } from './itemView'

export interface RestorePreviewEntry {
  step: PreviewStep
  typeLabel: string
  typeIcon: string
  summary: string
  reason: string
  /** Set for commands: 'cmd.exe' or 'Windows PowerShell'. */
  shellLabel: string
}

export interface RestorePreviewGroups {
  /** Applications, folders and websites that are ready to open. */
  willOpen: RestorePreviewEntry[]
  /** Approved commands (autoRun true) that will run without asking. */
  willRun: RestorePreviewEntry[]
  /** Unapproved commands shown separately and never pre-checked. */
  willAsk: RestorePreviewEntry[]
  /** Items whose executable, folder, or command script is missing. */
  missing: RestorePreviewEntry[]
  /** Items that were disabled when the Session was saved. */
  disabledCount: number
  /** Total enabled items in the Restore plan. */
  totalPlanned: number
}

/** Plain-language explanation for each PreviewProblem. */
export function previewProblemReason(problem: PreviewProblem): string {
  switch (problem) {
    case 'missing-exe':
      return 'Application file not found on disk. This step will be reported as failed.'
    case 'missing-folder':
      return 'Folder not found on disk. This step will be reported as failed.'
    case 'empty-command':
      return 'Command script is empty. This step will be reported as failed.'
    case 'unapproved-command':
      return 'Not approved yet. Aureon will ask before running it.'
  }
}

const INVALID_STEP_REASON = 'This item has invalid settings. This step will be reported as failed.'

function shellLabelOf(item: SnapshotItem | undefined): string {
  if (item === undefined || item.itemType !== 'command') return ''
  return item.configuration.shell === 'powershell' ? 'Windows PowerShell' : 'cmd.exe'
}

/** Groups a RestorePreview's steps into the four display sections. */
export function groupPreviewSteps(preview: RestorePreview): RestorePreviewGroups {
  const ordered = orderPlan(preview.session.snapshot.items)
  const disabledCount = preview.session.snapshot.items.filter((item) => !item.enabled).length

  const willOpen: RestorePreviewEntry[] = []
  const willRun: RestorePreviewEntry[] = []
  const willAsk: RestorePreviewEntry[] = []
  const missing: RestorePreviewEntry[] = []

  for (const step of preview.steps) {
    const item = ordered[step.index]
    const entry: RestorePreviewEntry = {
      step,
      typeLabel: ITEM_TYPE_LABEL[step.kind],
      typeIcon: ITEM_TYPE_ICON[step.kind],
      summary:
        item !== undefined ? formatItemConfigurationSummary(item.itemType, item.configuration) : '',
      reason:
        step.problem !== undefined
          ? previewProblemReason(step.problem)
          : step.willRun
            ? ''
            : INVALID_STEP_REASON,
      shellLabel: shellLabelOf(item)
    }

    if (step.problem === 'unapproved-command') {
      willAsk.push(entry)
    } else if (step.problem !== undefined || !step.willRun) {
      missing.push(entry)
    } else if (step.kind === 'command') {
      willRun.push(entry)
    } else {
      willOpen.push(entry)
    }
  }

  return {
    willOpen,
    willRun,
    willAsk,
    missing,
    disabledCount,
    totalPlanned: preview.steps.length
  }
}

/** True when the Session's Note has at least one non-empty field. */
export function hasSessionNote(note: SessionNote): boolean {
  return (
    note.currentObjective.trim() !== '' ||
    note.nextAction.trim() !== '' ||
    note.content.trim() !== ''
  )
}
