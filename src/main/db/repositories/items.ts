import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { ItemConfiguration, ItemType, WorkspaceItem } from '../models'
import { flag, integer, json, nowIso, text, type Row } from '../rows'

const COLUMNS =
  'id, workspace_id, item_type, name, configuration_json, sort_order, enabled, created_at, updated_at'

function toItem(row: Row): WorkspaceItem {
  return {
    id: text(row.id),
    workspaceId: text(row.workspace_id),
    itemType: text(row.item_type) as ItemType,
    name: text(row.name),
    configuration: json<ItemConfiguration>(row.configuration_json, {}),
    sortOrder: integer(row.sort_order),
    enabled: flag(row.enabled),
    createdAt: text(row.created_at),
    updatedAt: text(row.updated_at)
  }
}

export interface CreateItemInput {
  workspaceId: string
  itemType: ItemType
  name: string
  configuration: ItemConfiguration
  /** Defaults to one past the last item in the Workspace. */
  sortOrder?: number
  enabled?: boolean
}

export interface UpdateItemInput {
  name?: string
  configuration?: ItemConfiguration
  enabled?: boolean
}

function nextSortOrder(db: DatabaseSync, workspaceId: string): number {
  const row = db
    .prepare(
      'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM workspace_items WHERE workspace_id = ?'
    )
    .get(workspaceId)
  return integer(row?.next)
}

/** Items of one Workspace in display order (enabled or not). */
export function listItemsByWorkspace(db: DatabaseSync, workspaceId: string): WorkspaceItem[] {
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM workspace_items
       WHERE workspace_id = ?
       ORDER BY sort_order ASC, created_at ASC`
    )
    .all(workspaceId)
  return rows.map((row) => toItem(row))
}

export function getItem(db: DatabaseSync, id: string): WorkspaceItem | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM workspace_items WHERE id = ?`).get(id)
  return row === undefined ? null : toItem(row)
}

export function createItem(db: DatabaseSync, input: CreateItemInput): WorkspaceItem {
  const timestamp = nowIso()
  const item: WorkspaceItem = {
    id: randomUUID(),
    workspaceId: input.workspaceId,
    itemType: input.itemType,
    name: input.name,
    configuration: input.configuration,
    sortOrder: input.sortOrder ?? nextSortOrder(db, input.workspaceId),
    enabled: input.enabled ?? true,
    createdAt: timestamp,
    updatedAt: timestamp
  }
  db.prepare(
    `INSERT INTO workspace_items (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    item.id,
    item.workspaceId,
    item.itemType,
    item.name,
    JSON.stringify(item.configuration),
    item.sortOrder,
    item.enabled ? 1 : 0,
    item.createdAt,
    item.updatedAt
  )
  return item
}

export function updateItem(
  db: DatabaseSync,
  id: string,
  patch: UpdateItemInput
): WorkspaceItem | null {
  const current = getItem(db, id)
  if (current === null) return null
  const next: WorkspaceItem = {
    ...current,
    name: patch.name ?? current.name,
    configuration: patch.configuration ?? current.configuration,
    enabled: patch.enabled ?? current.enabled,
    updatedAt: nowIso()
  }
  db.prepare(
    `UPDATE workspace_items
     SET name = ?, configuration_json = ?, enabled = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    next.name,
    JSON.stringify(next.configuration),
    next.enabled ? 1 : 0,
    next.updatedAt,
    id
  )
  return next
}

export function setItemEnabled(
  db: DatabaseSync,
  id: string,
  enabled: boolean
): WorkspaceItem | null {
  return updateItem(db, id, { enabled })
}

export function removeItem(db: DatabaseSync, id: string): boolean {
  const result = db.prepare('DELETE FROM workspace_items WHERE id = ?').run(id)
  return Number(result.changes) > 0
}

/**
 * Puts the given items at sort_order 0..n-1. Ids that belong to another
 * Workspace are ignored so one Workspace can never reorder another's items.
 */
export function reorderItems(db: DatabaseSync, workspaceId: string, ids: string[]): void {
  const stamp = nowIso()
  const statement = db.prepare(
    'UPDATE workspace_items SET sort_order = ?, updated_at = ? WHERE id = ? AND workspace_id = ?'
  )
  db.exec('BEGIN IMMEDIATE')
  try {
    let position = 0
    for (const id of ids) {
      const result = statement.run(position, stamp, id, workspaceId)
      if (Number(result.changes) > 0) position += 1
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
