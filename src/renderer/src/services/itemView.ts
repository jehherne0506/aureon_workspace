/**
 * How a Workspace item is shown: its kind label, its icon key, and a short
 * line that sums up its settings. Live item rows and frozen Session items
 * both use these, so the two screens always read the same way.
 */
import type { ItemConfiguration, ItemType } from '@shared/types'

export const ITEM_TYPE_LABEL: Record<ItemType, string> = {
  application: 'Application',
  folder: 'Folder',
  website: 'Website',
  command: 'Command'
}

/** Plural nouns for counts such as "2 folders". */
export const ITEM_TYPE_PLURAL: Record<ItemType, [singular: string, plural: string]> = {
  application: ['application', 'applications'],
  folder: ['folder', 'folders'],
  website: ['website', 'websites'],
  command: ['command', 'commands']
}

export const ITEM_TYPE_ICON: Record<ItemType, string> = {
  application: 'app-window',
  folder: 'folder',
  website: 'globe',
  command: 'terminal'
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** One short line that sums up an item's settings. */
export function formatItemConfigurationSummary(
  itemType: ItemType,
  configuration: ItemConfiguration
): string {
  switch (itemType) {
    case 'application': {
      const exePath = asText(configuration.exePath)
      const args = Array.isArray(configuration.args) ? configuration.args.map(String) : []
      const delay = typeof configuration.delayMs === 'number' ? configuration.delayMs : 0
      const line = [exePath, ...args].filter((part) => part !== '').join(' ')
      return delay > 0 ? `${line} · ${delay} ms delay` : line
    }
    case 'folder': {
      const path = asText(configuration.path)
      const description = asText(configuration.description)
      return description === '' ? path : `${path} — ${description}`
    }
    case 'website': {
      const url = asText(configuration.url)
      const browser = asText(configuration.browser)
      return browser === '' || browser === 'default' ? url : `${url} · ${browser}`
    }
    case 'command': {
      const shell = asText(configuration.shell)
      const script = asText(configuration.script)
      const approvalLabel = configuration.autoRun === true ? 'always allowed' : 'asks first'
      const lifeLabel = configuration.keepRunning === true ? 'keeps running' : 'ends with Aureon'
      const timeout =
        typeof configuration.timeoutMs === 'number' ? ` · ${configuration.timeoutMs} ms timeout` : ''
      return `${shell}: ${script} · ${approvalLabel} · ${lifeLabel}${timeout}`
    }
  }
}
