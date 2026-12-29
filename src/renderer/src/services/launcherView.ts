/**
 * Pure filtering, ranking and list-building helpers for the Quick Launcher.
 * Kept separate from LauncherView.vue so keyboard navigation and search
 * ranking can be unit-tested without mounting the DOM.
 */

import type { SessionSummary, Workspace } from '@shared/types'

/** Maximum number of recent Sessions displayed in the launcher. */
export const LAUNCHER_RECENT_SESSION_LIMIT = 3

export type LauncherEntry =
  | { kind: 'workspace'; id: string; workspace: Workspace }
  | { kind: 'session'; id: string; session: SessionSummary; workspaceName: string }

/**
 * Ranks active workspaces against `query`:
 * - Empty query: favourites first, preserving existing sort order.
 * - Non-empty query: matches name or description (case-insensitive),
 *   ranking name prefix matches first, then name contains, then description,
 *   with favourites as a tie-breaker.
 */
export function filterLauncherWorkspaces(
  workspaces: readonly Workspace[],
  query: string
): Workspace[] {
  const active = workspaces.filter((workspace) => workspace.archivedAt === null)
  const trimmed = query.trim().toLowerCase()

  if (trimmed === '') {
    return [...active].sort((a, b) => {
      if (a.favourite !== b.favourite) return a.favourite ? -1 : 1
      return a.sortOrder - b.sortOrder
    })
  }

  const scored: Array<{ workspace: Workspace; score: number }> = []
  for (const workspace of active) {
    const name = workspace.name.toLowerCase()
    const desc = workspace.description.toLowerCase()
    let score = -1
    if (name.startsWith(trimmed)) score = 0
    else if (name.includes(trimmed)) score = 1
    else if (desc.includes(trimmed)) score = 2

    if (score >= 0) scored.push({ workspace, score })
  }

  scored.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score
    if (a.workspace.favourite !== b.workspace.favourite) return a.workspace.favourite ? -1 : 1
    return a.workspace.sortOrder - b.workspace.sortOrder
  })

  return scored.map((entry) => entry.workspace)
}

/**
 * Returns up to 3 most recent Sessions (by createdAt DESC).
 * When `query` is non-empty, filters by session name, description, or workspace name.
 */
export function filterLauncherSessions(
  sessions: readonly SessionSummary[],
  workspaceNames: Readonly<Record<string, string>>,
  query: string
): SessionSummary[] {
  const newestFirst = [...sessions].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const trimmed = query.trim().toLowerCase()

  if (trimmed === '') {
    return newestFirst.slice(0, LAUNCHER_RECENT_SESSION_LIMIT)
  }

  return newestFirst
    .filter((session) => {
      const wsName = (workspaceNames[session.workspaceId] ?? '').toLowerCase()
      return (
        session.name.toLowerCase().includes(trimmed) ||
        session.description.toLowerCase().includes(trimmed) ||
        wsName.includes(trimmed)
      )
    })
    .slice(0, LAUNCHER_RECENT_SESSION_LIMIT)
}

/** Builds the flat keyboard-navigable list of workspaces followed by recent sessions. */
export function buildLauncherEntries(
  workspaces: readonly Workspace[],
  sessions: readonly SessionSummary[],
  workspaceNames: Readonly<Record<string, string>>,
  query: string
): LauncherEntry[] {
  const matchedWorkspaces = filterLauncherWorkspaces(workspaces, query)
  const matchedSessions = filterLauncherSessions(sessions, workspaceNames, query)

  const entries: LauncherEntry[] = matchedWorkspaces.map((workspace) => ({
    kind: 'workspace',
    id: workspace.id,
    workspace
  }))

  for (const session of matchedSessions) {
    entries.push({
      kind: 'session',
      id: session.id,
      session,
      workspaceName: workspaceNames[session.workspaceId] ?? 'Unknown workspace'
    })
  }

  return entries
}
