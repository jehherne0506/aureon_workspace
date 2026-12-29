/**
 * Session Restore planning and previewing.
 *
 * Restore reads a saved Session's frozen snapshot and never writes back to
 * the Workspace, its items, or the Session (GLOSSARY, ADR 0008, ADR 0013).
 *
 * Both `buildRestorePreview` and `launch:restore` use `buildRestorePlan` so
 * the preview step indices match the stepIndex values that `runLaunch` emits.
 */

import {
  applicationConfigurationSchema,
  folderConfigurationSchema,
  websiteConfigurationSchema
} from '@shared/schemas'
import type {
  PreviewStep,
  RestorePreview,
  Session,
  SnapshotItem,
  WorkspaceItem
} from '@shared/types'
import { statPathKind, type ItemPathDeps } from '../security/itemPaths'
import { resolveExecutable } from '../security/paths'
import { buildPlan, type PlanStep } from './plan'

/**
 * Turns a frozen SnapshotItem into the WorkspaceItem shape the shared Launch
 * engine expects. Lives in memory only — never written to the database.
 */
export function snapshotItemToWorkspaceItem(session: Session, item: SnapshotItem): WorkspaceItem {
  return {
    id: item.itemId,
    workspaceId: session.workspaceId,
    itemType: item.itemType,
    name: item.name,
    configuration: item.configuration,
    sortOrder: item.sortOrder,
    enabled: item.enabled,
    createdAt: session.createdAt,
    updatedAt: session.createdAt
  }
}

/**
 * Plans the enabled items of a saved Session in engine order (apps, folders,
 * websites by sortOrder, then commands by sortOrder).
 */
export function buildRestorePlan(session: Session): PlanStep[] {
  const items = session.snapshot.items.map((item) => snapshotItemToWorkspaceItem(session, item))
  return buildPlan(items)
}

async function previewStep(step: PlanStep, deps: ItemPathDeps): Promise<PreviewStep> {
  const { index, kind, item } = step
  const statKind = deps.statKind ?? statPathKind
  const checkExecutable =
    deps.resolveExecutable ?? ((exePath: string) => resolveExecutable(exePath))

  if (kind === 'application') {
    const parsed = applicationConfigurationSchema.safeParse(item.configuration)
    if (!parsed.success) {
      return { index, kind, name: item.name, willRun: false, problem: 'missing-exe' }
    }
    const resolution = await checkExecutable(parsed.data.exePath)
    if (!resolution.ok) {
      return { index, kind, name: item.name, willRun: false, problem: 'missing-exe' }
    }
    return { index, kind, name: item.name, willRun: true }
  }

  if (kind === 'folder') {
    const parsed = folderConfigurationSchema.safeParse(item.configuration)
    if (!parsed.success) {
      return { index, kind, name: item.name, willRun: false, problem: 'missing-folder' }
    }
    let pathKind: 'file' | 'directory' | 'missing'
    try {
      pathKind = await statKind(parsed.data.path)
    } catch {
      pathKind = 'missing'
    }
    if (pathKind !== 'directory') {
      return { index, kind, name: item.name, willRun: false, problem: 'missing-folder' }
    }
    return { index, kind, name: item.name, willRun: true }
  }

  if (kind === 'website') {
    const parsed = websiteConfigurationSchema.safeParse(item.configuration)
    return { index, kind, name: item.name, willRun: parsed.success }
  }

  // Command: empty script is reported separately; unapproved commands are
  // never pre-checked and will ask one at a time during Restore (ADR 0008).
  const rawScript = item.configuration.script
  if (typeof rawScript !== 'string' || rawScript.trim() === '') {
    return { index, kind, name: item.name, willRun: false, problem: 'empty-command' }
  }
  if (item.configuration.autoRun === true) {
    return { index, kind, name: item.name, willRun: true }
  }
  return { index, kind, name: item.name, willRun: false, problem: 'unapproved-command' }
}

/**
 * Checks each enabled item in the Session's snapshot so the Restore dialog
 * can group items into will open, will run, will ask, and missing.
 */
export async function buildRestorePreview(
  session: Session,
  deps: ItemPathDeps = {}
): Promise<RestorePreview> {
  const plan = buildRestorePlan(session)
  const steps = await Promise.all(plan.map((step) => previewStep(step, deps)))
  return { session, steps }
}
