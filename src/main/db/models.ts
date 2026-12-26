/**
 * The repositories' row shapes now live in `@shared/types` so the IPC contract
 * and the renderer use the same types. This file re-exports them for the
 * main-process modules and tests that import `../models`.
 */

export {
  EMPTY_SESSION_NOTE,
  type ItemConfiguration,
  type ItemType,
  type Note,
  type Session,
  type SessionNote,
  type SessionSnapshot,
  type SessionSummary,
  type SnapshotItem,
  type Workspace,
  type WorkspaceItem
} from '@shared/types'
