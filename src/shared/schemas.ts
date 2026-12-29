/**
 * Zod schemas for everything that crosses the IPC bridge or lands in the
 * database. The renderer is untrusted input, so every channel re-validates
 * its input here (plan sections 3 and 5).
 *
 * The module is dependency-free apart from zod so the renderer can import it
 * for form validation too.
 */

import { z } from 'zod'
import { PREFERENCE_KEYS, type PreferenceKey } from './constants'
import type { ItemType } from './types'

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** Ids are UUIDs in production; tests and fixtures may use short strings. */
export const idSchema = z.string().min(1, 'Id is required').max(200)

export const nameSchema = z.string().trim().min(1, 'Name is required').max(120)

export const descriptionSchema = z.string().max(2000)

/** An icon or accent is a key such as "folder" or "slate", never a path. */
export const iconKeySchema = z.string().trim().min(1).max(40)
export const accentKeySchema = z.string().trim().min(1).max(40)

// ---------------------------------------------------------------------------
// Windows path rule: absolute (drive letter or UNC), no ".." escape past root
// ---------------------------------------------------------------------------

const DRIVE_PATH = /^[A-Za-z]:[\\/]/
const UNC_PATH = /^\\\\[^\\/\s]+[\\/][^\\/\s]+/

/** True when the text is an absolute Windows path (drive letter or UNC share). */
export function isAbsoluteWindowsPath(value: string): boolean {
  if (value.length === 0 || value.length > 4096) return false
  if (value.includes('\0')) return false
  return DRIVE_PATH.test(value) || UNC_PATH.test(value)
}

/**
 * True when ".." segments would climb above the drive or share root, as
 * `path.resolve` would understand it. A path like "C:/a/../b" stays inside
 * its root and is allowed; "C:/../b" is rejected. Works the same in Node and
 * in the sandboxed renderer, so the rule lives here in one place.
 */
export function escapesWindowsRoot(value: string): boolean {
  let rest: string[]
  if (DRIVE_PATH.test(value)) {
    rest = value.slice(3).split(/[\\/]+/)
  } else if (UNC_PATH.test(value)) {
    const parts = value.replace(/^[\\/]+/, '').split(/[\\/]+/)
    rest = parts.slice(2)
  } else {
    return false
  }

  let depth = 0
  for (const segment of rest) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      if (depth === 0) return true
      depth -= 1
    } else {
      depth += 1
    }
  }
  return false
}

/** An absolute Windows path that stays inside its drive or share. */
export const absoluteWindowsPathSchema = z
  .string()
  .min(1, 'Path is required')
  .max(4096)
  .refine(isAbsoluteWindowsPath, {
    message: 'Path must be absolute (a drive letter like C:/... or a UNC path)'
  })
  .refine((value) => !escapesWindowsRoot(value), {
    message: 'Path must not climb above its drive or share with ..'
  })

/** For fields where an empty string means "use the default folder". */
export const optionalWindowsPathSchema = z
  .string()
  .max(4096)
  .refine((value) => value === '' || isAbsoluteWindowsPath(value), {
    message: 'Path must be empty or an absolute Windows path'
  })
  .refine((value) => value === '' || !escapesWindowsRoot(value), {
    message: 'Path must not climb above its drive or share with ..'
  })

// ---------------------------------------------------------------------------
// URL rule: a URL, and only http: or https:
// ---------------------------------------------------------------------------

/** True when the text is an http or https URL (never javascript:, file:, data:). */
export function isHttpUrl(value: string): boolean {
  if (!z.string().url().safeParse(value).success) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export const httpUrlSchema = z
  .string()
  .url('URL is not valid')
  .refine(isHttpUrl, { message: 'URL must use http:// or https://' })

// ---------------------------------------------------------------------------
// Item configuration, discriminated on itemType
// ---------------------------------------------------------------------------

export const ITEM_TYPES = ['application', 'folder', 'website', 'command'] as const
export const itemTypeSchema = z.enum(ITEM_TYPES)

export const browserSchema = z.enum(['default', 'chrome', 'edge'])
export const commandShellSchema = z.enum(['cmd', 'powershell'])

export const applicationConfigurationSchema = z.object({
  exePath: absoluteWindowsPathSchema,
  args: z.array(z.string().max(2000)).max(200).default([]),
  workingDir: optionalWindowsPathSchema.default(''),
  delayMs: z.number().int().min(0).max(10000).default(0)
})

export const folderConfigurationSchema = z.object({
  path: absoluteWindowsPathSchema,
  description: z.string().max(2000).default('')
})

export const websiteConfigurationSchema = z.object({
  url: httpUrlSchema,
  browser: browserSchema.default('default')
})

export const commandConfigurationSchema = z.object({
  shell: commandShellSchema,
  script: z.string().trim().min(1, 'A command needs a script').max(20000),
  workingDirectory: optionalWindowsPathSchema.default(''),
  autoRun: z.boolean().default(false),
  keepRunning: z.boolean().default(true),
  /** null means the command has no timeout. */
  timeoutMs: z.number().int().min(1).max(24 * 60 * 60 * 1000).nullable().default(null)
})

/** The configuration schema for one item type. */
export const ITEM_CONFIGURATION_SCHEMAS = {
  application: applicationConfigurationSchema,
  folder: folderConfigurationSchema,
  website: websiteConfigurationSchema,
  command: commandConfigurationSchema
} as const satisfies Record<ItemType, z.ZodType>

/** Validates `{ itemType, configuration }` against that type's schema. */
export const itemConfigurationSchema = z.discriminatedUnion('itemType', [
  z.object({ itemType: z.literal('application'), configuration: applicationConfigurationSchema }),
  z.object({ itemType: z.literal('folder'), configuration: folderConfigurationSchema }),
  z.object({ itemType: z.literal('website'), configuration: websiteConfigurationSchema }),
  z.object({ itemType: z.literal('command'), configuration: commandConfigurationSchema })
])

export interface ValidationProblem {
  /** Dotted path of the field, e.g. "configuration.exePath". */
  path: string
  message: string
  /**
   * "error" (the default) rejects the configuration. "warning" is a
   * shape-valid setting that points at a path not on disk right now: the
   * item may still be saved and the list marks it until the path is fixed.
   */
  severity?: 'error' | 'warning'
}

/** Checks one configuration and reports every problem; never throws. */
export function validateItemConfiguration(
  itemType: ItemType,
  configuration: unknown
): { valid: boolean; problems: ValidationProblem[] } {
  const result = itemConfigurationSchema.safeParse({ itemType, configuration })
  if (result.success) return { valid: true, problems: [] }
  return {
    valid: false,
    problems: result.error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message
    }))
  }
}

// ---------------------------------------------------------------------------
// Workspace
// ---------------------------------------------------------------------------

export const workspaceSchema = z.object({
  id: idSchema,
  name: z.string(),
  description: z.string(),
  icon: z.string(),
  accent: z.string(),
  favourite: z.boolean(),
  sortOrder: z.number().int(),
  archivedAt: z.string().nullable(),
  lastOpenedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string()
})

export const workspaceListSchema = z.object({
  includeArchived: z.boolean().optional()
})

export const workspaceGetSchema = z.object({ id: idSchema })

export const workspaceCreateSchema = z.object({
  name: nameSchema,
  description: descriptionSchema.optional(),
  icon: iconKeySchema.optional(),
  accent: accentKeySchema.optional()
})

export const workspaceUpdatePatchSchema = z.object({
  name: nameSchema.optional(),
  description: descriptionSchema.optional(),
  icon: iconKeySchema.optional(),
  accent: accentKeySchema.optional()
})

export const workspaceUpdateSchema = z.object({
  id: idSchema,
  patch: workspaceUpdatePatchSchema
})

export const workspaceDeleteSchema = z.object({ id: idSchema })
export const workspaceDuplicateSchema = z.object({ id: idSchema })
export const workspaceArchiveSchema = z.object({ id: idSchema, archived: z.boolean() })
export const workspaceFavouriteSchema = z.object({ id: idSchema, favourite: z.boolean() })
export const workspaceReorderSchema = z.object({ ids: z.array(idSchema).max(1000) })

// ---------------------------------------------------------------------------
// Item IPC inputs
// ---------------------------------------------------------------------------

/** One branch per item type: workspaceId, name and the configuration shape. */
export const itemCreateSchema = z.discriminatedUnion('itemType', [
  z.object({
    workspaceId: idSchema,
    itemType: z.literal('application'),
    name: nameSchema,
    configuration: applicationConfigurationSchema
  }),
  z.object({
    workspaceId: idSchema,
    itemType: z.literal('folder'),
    name: nameSchema,
    configuration: folderConfigurationSchema
  }),
  z.object({
    workspaceId: idSchema,
    itemType: z.literal('website'),
    name: nameSchema,
    configuration: websiteConfigurationSchema
  }),
  z.object({
    workspaceId: idSchema,
    itemType: z.literal('command'),
    name: nameSchema,
    configuration: commandConfigurationSchema
  })
])

export const itemUpdatePatchSchema = z.object({
  name: nameSchema.optional(),
  /** Checked against the stored item's itemType in the handler. */
  configuration: z.unknown().optional(),
  enabled: z.boolean().optional()
})

export const itemUpdateSchema = z.object({
  id: idSchema,
  patch: itemUpdatePatchSchema
})

export const itemDeleteSchema = z.object({ id: idSchema })
export const itemReorderSchema = z.object({ workspaceId: idSchema, ids: z.array(idSchema).max(1000) })
export const itemTestLaunchSchema = z.object({
  id: idSchema,
  /**
   * For a Command only: the user answered the first-run dialog with
   * "Run once". The approval is for this run and is not stored; an
   * unapproved command without this flag answers state 'awaiting' and
   * never starts a shell.
   */
  approved: z.boolean().optional()
})

export const itemValidateSchema = z.object({
  itemType: itemTypeSchema,
  configuration: z.unknown()
})

// ---------------------------------------------------------------------------
// Note
// ---------------------------------------------------------------------------

export const noteSchema = z.object({
  workspaceId: idSchema,
  currentObjective: z.string(),
  nextAction: z.string(),
  content: z.string(),
  updatedAt: z.string()
})

export const noteGetSchema = z.object({ workspaceId: idSchema })

/** notes:save uses the snake_case field names the contract fixes. */
export const noteSaveSchema = z.object({
  workspaceId: idSchema,
  current_objective: z.string().max(1000),
  next_action: z.string().max(1000),
  content: z.string().max(200000)
})

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export const sessionListSchema = z.object({
  workspaceId: idSchema.optional(),
  query: z.string().max(200).optional()
})

export const sessionCreateSchema = z.object({
  workspaceId: idSchema,
  name: nameSchema,
  description: descriptionSchema.optional()
})

export const sessionRenameSchema = z.object({ id: idSchema, name: nameSchema })
export const sessionDeleteSchema = z.object({ id: idSchema })
export const sessionPinSchema = z.object({ id: idSchema, pinned: z.boolean() })
export const sessionGetSchema = z.object({ id: idSchema })
export const sessionRestorePreviewSchema = z.object({ id: idSchema })

// ---------------------------------------------------------------------------
// Launch and commands
// ---------------------------------------------------------------------------

export const launchModeSchema = z.enum(['sequential', 'parallel'])

export const launchStartSchema = z.object({
  workspaceId: idSchema,
  mode: launchModeSchema.optional()
})

export const launchRestoreSchema = z.object({ sessionId: idSchema })
export const launchCancelSchema = z.object({ launchId: idSchema })

export const launchStepSchema = z.object({
  launchId: idSchema,
  stepIndex: z.number().int().min(0)
})

export const launchRetrySchema = launchStepSchema
export const launchSkipSchema = launchStepSchema

export const launchRespondSchema = z.object({
  launchId: idSchema,
  stepIndex: z.number().int().min(0),
  allow: z.boolean(),
  always: z.boolean().optional()
})

export const commandsStopSchema = z.object({ pid: z.number().int().positive() })

// ---------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------

export const preferenceKeySchema = z.enum(PREFERENCE_KEYS as [PreferenceKey, ...PreferenceKey[]])

export const PREFERENCE_SCHEMAS = {
  theme: z.enum(['system', 'dark', 'light']),
  accent: accentKeySchema,
  density: z.enum(['comfortable', 'compact']),
  sidebarCollapsed: z.boolean(),
  landingScreen: z.enum(['home', 'workspaces']),
  closeToTray: z.boolean(),
  confirmOnExit: z.boolean(),
  defaultLaunchMode: launchModeSchema,
  globalShortcut: z.string().trim().min(1).max(100),
  startWithWindows: z.boolean()
} as const satisfies Record<PreferenceKey, z.ZodType>

/** Validates one preference value against the schema of its key. */
export function validatePreferenceValue(key: PreferenceKey, value: unknown): boolean {
  return PREFERENCE_SCHEMAS[key].safeParse(value).success
}

export const preferenceSetSchema = z
  .object({
    key: preferenceKeySchema,
    value: z.unknown()
  })
  .superRefine((input, context) => {
    const result = PREFERENCE_SCHEMAS[input.key].safeParse(input.value)
    if (!result.success) {
      context.addIssue({
        code: 'custom',
        path: ['value'],
        message: `Invalid value for preference "${input.key}"`
      })
    }
  })

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

export const appSetShortcutSchema = z.object({
  accelerator: z.string().trim().min(1).max(100)
})

export const appOpenMainSchema = z.object({
  route: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((value) => value.startsWith('/'), { message: 'Route must start with /' })
    .optional()
})

// ---------------------------------------------------------------------------
// Inputs that take no parameters
// ---------------------------------------------------------------------------

export const emptyInputSchema = z.object({})
