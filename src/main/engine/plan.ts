/**
 * The plan of one Launch: which items run, and in what order (plan 4.4).
 *
 * Only enabled items are planned. Applications, folders and websites keep
 * their configured order (sort_order). Commands always come last, in the
 * order they were configured: a Command can be long-running and must not
 * hold up the windows and pages that open before it.
 *
 * The same plan feeds both Launch modes. Sequential runs it top to bottom;
 * parallel starts everything that is not a Command together and then runs
 * the Commands in order.
 */

import type { ItemType, LaunchMode, WorkspaceItem } from '@shared/types'

/** What the planner needs to know about an item to place it. */
export interface PlanItem {
  id: string
  itemType: ItemType
  enabled: boolean
  sortOrder: number
}

/** One step of a Launch: the item and where it sits in the plan. */
export interface PlanStep<T extends PlanItem = WorkspaceItem> {
  /** Position of the step in the plan; the stepIndex of its events and result. */
  index: number
  item: T
  kind: ItemType
}

/**
 * The Launch mode to use: the explicit choice when the renderer made one,
 * else the stored `defaultLaunchMode` preference, else sequential.
 */
export function resolveLaunchMode(
  requested: LaunchMode | null | undefined,
  preferred: unknown
): LaunchMode {
  if (requested === 'sequential' || requested === 'parallel') return requested
  if (preferred === 'parallel') return 'parallel'
  return 'sequential'
}

/**
 * Builds the steps of one Launch: enabled items only, sorted by sort_order
 * (ties keep the order the repository gave them), Commands last.
 */
export function buildPlan<T extends PlanItem>(items: T[]): PlanStep<T>[] {
  const ordered = items
    .map((item, position) => ({ item, position }))
    .filter(({ item }) => item.enabled)
    .sort((a, b) => {
      const commandsA = a.item.itemType === 'command' ? 1 : 0
      const commandsB = b.item.itemType === 'command' ? 1 : 0
      if (commandsA !== commandsB) return commandsA - commandsB
      if (a.item.sortOrder !== b.item.sortOrder) return a.item.sortOrder - b.item.sortOrder
      return a.position - b.position
    })

  return ordered.map(({ item }, index) => ({ index, item, kind: item.itemType }))
}
