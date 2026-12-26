/** Row shapes the repositories return. Timestamps are ISO-8601 UTC strings. */

export type ItemType = 'application' | 'folder' | 'website' | 'command'

/** Per-type settings kept in workspace_items.configuration_json. */
export type ItemConfiguration = Record<string, unknown>

export interface Workspace {
  id: string
  name: string
  description: string
  /** A key such as "folder", never a path. */
  icon: string
  /** A key such as "slate", never a colour value. */
  accent: string
  favourite: boolean
  sortOrder: number
  /** null means active. */
  archivedAt: string | null
  lastOpenedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface WorkspaceItem {
  id: string
  workspaceId: string
  itemType: ItemType
  name: string
  configuration: ItemConfiguration
  sortOrder: number
  enabled: boolean
  createdAt: string
  updatedAt: string
}

export interface Note {
  workspaceId: string
  currentObjective: string
  nextAction: string
  content: string
  updatedAt: string
}

/** One item as it was frozen inside a Session. */
export interface SnapshotItem {
  itemId: string
  itemType: ItemType
  name: string
  sortOrder: number
  enabled: boolean
  configuration: ItemConfiguration
}

export interface SessionSnapshot {
  v: 1
  items: SnapshotItem[]
}

/** The copy of the Note a Session holds. */
export interface SessionNote {
  currentObjective: string
  nextAction: string
  content: string
}

export interface Session {
  id: string
  workspaceId: string
  name: string
  description: string
  note: SessionNote
  snapshot: SessionSnapshot
  pinned: boolean
  createdAt: string
}

export interface SessionSummary {
  id: string
  workspaceId: string
  name: string
  description: string
  pinned: boolean
  createdAt: string
  itemCount: number
}

export const EMPTY_SESSION_NOTE: SessionNote = {
  currentObjective: '',
  nextAction: '',
  content: ''
}
