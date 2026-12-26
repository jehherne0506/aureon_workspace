import { dialog } from 'electron'
import { IPC } from '@shared/ipc-contract'
import {
  ITEM_CONFIGURATION_SCHEMAS,
  commandConfigurationSchema,
  emptyInputSchema,
  itemCreateSchema,
  itemDeleteSchema,
  itemReorderSchema,
  itemTestLaunchSchema,
  itemUpdateSchema,
  itemValidateSchema,
  validateItemConfiguration
} from '@shared/schemas'
import type { InstalledApp, ItemConfiguration, SelectionResult } from '@shared/types'
import {
  createItem,
  getItem,
  removeItem,
  reorderItems,
  updateItem
} from '../db/repositories/items'
import { getWorkspace } from '../db/repositories/workspaces'
import { startCommand, type CommandRuntime } from '../engine/processes'
import { launchApplication, launchFolder, launchWebsite } from '../engine/steps'
import { checkItemPaths } from '../security/itemPaths'
import { listInstalledApps } from '../services/installedApps'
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
      if (current.itemType === 'command') {
        // ADR 0008: an edited script is a new command. It loses its approval
        // here, in the main process, whatever the editor form sent.
        const next = commandConfigurationSchema.safeParse(parsed.data)
        const previous = commandConfigurationSchema.safeParse(current.configuration)
        if (
          next.success &&
          (!previous.success || previous.data.script !== next.data.script)
        ) {
          configuration = { ...next.data, autoRun: false }
        }
      }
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
    // One step, stepIndex 0, through the same step the Launch engine uses.
    switch (item.itemType) {
      case 'application':
        return launchApplication(item, { deps: deps.stepDeps })
      case 'folder':
        return launchFolder(item, { deps: deps.stepDeps })
      case 'website':
        return launchWebsite(item, { deps: deps.stepDeps })
      case 'command': {
        const parsed = commandConfigurationSchema.safeParse(item.configuration)
        // An unapproved Command never starts on the strength of a click
        // alone: the renderer shows the first-run dialog first and answers
        // with "Run once" (approved: true). Without it this is the question,
        // not the run (ADR 0008).
        if (parsed.success && !parsed.data.autoRun && input.approved !== true) {
          return {
            stepIndex: 0,
            itemId: item.id,
            itemType: 'command' as const,
            name: item.name,
            state: 'awaiting' as const,
            message: 'This command has not been approved yet.'
          }
        }
        const runtime: Partial<CommandRuntime> = deps.commandRuntime ?? {}
        return startCommand(item, { runtime })
      }
    }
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

  // The Start Menu scan takes about a second, so it runs once per session
  // and the list is served from memory afterwards.
  let installedAppsCache: InstalledApp[] | null = null
  const scanInstalledApps = deps.installedApps ?? listInstalledApps
  handle(IPC.items.installedApps, emptyInputSchema, async () => {
    if (installedAppsCache === null) {
      installedAppsCache = await scanInstalledApps()
    }
    return installedAppsCache
  })

  handle(IPC.items.validate, itemValidateSchema, async (input) => {
    // The shape first (absolute paths, http/https URLs): a shape problem
    // rejects the configuration. Only a shape-valid one reaches the disk
    // check, whose missing paths are warnings the form may still save.
    const shape = validateItemConfiguration(input.itemType, input.configuration)
    if (!shape.valid) return shape
    const warnings = await checkItemPaths(
      input.itemType,
      input.configuration,
      deps.itemPathDeps
    )
    return { valid: true, problems: warnings }
  })
}
