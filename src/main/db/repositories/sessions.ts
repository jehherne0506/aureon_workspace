import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  EMPTY_SESSION_NOTE,
  type ItemConfiguration,
  type Session,
  type SessionNote,
  type SessionSnapshot,
  type SessionSummary,
  type SnapshotItem
} from '../models'
import { escapeLike, flag, json, nowIso, text, type Row } from '../rows'
import { listItemsByWorkspace } from './items'
import { getNote } from './notes'

const SUMMARY_COLUMNS =
  'id, workspace_id, name, description, snapshot_json, pinned, created_at'
const FULL_COLUMNS = `${SUMMARY_COLUMNS}, note_json`

/** On-disk note_json keys are snake_case, as section 4 of the plan fixes them. */
interface StoredNote {
  current_objective: string
  next_action: string
  content: string
}

function toStoredNote(note: SessionNote): StoredNote {
  return {
    current_objective: note.currentObjective,
    next_action: note.nextAction,
    content: note.content
  }
}

function fromStoredNote(value: unknown): SessionNote {
  const stored = (value ?? {}) as Partial<StoredNote>
  return {
    currentObjective: text(stored.current_objective),
    nextAction: text(stored.next_action),
    content: text(stored.content)
  }
}

function snapshotFromRow(row: Row): SessionSnapshot {
  const parsed = json<Partial<SessionSnapshot>>(row.snapshot_json, { v: 1, items: [] })
  const items = Array.isArray(parsed.items) ? parsed.items : []
  return { v: 1, items }
}

function toSummary(row: Row): SessionSummary {
  const snapshot = snapshotFromRow(row)
  return {
    id: text(row.id),
    workspaceId: text(row.workspace_id),
    name: text(row.name),
    description: text(row.description),
    pinned: flag(row.pinned),
    createdAt: text(row.created_at),
    itemCount: snapshot.items.length
  }
}

function toSession(row: Row): Session {
  return {
    id: text(row.id),
    workspaceId: text(row.workspace_id),
    name: text(row.name),
    description: text(row.description),
    note: fromStoredNote(json<Partial<StoredNote>>(row.note_json, {})),
    snapshot: snapshotFromRow(row),
    pinned: flag(row.pinned),
    createdAt: text(row.created_at)
  }
}

/** Freezes the Workspace's current items into the snapshot shape. */
export function buildSnapshot(db: DatabaseSync, workspaceId: string): SessionSnapshot {
  const items: SnapshotItem[] = listItemsByWorkspace(db, workspaceId).map((item) => ({
    itemId: item.id,
    itemType: item.itemType,
    name: item.name,
    sortOrder: item.sortOrder,
    enabled: item.enabled,
    configuration: item.configuration as ItemConfiguration
  }))
  return { v: 1, items }
}

/** Copies the Workspace's Note, or three empty strings when it has none. */
export function buildNoteCopy(db: DatabaseSync, workspaceId: string): SessionNote {
  const note = getNote(db, workspaceId)
  if (note === null) return { ...EMPTY_SESSION_NOTE }
  return {
    currentObjective: note.currentObjective,
    nextAction: note.nextAction,
    content: note.content
  }
}

export interface SessionListOptions {
  workspaceId?: string
  /** Matches name or description, case-insensitive. */
  query?: string
}

/** Pinned first, then newest first. */
export function listSessions(
  db: DatabaseSync,
  options: SessionListOptions = {}
): SessionSummary[] {
  const clauses: string[] = []
  const params: string[] = []

  if (options.workspaceId !== undefined) {
    clauses.push('workspace_id = ?')
    params.push(options.workspaceId)
  }
  const query = options.query?.trim() ?? ''
  if (query !== '') {
    const pattern = `%${escapeLike(query)}%`
    clauses.push(
      "(name LIKE ? ESCAPE '\\' COLLATE NOCASE OR description LIKE ? ESCAPE '\\' COLLATE NOCASE)"
    )
    params.push(pattern, pattern)
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM sessions ${where}
       ORDER BY pinned DESC, created_at DESC`
    )
    .all(...params)
  return rows.map((row) => toSummary(row))
}

export function getSession(db: DatabaseSync, id: string): Session | null {
  const row = db.prepare(`SELECT ${FULL_COLUMNS} FROM sessions WHERE id = ?`).get(id)
  return row === undefined ? null : toSession(row)
}

export interface CreateSessionInput {
  workspaceId: string
  name: string
  description?: string
  /** Defaults to a copy of the Workspace's current Note. */
  note?: SessionNote
  /** Defaults to a snapshot of the Workspace's current items. */
  snapshot?: SessionSnapshot
}

/**
 * Saves a Session as one row. snapshot_json and note_json are copies, so later
 * edits to the Workspace never change a saved Session.
 */
export function createSession(db: DatabaseSync, input: CreateSessionInput): Session {
  const id = randomUUID()
  const createdAt = nowIso()
  const note = input.note ?? buildNoteCopy(db, input.workspaceId)
  const snapshot = input.snapshot ?? buildSnapshot(db, input.workspaceId)

  db.prepare(
    `INSERT INTO sessions (${SUMMARY_COLUMNS}, note_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    input.workspaceId,
    input.name,
    input.description ?? '',
    JSON.stringify(snapshot),
    0,
    createdAt,
    JSON.stringify(toStoredNote(note))
  )

  const created = getSession(db, id)
  if (created === null) throw new Error('The Session was not saved.')
  return created
}

export function renameSession(db: DatabaseSync, id: string, name: string): Session | null {
  const result = db.prepare('UPDATE sessions SET name = ? WHERE id = ?').run(name, id)
  return Number(result.changes) > 0 ? getSession(db, id) : null
}

export function setSessionPinned(
  db: DatabaseSync,
  id: string,
  pinned: boolean
): Session | null {
  const result = db
    .prepare('UPDATE sessions SET pinned = ? WHERE id = ?')
    .run(pinned ? 1 : 0, id)
  return Number(result.changes) > 0 ? getSession(db, id) : null
}

export function removeSession(db: DatabaseSync, id: string): boolean {
  const result = db.prepare('DELETE FROM sessions WHERE id = ?').run(id)
  return Number(result.changes) > 0
}
