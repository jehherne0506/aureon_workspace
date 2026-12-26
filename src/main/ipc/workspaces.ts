import { IPC } from '@shared/ipc-contract'
import {
  workspaceArchiveSchema,
  workspaceCreateSchema,
  workspaceDeleteSchema,
  workspaceDuplicateSchema,
  workspaceFavouriteSchema,
  workspaceGetSchema,
  workspaceListSchema,
  workspaceReorderSchema,
  workspaceUpdateSchema
} from '@shared/schemas'
import type { Workspace, WorkspaceDetail } from '@shared/types'
import { listItemsByWorkspace } from '../db/repositories/items'
import { getNote } from '../db/repositories/notes'
import {
  createWorkspace,
  duplicateWorkspace,
  getWorkspace,
  listWorkspaces,
  removeWorkspace,
  reorderWorkspaces,
  setArchived,
  setFavourite,
  updateWorkspace
} from '../db/repositories/workspaces'
import type { IpcDeps } from './deps'
import { IpcFailure, type Handle } from './handle'

function requireWorkspace(deps: IpcDeps, id: string): Workspace {
  const workspace = getWorkspace(deps.db, id)
  if (workspace === null) {
    throw new IpcFailure('NOT_FOUND', 'Workspace not found.')
  }
  return workspace
}

export function registerWorkspaceHandlers(handle: Handle, deps: IpcDeps): void {
  handle(IPC.workspaces.list, workspaceListSchema, (input) =>
    listWorkspaces(deps.db, { includeArchived: input.includeArchived })
  )

  handle(IPC.workspaces.get, workspaceGetSchema, (input): WorkspaceDetail => {
    const workspace = requireWorkspace(deps, input.id)
    return {
      ...workspace,
      items: listItemsByWorkspace(deps.db, input.id),
      note: getNote(deps.db, input.id)
    }
  })

  handle(IPC.workspaces.create, workspaceCreateSchema, (input) =>
    createWorkspace(deps.db, {
      name: input.name,
      description: input.description,
      icon: input.icon,
      accent: input.accent
    })
  )

  handle(IPC.workspaces.update, workspaceUpdateSchema, (input) => {
    const updated = updateWorkspace(deps.db, input.id, input.patch)
    if (updated === null) throw new IpcFailure('NOT_FOUND', 'Workspace not found.')
    return updated
  })

  handle(IPC.workspaces.delete, workspaceDeleteSchema, (input) => {
    if (!removeWorkspace(deps.db, input.id)) {
      throw new IpcFailure('NOT_FOUND', 'Workspace not found.')
    }
    return null
  })

  handle(IPC.workspaces.duplicate, workspaceDuplicateSchema, (input) => {
    const copy = duplicateWorkspace(deps.db, input.id)
    if (copy === null) throw new IpcFailure('NOT_FOUND', 'Workspace not found.')
    return copy
  })

  handle(IPC.workspaces.archive, workspaceArchiveSchema, (input) => {
    const workspace = setArchived(deps.db, input.id, input.archived)
    if (workspace === null) throw new IpcFailure('NOT_FOUND', 'Workspace not found.')
    return workspace
  })

  handle(IPC.workspaces.favourite, workspaceFavouriteSchema, (input) => {
    const workspace = setFavourite(deps.db, input.id, input.favourite)
    if (workspace === null) throw new IpcFailure('NOT_FOUND', 'Workspace not found.')
    return workspace
  })

  handle(IPC.workspaces.reorder, workspaceReorderSchema, (input) => {
    reorderWorkspaces(deps.db, input.ids)
    return null
  })
}
