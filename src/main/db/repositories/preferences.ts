import type { DatabaseSync } from 'node:sqlite'
import { json, nowIso, text, type Row } from '../rows'

/** Every preference as one object; values are parsed from value_json. */
export function getAllPreferences(db: DatabaseSync): Record<string, unknown> {
  const rows = db.prepare('SELECT key, value_json FROM preferences').all()
  const result: Record<string, unknown> = {}
  for (const row of rows) {
    const key = text(row.key)
    try {
      result[key] = parseValue(row)
    } catch {
      // A corrupt row must not hide the other preferences.
    }
  }
  return result
}

function parseValue(row: Row): unknown {
  return JSON.parse(text(row.value_json)) as unknown
}

/** One preference, or `fallback` when the key has never been set. */
export function getPreference<T>(db: DatabaseSync, key: string, fallback: T): T {
  const row = db.prepare('SELECT value_json FROM preferences WHERE key = ?').get(key)
  if (row === undefined) return fallback
  try {
    return json<T>(row.value_json, fallback)
  } catch {
    return fallback
  }
}

/** Stores one preference as JSON; the caller validates the value. */
export function setPreference(db: DatabaseSync, key: string, value: unknown): void {
  const stamp = nowIso()
  db.prepare(
    `INSERT INTO preferences (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value_json = excluded.value_json,
       updated_at = excluded.updated_at`
  ).run(key, JSON.stringify(value), stamp)
}
