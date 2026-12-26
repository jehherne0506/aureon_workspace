import type { DatabaseSync } from 'node:sqlite'
import type { Note } from '../models'
import { nowIso, text, type Row } from '../rows'

function toNote(row: Row): Note {
  return {
    workspaceId: text(row.workspace_id),
    currentObjective: text(row.current_objective),
    nextAction: text(row.next_action),
    content: text(row.content),
    updatedAt: text(row.updated_at)
  }
}

/** The Workspace's Note, or null when it has never been saved. */
export function getNote(db: DatabaseSync, workspaceId: string): Note | null {
  const row = db
    .prepare(
      `SELECT workspace_id, current_objective, next_action, content, updated_at
       FROM workspace_notes WHERE workspace_id = ?`
    )
    .get(workspaceId)
  return row === undefined ? null : toNote(row)
}

export interface SaveNoteInput {
  currentObjective?: string
  nextAction?: string
  content?: string
}

/**
 * Writes the Note in one statement and creates its row on first save.
 * Fields missing from the input keep their stored value.
 */
export function upsertNote(db: DatabaseSync, workspaceId: string, input: SaveNoteInput): Note {
  const existing = getNote(db, workspaceId)
  const note: Note = {
    workspaceId,
    currentObjective: input.currentObjective ?? existing?.currentObjective ?? '',
    nextAction: input.nextAction ?? existing?.nextAction ?? '',
    content: input.content ?? existing?.content ?? '',
    updatedAt: nowIso()
  }
  db.prepare(
    `INSERT INTO workspace_notes (workspace_id, current_objective, next_action, content, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(workspace_id) DO UPDATE SET
       current_objective = excluded.current_objective,
       next_action = excluded.next_action,
       content = excluded.content,
       updated_at = excluded.updated_at`
  ).run(
    note.workspaceId,
    note.currentObjective,
    note.nextAction,
    note.content,
    note.updatedAt
  )
  return note
}
