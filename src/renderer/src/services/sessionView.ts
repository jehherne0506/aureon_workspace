/**
 * Presentation helpers for Sessions. They suggest Session names, say what
 * Restore will do with each frozen item, count the frozen items by kind, and
 * group Sessions by Workspace.
 */
import type { SessionSummary, SnapshotItem, Workspace } from '@shared/types'
import { excerpt, formatTime } from './format'
import { formatItemConfigurationSummary, ITEM_TYPE_ICON, ITEM_TYPE_LABEL } from './itemView'

/**
 * Fixed English month names, so the suggested name reads "27 Dec" on every
 * machine, as the plan asks, whatever the system locale is.
 */
const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
] as const

/** The longest name sessions:create accepts. */
const MAX_SESSION_NAME = 120

function formatDayMonth(date: Date): string {
  const month = SHORT_MONTHS[date.getMonth()] ?? 'Jan'
  return `${date.getDate()} ${month}`
}

function workspaceLabel(workspaceName: string): string {
  return workspaceName.trim() || 'Workspace'
}

/** Default suggested name: "<Workspace> — <d MMM>" (for example, "Development — 27 Dec"). */
export function suggestSessionName(workspaceName: string, now: Date = new Date()): string {
  return excerpt(`${workspaceLabel(workspaceName)} — ${formatDayMonth(now)}`, MAX_SESSION_NAME)
}

/**
 * Quick-pick Session names, default first:
 * 1. "<Workspace> — <d MMM>"
 * 2. "<Workspace> — <Current objective>", when the Note has an objective
 * 3. "<Workspace> — <d MMM>, <HH:MM>", useful for several Sessions in one day
 */
export function suggestSessionNames(
  workspaceName: string,
  currentObjective = '',
  now: Date = new Date()
): string[] {
  const base = workspaceLabel(workspaceName)
  const dayMonth = formatDayMonth(now)
  const candidates: string[] = [suggestSessionName(workspaceName, now)]

  const objective = excerpt(currentObjective, 56)
  if (objective !== '') {
    candidates.push(excerpt(`${base} — ${objective}`, MAX_SESSION_NAME))
  }

  candidates.push(
    excerpt(`${base} — ${dayMonth}, ${formatTime(now.toISOString())}`, MAX_SESSION_NAME)
  )
  return Array.from(new Set(candidates))
}

export type CapabilityTone = 'ready' | 'ask' | 'disabled'

export interface SnapshotItemView {
  typeLabel: string
  typeIcon: string
  summary: string
  capability: string
  capabilityTone: CapabilityTone
}

/** Describes a frozen item and what Restore will do with it. */
export function describeSnapshotItem(item: SnapshotItem): SnapshotItemView {
  const typeLabel = ITEM_TYPE_LABEL[item.itemType]
  const typeIcon = ITEM_TYPE_ICON[item.itemType]
  const summary = formatItemConfigurationSummary(item.itemType, item.configuration)

  if (!item.enabled) {
    return {
      typeLabel,
      typeIcon,
      summary,
      capability: 'Disabled when saved — will not open',
      capabilityTone: 'disabled'
    }
  }

  if (item.itemType === 'command') {
    const approved = item.configuration.autoRun === true
    return {
      typeLabel,
      typeIcon,
      summary,
      capability: approved ? 'Command — approved, will run' : 'Command — will ask',
      capabilityTone: approved ? 'ready' : 'ask'
    }
  }

  return { typeLabel, typeIcon, summary, capability: 'Reopens', capabilityTone: 'ready' }
}

/** A copy of the frozen items in their saved order. */
export function sortSnapshotItems(items: readonly SnapshotItem[]): SnapshotItem[] {
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder)
}

export interface SnapshotBreakdown {
  total: number
  enabled: number
  disabled: number
  reopens: number
  approvedCommands: number
  unapprovedCommands: number
  applications: number
  folders: number
  websites: number
  commands: number
}

const KIND_KEY = {
  application: 'applications',
  folder: 'folders',
  website: 'websites',
  command: 'commands'
} as const

export function countSnapshotBreakdown(
  items: ReadonlyArray<Pick<SnapshotItem, 'itemType' | 'enabled' | 'configuration'>>
): SnapshotBreakdown {
  const result: SnapshotBreakdown = {
    total: items.length,
    enabled: 0,
    disabled: 0,
    reopens: 0,
    approvedCommands: 0,
    unapprovedCommands: 0,
    applications: 0,
    folders: 0,
    websites: 0,
    commands: 0
  }

  for (const item of items) {
    result[KIND_KEY[item.itemType]] += 1

    if (!item.enabled) {
      result.disabled += 1
      continue
    }

    result.enabled += 1
    if (item.itemType === 'command') {
      if (item.configuration.autoRun === true) result.approvedCommands += 1
      else result.unapprovedCommands += 1
    } else {
      result.reopens += 1
    }
  }

  return result
}

/** How a Workspace is shown next to its Sessions, with safe fallbacks. */
export interface WorkspaceBadge {
  name: string
  icon: string
  accent: string
}

export function workspaceBadge(workspace: Workspace | null | undefined): WorkspaceBadge {
  return {
    name: workspace?.name ?? 'Unknown workspace',
    icon: workspace?.icon ?? 'folder',
    accent: workspace?.accent ?? 'slate'
  }
}

export interface SessionWorkspaceGroup {
  workspaceId: string
  workspaceName: string
  icon: string
  accent: string
  archived: boolean
  workspaceExists: boolean
  sessions: SessionSummary[]
}

function compareSessions(a: SessionSummary, b: SessionSummary): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
  return b.createdAt.localeCompare(a.createdAt)
}

/**
 * Groups Sessions by Workspace. Inside a group, pinned Sessions come first,
 * then the newest. Groups that hold a pinned Session come first, then groups
 * with the newest Session, then by Workspace name.
 */
export function groupSessionsByWorkspace(
  sessions: readonly SessionSummary[],
  workspaces: readonly Workspace[]
): SessionWorkspaceGroup[] {
  const workspaceById = new Map(workspaces.map((ws) => [ws.id, ws]))
  const buckets = new Map<string, SessionSummary[]>()

  for (const session of sessions) {
    const bucket = buckets.get(session.workspaceId)
    if (bucket === undefined) buckets.set(session.workspaceId, [session])
    else bucket.push(session)
  }

  const groups: SessionWorkspaceGroup[] = []
  for (const [workspaceId, list] of buckets.entries()) {
    const workspace = workspaceById.get(workspaceId)
    const badge = workspaceBadge(workspace)
    groups.push({
      workspaceId,
      workspaceName: badge.name,
      icon: badge.icon,
      accent: badge.accent,
      archived: workspace !== undefined && workspace.archivedAt !== null,
      workspaceExists: workspace !== undefined,
      sessions: [...list].sort(compareSessions)
    })
  }

  groups.sort((a, b) => {
    const aPinned = a.sessions.some((s) => s.pinned)
    const bPinned = b.sessions.some((s) => s.pinned)
    if (aPinned !== bPinned) return aPinned ? -1 : 1

    const aLatest = a.sessions.reduce((max, s) => (s.createdAt > max ? s.createdAt : max), '')
    const bLatest = b.sessions.reduce((max, s) => (s.createdAt > max ? s.createdAt : max), '')
    if (aLatest !== bLatest) return bLatest.localeCompare(aLatest)

    return a.workspaceName.localeCompare(b.workspaceName, undefined, { sensitivity: 'base' })
  })

  return groups
}

/** "1 session" or "4 sessions". */
export function sessionCountLabel(count: number): string {
  return count === 1 ? '1 session' : `${count} sessions`
}

/** Plain-language confirmation copy when deleting a saved Session. */
export function sessionDeleteMessage(name: string): string {
  return `Delete saved session “${name}”? Its workspace will not be changed. Only this saved session is removed.`
}
