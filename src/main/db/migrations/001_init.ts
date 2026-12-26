import type { DatabaseSync } from 'node:sqlite'

/**
 * Migration 1 — the six tables of v0.1 (plan section 4).
 * `schema_migrations` is created by migrations.ts, not here.
 */
export function up(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT 'folder',
      accent TEXT NOT NULL DEFAULT 'slate',
      favourite INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      archived_at TEXT,
      last_opened_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE workspace_items (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL CHECK (item_type IN ('application','folder','website','command')),
      name TEXT NOT NULL,
      configuration_json TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX idx_workspace_items_workspace
      ON workspace_items (workspace_id, sort_order);

    CREATE TABLE workspace_notes (
      workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
      current_objective TEXT NOT NULL DEFAULT '',
      next_action TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE sessions (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      note_json TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX idx_sessions_workspace
      ON sessions (workspace_id, created_at DESC);

    CREATE TABLE preferences (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)
}
