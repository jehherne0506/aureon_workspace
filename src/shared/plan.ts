/**
 * The Launch order rule, shared by the main process (the engine's plan) and
 * the renderer (the Launch panel's list of steps, shown before a step starts).
 *
 * Only enabled items take part. Applications, folders and websites keep their
 * configured order (sort_order). Commands always come last, in the order they
 * were configured: a Command can be long-running and must not hold up the
 * windows and pages that open before it.
 */

import type { ItemType } from './types'

/** What the order rule needs to know about one item. */
export interface PlanCandidate {
  itemType: ItemType
  enabled: boolean
  sortOrder: number
}

/**
 * The items of one Launch in plan order: enabled only, sorted by sortOrder
 * (ties keep the order they came in), Commands last.
 */
export function orderPlan<T extends PlanCandidate>(items: readonly T[]): T[] {
  return items
    .map((item, position) => ({ item, position }))
    .filter(({ item }) => item.enabled)
    .sort((a, b) => {
      const commandsA = a.item.itemType === 'command' ? 1 : 0
      const commandsB = b.item.itemType === 'command' ? 1 : 0
      if (commandsA !== commandsB) return commandsA - commandsB
      if (a.item.sortOrder !== b.item.sortOrder) return a.item.sortOrder - b.item.sortOrder
      return a.position - b.position
    })
    .map(({ item }) => item)
}
