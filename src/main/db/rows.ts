/** Reading rows returned by node:sqlite without trusting their types. */

export type Row = Record<string, unknown>

export function nowIso(): string {
  return new Date().toISOString()
}

export function text(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  return String(value)
}

export function nullableText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return String(value)
}

export function integer(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

export function flag(value: unknown): boolean {
  return integer(value) === 1
}

/** Parses a JSON text column. Returns `fallback` when the text is empty. */
export function json<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string' || value.trim() === '') return fallback
  return JSON.parse(value) as T
}

/** Escapes `%`, `_` and `\` so user text in a LIKE pattern is literal. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`)
}
