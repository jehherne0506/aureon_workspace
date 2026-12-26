import { dialog } from 'electron'
import { IPC } from '@shared/ipc-contract'
import {
  ITEM_CONFIGURATION_SCHEMAS,
  emptyInputSchema,
  itemCreateSchema,
  itemDeleteSchema,
  itemReorderSchema,
  itemTestLaunchSchema,
  itemUpdateSchema,
  itemValidateSchema,
  validateItemConfiguration
} from '@shared/schemas'
import type { ItemConfiguration, SelectionResult } from '@shared/types'
import {
  createItem,
  getItem,
  removeItem,
  reorderItems,
  updateItem
} from '../db/repositories/items'
import { getWorkspace } from '../db/repositories/workspaces'
import { launchApplication } from '../engine/steps'
import type { IpcDeps } from './deps'
import { IpcFailure, type Handle } from './handle'

export function registerItemHandlers(handle: Handle, deps: IpcDeps): void {
  handle(IPC.items.create, itemCreateSchema, (input) => {
    if (getWorkspace(deps.db, input.workspaceId) === null) {
      throw new IpcFailure('NOT_FOUND', 'Workspace not found.')
    }
    const configuration: ItemConfiguration = input.configuration
    return createItem(deps.db, {
      workspaceId: input.workspaceId,
      itemType: input.itemType,
      name: input.name,
      configuration
    })
  })

  handle(IPC.items.update, itemUpdateSchema, (input) => {
    const current = getItem(deps.db, input.id)
    if (current === null) throw new IpcFailure('NOT_FOUND', 'Item not found.')

    let configuration: ItemConfiguration | undefined
    if (input.patch.configuration !== undefined) {
      // The stored item decides which configuration shape is valid.
      const schema = ITEM_CONFIGURATION_SCHEMAS[current.itemType]
      const parsed = schema.safeParse(input.patch.configuration)
      if (!parsed.success) {
        const problems = parsed.error.issues.map((issue) => ({
          path: issue.path.map(String).join('.'),
          message: issue.message
        }))
        throw new IpcFailure('VALIDATION_ERROR', 'Invalid item configuration.', problems)
      }
      configuration = parsed.data
    }

    const updated = updateItem(deps.db, input.id, {
      name: input.patch.name,
      configuration,
      enabled: input.patch.enabled
    })
    if (updated === null) throw new IpcFailure('NOT_FOUND', 'Item not found.')
    return updated
  })

  handle(IPC.items.delete, itemDeleteSchema, (input) => {
    if (!removeItem(deps.db, input.id)) {
      throw new IpcFailure('NOT_FOUND', 'Item not found.')
    }
    return null
  })

  handle(IPC.items.reorder, itemReorderSchema, (input) => {
    reorderItems(deps.db, input.workspaceId, input.ids)
    return null
  })

  handle(IPC.items.testLaunch, itemTestLaunchSchema, async (input) => {
    const item = getItem(deps.db, input.id)
    if (item === null) throw new IpcFailure('NOT_FOUND', 'Item not found.')
    if (item.itemType !== 'application') {
      throw new IpcFailure(
        'NOT_IMPLEMENTED',
        `Test launch for ${item.itemType} items arrives with its item editor.`
      )
    }
    // One step, stepIndex 0, through the same step the Launch engine uses.
    return launchApplication(item)
  })

  handle(IPC.items.pickExecutable, emptyInputSchema, async (): Promise<SelectionResult | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Choose an application',
      properties: ['openFile'],
      filters: [
        { name: 'Applications', extensions: ['exe', 'cmd', 'bat', 'com'] },
        { name: 'All files', extensions: ['*'] }
      ]
    })
    const chosen = result.filePaths[0]
    if (result.canceled || chosen === undefined) return null
    return { path: chosen }
  })

  handle(IPC.items.pickFolder, emptyInputSchema, async (): Promise<SelectionResult | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Choose a folder',
      properties: ['openDirectory']
    })
    const chosen = result.filePaths[0]
    if (result.canceled || chosen === undefined) return null
    return { path: chosen }
  })

  handle(IPC.items.validate, itemValidateSchema, (input) =>
    validateItemConfiguration(input.itemType, input.configuration)
  )
}
