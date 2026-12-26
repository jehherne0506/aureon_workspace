import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Workspace } from '../models'
import { flag, integer, nullableText, nowIso, text, type Row } from '../rows'
import { createItem, listItemsByWorkspace } from './items'

const COLUMNS =
  'id, name, description, icon, accent, favourite, sort_order, archived_at, last_opened_at, created_at, updated_at'

function toWorkspace(row: Row): Workspace {
  return {
    id: text(row.id),
    name: text(row.name),
    description: text(row.description),
    icon: text(row.icon),
    accent: text(row.accent),
    favourite: flag(row.favourite),
    sortOrder: integer(row.sort_order),
    archivedAt: nullableText(row.archived_at),
    lastOpenedAt: nullableText(row.last_opened_at),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at)
  }
}

export interface CreateWorkspaceInput {
  name: string
  description?: string
  icon?: string
  accent?: string
  favourite?: boolean
  /** Defaults to one past the last Workspace. */
  sortOrder?: number
}

export interface UpdateWorkspaceInput {
  name?: string
  description?: string
  icon?: string
  accent?: string
}

function nextSortOrder(db: DatabaseSync): number {
  const row = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM workspaces')
    .get()
  return integer(row?.next)
}

/** Active Workspaces by sort_order; archived ones only when asked for. */
export function listWorkspaces(
  db: DatabaseSync,
  options: { includeArchived?: boolean } = {}
): Workspace[] {
  const where = options.includeArchived === true ? '' : 'WHERE archived_at IS NULL'
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM workspaces ${where}
       ORDER BY sort_order ASC, name COLLATE NOCASE ASC`
    )
    .all()
  return rows.map((row) => toWorkspace(row))
}

export function getWorkspace(db: DatabaseSync, id: string): Workspace | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM workspaces WHERE id = ?`).get(id)
  return row === undefined ? null : toWorkspace(row)
}

export function createWorkspace(db: DatabaseSync, input: CreateWorkspaceInput): Workspace {
  const timestamp = nowIso()
  const workspace: Workspace = {
    id: randomUUID(),
    name: input.name,
    description: input.description ?? '',
    icon: input.icon ?? 'folder',
    accent: input.accent ?? 'slate',
    favourite: input.favourite ?? false,
    sortOrder: input.sortOrder ?? nextSortOrder(db),
    archivedAt: null,
    lastOpenedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp
  }
  db.prepare(
    `INSERT INTO workspaces (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    workspace.id,
    workspace.name,
    workspace.description,
    workspace.icon,
    workspace.accent,
    workspace.favourite ? 1 : 0,
    workspace.sortOrder,
    workspace.archivedAt,
    workspace.lastOpenedAt,
    workspace.createdAt,
    workspace.updatedAt
  )
  return workspace
}

/** Updates the given fields and stamps updated_at. Null when the id is unknown. */
export function updateWorkspace(
  db: DatabaseSync,
  id: string,
  patch: UpdateWorkspaceInput
): Workspace | null {
  const current = getWorkspace(db, id)
  if (current === null) return null
  const next: Workspace = {
    ...current,
    name: patch.name ?? current.name,
    description: patch.description ?? current.description,
    icon: patch.icon ?? current.icon,
    accent: patch.accent ?? current.accent,
    updatedAt: nowIso()
  }
  db.prepare(
    `UPDATE workspaces
     SET name = ?, description = ?, icon = ?, accent = ?, updated_at = ?
     WHERE id = ?`
  ).run(next.name, next.description, next.icon, next.accent, next.updatedAt, id)
  return next
}

/** Deletes the Workspace; its items, note and Sessions go with it (cascade). */
export function removeWorkspace(db: DatabaseSync, id: string): boolean {
  const result = db.prepare('DELETE FROM workspaces WHERE id = ?').run(id)
  return Number(result.changes) > 0
}

/**
 * Copies a Workspace and its items as new rows. The copy is a new row, so the
 * original and the copy never share an item. The Note and Sessions stay with
 * the original only.
 */
export function duplicateWorkspace(db: DatabaseSync, id: string): Workspace | null {
  const source = getWorkspace(db, id)
  if (source === null) return null

  const items = listItemsByWorkspace(db, id)
  db.exec('BEGIN IMMEDIATE')
  try {
    const copy = createWorkspace(db, {
      name: `${source.name} (copy)`,
      description: source.description,
      icon: source.icon,
      accent: source.accent,
      favourite: false
    })
    for (const item of items) {
      createItem(db, {
        workspaceId: copy.id,
        itemType: item.itemType,
        name: item.name,
        configuration: item.configuration,
        sortOrder: item.sortOrder,
        enabled: item.enabled
      })
    }
    db.exec('COMMIT')
    return copy
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function setTimestamped(
  db: DatabaseSync,
  id: string,
  assignments: string,
  value: string | number | null
): Workspace | null {
  const result = db
    .prepare(`UPDATE workspaces SET ${assignments}, updated_at = ? WHERE id = ?`)
    .run(value, nowIso(), id)
  return Number(result.changes) > 0 ? getWorkspace(db, id) : null
}

export function setArchived(
  db: DatabaseSync,
  id: string,
  archived: boolean
): Workspace | null {
  return setTimestamped(db, id, 'archived_at = ?', archived ? nowIso() : null)
}

export function setFavourite(
  db: DatabaseSync,
  id: string,
  favourite: boolean
): Workspace | null {
  return setTimestamped(db, id, 'favourite = ?', favourite ? 1 : 0)
}

/** Puts the given Workspaces at sort_order 0..n-1. Unknown ids are ignored. */
export function reorderWorkspaces(db: DatabaseSync, ids: string[]): void {
  const stamp = nowIso()
  const statement = db.prepare('UPDATE workspaces SET sort_order = ?, updated_at = ? WHERE id = ?')
  db.exec('BEGIN IMMEDIATE')
  try {
    let position = 0
    for (const id of ids) {
      const result = statement.run(position, stamp, id)
      if (Number(result.changes) > 0) position += 1
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/** Records that the Workspace was launched just now. */
export function touchLastOpened(db: DatabaseSync, id: string): Workspace | null {
  const stamp = nowIso()
  return setTimestamped(db, id, 'last_opened_at = ?', stamp)
}
