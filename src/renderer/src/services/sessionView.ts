/**
 * Pure presentation helpers for Sessions and frozen items: suggested names,
 * item target summaries, capability lines, snapshot breakdown counts, and
 * workspace grouping.
 */
import type { ItemConfiguration, ItemType, SessionSummary, SnapshotItem, Workspace } from '@shared/types'

export const ITEM_TYPE_LABEL: Record<ItemType, string> = {
  application: 'Application',
  folder: 'Folder',
  website: 'Website',
  command: 'Command'
}

export const ITEM_TYPE_ICON: Record<ItemType, string> = {
  application: 'app-window',
  folder: 'folder',
  website: 'globe',
  command: 'terminal'
}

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

function asText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function formatDayMonth(date: Date): string {
  const day = date.getDate()
  const month = SHORT_MONTHS[date.getMonth()] ?? 'Jan'
  return `${day} ${month}`
}

function formatHoursMinutes(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function clampName(text: string, max = 120): string {
  if (text.length <= max) return text
  return `${text.slice(0, max - 1).trimEnd()}…`
}

/** Default suggested name: "<Workspace> — <d MMM>" (for example, "Development — 27 Dec"). */
export function suggestSessionName(workspaceName: string, now: Date = new Date()): string {
  const base = workspaceName.trim() || 'Workspace'
  return clampName(`${base} — ${formatDayMonth(now)}`)
}

/**
 * Quick-pick session name suggestions:
 * 1. "<Workspace> — <d MMM>" (default)
 * 2. "<Workspace> — <Current objective>" (when the workspace has a non-empty objective)
 * 3. "<Workspace> — <d MMM>, <HH:MM>" (helpful when saving multiple sessions on one day)
 */
export function suggestSessionNames(
  workspaceName: string,
  currentObjective = '',
  now: Date = new Date()
): string[] {
  const base = workspaceName.trim() || 'Workspace'
  const dayMonth = formatDayMonth(now)
  const candidates: string[] = [clampName(`${base} — ${dayMonth}`)]

  const cleanObjective = currentObjective.replace(/\s+/g, ' ').trim()
  if (cleanObjective !== '') {
    const shortObjective =
      cleanObjective.length > 56 ? `${cleanObjective.slice(0, 55).trimEnd()}…` : cleanObjective
    candidates.push(clampName(`${base} — ${shortObjective}`))
  }

  candidates.push(clampName(`${base} — ${dayMonth}, ${formatHoursMinutes(now)}`))
  return Array.from(new Set(candidates))
}

/** Formats one item's configuration into a concise, scannable summary line. */
export function formatItemConfigurationSummary(
  itemType: ItemType,
  configuration: ItemConfiguration
): string {
  switch (itemType) {
    case 'application': {
      const exePath = asText(configuration.exePath)
      const args = Array.isArray(configuration.args) ? configuration.args.map(String) : []
      const delay = typeof configuration.delayMs === 'number' ? configuration.delayMs : 0
      const line = [exePath, ...args].filter((part) => part !== '').join(' ')
      return delay > 0 ? `${line} · ${delay} ms delay` : line
    }
    case 'folder': {
      const path = asText(configuration.path)
      const description = asText(configuration.description)
      return description === '' ? path : `${path} — ${description}`
    }
    case 'website': {
      const url = asText(configuration.url)
      const browser = asText(configuration.browser)
      return browser === '' || browser === 'default' ? url : `${url} · ${browser}`
    }
    case 'command': {
      const shell = asText(configuration.shell)
      const script = asText(configuration.script)
      const approvalLabel = configuration.autoRun === true ? 'always allowed' : 'asks first'
      const lifeLabel = configuration.keepRunning === true ? 'keeps running' : 'ends with Aureon'
      const timeout =
        typeof configuration.timeoutMs === 'number' ? ` · ${configuration.timeoutMs} ms timeout` : ''
      return `${shell}: ${script} · ${approvalLabel} · ${lifeLabel}${timeout}`
    }
  }
}

export type CapabilityTone = 'ready' | 'ask' | 'disabled'

export interface SnapshotItemView {
  typeLabel: string
  typeIcon: string
  summary: string
  capability: string
  capabilityTone: CapabilityTone
}

/** Describes a frozen SnapshotItem and what Restore will do with it. */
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

  return {
    typeLabel,
    typeIcon,
    summary,
    capability: 'Reopens',
    capabilityTone: 'ready'
  }
}

/** Returns a new copy of frozen snapshot items ordered by sortOrder ascending. */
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
    if (item.itemType === 'application') result.applications += 1
    else if (item.itemType === 'folder') result.folders += 1
    else if (item.itemType === 'website') result.websites += 1
    else if (item.itemType === 'command') result.commands += 1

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
 * Groups Sessions by Workspace. Inside each group, pinned Sessions appear
 * first, then newest first. Groups with a pinned Session come first, then
 * groups ordered by their newest Session, then by Workspace name.
 */
export function groupSessionsByWorkspace(
  sessions: readonly SessionSummary[],
  workspaces: readonly Workspace[]
): SessionWorkspaceGroup[] {
  const workspaceById = new Map(workspaces.map((ws) => [ws.id, ws]))
  const buckets = new Map<string, SessionSummary[]>()

  for (const session of sessions) {
    const bucket = buckets.get(session.workspaceId)
    if (bucket === undefined) {
      buckets.set(session.workspaceId, [session])
    } else {
      bucket.push(session)
    }
  }

  const groups: SessionWorkspaceGroup[] = []
  for (const [workspaceId, list] of buckets.entries()) {
    const workspace = workspaceById.get(workspaceId)
    const sorted = [...list].sort(compareSessions)
    groups.push({
      workspaceId,
      workspaceName: workspace?.name ?? 'Unknown workspace',
      icon: workspace?.icon ?? 'folder',
      accent: workspace?.accent ?? 'slate',
      archived: workspace !== undefined && workspace.archivedAt !== null,
      workspaceExists: workspace !== undefined,
      sessions: sorted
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
