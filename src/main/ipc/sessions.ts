import { IPC } from '@shared/ipc-contract'
import {
  sessionCreateSchema,
  sessionDeleteSchema,
  sessionGetSchema,
  sessionListSchema,
  sessionPinSchema,
  sessionRenameSchema,
  sessionRestorePreviewSchema
} from '@shared/schemas'
import type { SessionDetail } from '@shared/types'
import {
  createSession,
  getSession,
  listSessions,
  removeSession,
  renameSession,
  setSessionPinned
} from '../db/repositories/sessions'
import { getWorkspace } from '../db/repositories/workspaces'
import { buildRestorePreview } from '../engine/restore'
import type { IpcDeps } from './deps'
import { IpcFailure, type Handle } from './handle'

export function registerSessionHandlers(handle: Handle, deps: IpcDeps): void {
  handle(IPC.sessions.list, sessionListSchema, (input) =>
    listSessions(deps.db, { workspaceId: input.workspaceId, query: input.query })
  )

  handle(IPC.sessions.create, sessionCreateSchema, (input) => {
    if (getWorkspace(deps.db, input.workspaceId) === null) {
      throw new IpcFailure('NOT_FOUND', 'Workspace not found.')
    }
    return createSession(deps.db, {
      workspaceId: input.workspaceId,
      name: input.name,
      description: input.description
    })
  })

  handle(IPC.sessions.rename, sessionRenameSchema, (input) => {
    const session = renameSession(deps.db, input.id, input.name)
    if (session === null) throw new IpcFailure('NOT_FOUND', 'Session not found.')
    return session
  })

  handle(IPC.sessions.delete, sessionDeleteSchema, (input) => {
    if (!removeSession(deps.db, input.id)) {
      throw new IpcFailure('NOT_FOUND', 'Session not found.')
    }
    return null
  })

  handle(IPC.sessions.pin, sessionPinSchema, (input) => {
    const session = setSessionPinned(deps.db, input.id, input.pinned)
    if (session === null) throw new IpcFailure('NOT_FOUND', 'Session not found.')
    return session
  })

  handle(IPC.sessions.get, sessionGetSchema, (input): SessionDetail => {
    const session = getSession(deps.db, input.id)
    if (session === null) throw new IpcFailure('NOT_FOUND', 'Session not found.')
    return { ...session, items: session.snapshot.items }
  })

  handle(IPC.sessions.restorePreview, sessionRestorePreviewSchema, async (input) => {
    const session = getSession(deps.db, input.id)
    if (session === null) throw new IpcFailure('NOT_FOUND', 'Session not found.')
    return await buildRestorePreview(session, deps.itemPathDeps)
  })
}
