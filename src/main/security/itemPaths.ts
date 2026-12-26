/**
 * On-disk checks for a shape-valid item configuration.
 *
 * The zod schemas (shared/schemas.ts) decide whether a configuration is
 * well-formed: an absolute path, an http(s) URL. This module asks the disk
 * whether the paths it names exist right now. A missing path is a WARNING,
 * not an error: an item can be saved before its folder is created (or while
 * a drive is unplugged) and the list shows a badge with a "Fix path" action
 * until it is corrected (plan P5).
 */

import { stat } from 'node:fs/promises'
import {
  applicationConfigurationSchema,
  commandConfigurationSchema,
  folderConfigurationSchema,
  type ValidationProblem
} from '@shared/schemas'
import type { ItemType } from '@shared/types'
import { resolveExecutable, type ExecutableResolution } from './paths'

export type PathKind = 'file' | 'directory' | 'missing'

export type StatKind = (path: string) => Promise<PathKind>

export interface ItemPathDeps {
  statKind?: StatKind
  resolveExecutable?: (exePath: string) => Promise<ExecutableResolution>
}

/** Classifies a path without throwing: a missing path is just "missing". */
export async function statPathKind(path: string): Promise<PathKind> {
  try {
    const info = await stat(path)
    if (info.isDirectory()) return 'directory'
    if (info.isFile()) return 'file'
    return 'missing'
  } catch {
    return 'missing'
  }
}

function warning(path: string, message: string): ValidationProblem {
  return { path, message, severity: 'warning' }
}

/**
 * Reports the paths of a shape-valid configuration that are not on disk.
 * Never throws; an invalid shape returns no warnings (the schema reports the
 * shape problems instead).
 */
export async function checkItemPaths(
  itemType: ItemType,
  configuration: unknown,
  deps: ItemPathDeps = {}
): Promise<ValidationProblem[]> {
  const statKind = deps.statKind ?? statPathKind
  const checkExecutable =
    deps.resolveExecutable ?? ((exePath: string) => resolveExecutable(exePath))
  const problems: ValidationProblem[] = []

  if (itemType === 'application') {
    const parsed = applicationConfigurationSchema.safeParse(configuration)
    if (!parsed.success) return problems

    const resolution = await checkExecutable(parsed.data.exePath)
    if (!resolution.ok) {
      problems.push(warning('configuration.exePath', resolution.message))
    }

    if (parsed.data.workingDir !== '') {
      const kind = await statKind(parsed.data.workingDir)
      if (kind === 'missing') {
        problems.push(
          warning('configuration.workingDir', `Working folder not found: ${parsed.data.workingDir}`)
        )
      } else if (kind === 'file') {
        problems.push(
          warning(
            'configuration.workingDir',
            `Working directory is not a folder: ${parsed.data.workingDir}`
          )
        )
      }
    }
  } else if (itemType === 'folder') {
    const parsed = folderConfigurationSchema.safeParse(configuration)
    if (!parsed.success) return problems

    const kind = await statKind(parsed.data.path)
    if (kind === 'missing') {
      problems.push(warning('configuration.path', `Folder not found: ${parsed.data.path}`))
    } else if (kind === 'file') {
      problems.push(warning('configuration.path', `Path is not a folder: ${parsed.data.path}`))
    }
  } else if (itemType === 'command') {
    const parsed = commandConfigurationSchema.safeParse(configuration)
    if (!parsed.success) return problems

    if (parsed.data.workingDirectory !== '') {
      const kind = await statKind(parsed.data.workingDirectory)
      if (kind === 'missing') {
        problems.push(
          warning(
            'configuration.workingDirectory',
            `Working folder not found: ${parsed.data.workingDirectory}`
          )
        )
      } else if (kind === 'file') {
        problems.push(
          warning(
            'configuration.workingDirectory',
            `Working directory is not a folder: ${parsed.data.workingDirectory}`
          )
        )
      }
    }
  }

  return problems
}
