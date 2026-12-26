import { IPC } from '@shared/ipc-contract'
import { noteGetSchema, noteSaveSchema } from '@shared/schemas'
import { getNote, upsertNote } from '../db/repositories/notes'
import { getWorkspace } from '../db/repositories/workspaces'
import type { IpcDeps } from './deps'
import { IpcFailure, type Handle } from './handle'

export function registerNoteHandlers(handle: Handle, deps: IpcDeps): void {
  handle(IPC.notes.get, noteGetSchema, (input) => getNote(deps.db, input.workspaceId))

  handle(IPC.notes.save, noteSaveSchema, (input) => {
    if (getWorkspace(deps.db, input.workspaceId) === null) {
      throw new IpcFailure('NOT_FOUND', 'Workspace not found.')
    }
    return upsertNote(deps.db, input.workspaceId, {
      currentObjective: input.current_objective,
      nextAction: input.next_action,
      content: input.content
    })
  })
}
