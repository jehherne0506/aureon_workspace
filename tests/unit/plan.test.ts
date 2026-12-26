/**
 * P7 unit: the plan of a Launch.
 *
 * `buildPlan` decides what is stepped and in what order: enabled items only,
 * sorted by sort_order, Commands last. `resolveLaunchMode` decides the mode
 * from the explicit argument, the stored preference and the default.
 */
import { describe, expect, it } from 'vitest'
import type { ItemType } from '@shared/types'
import { buildPlan, resolveLaunchMode } from '../../src/main/engine/plan'

function item(
  itemType: ItemType,
  sortOrder: number,
  options: { enabled?: boolean; id?: string } = {}
): { id: string; itemType: ItemType; enabled: boolean; sortOrder: number } {
  return {
    id: options.id ?? `${itemType}-${sortOrder}`,
    itemType,
    enabled: options.enabled ?? true,
    sortOrder
  }
}

describe('buildPlan', () => {
  it('keeps the enabled items in sort_order and leaves disabled ones out', () => {
    const plan = buildPlan([
      item('website', 2),
      item('application', 0),
      item('folder', 1),
      item('application', 3, { enabled: false })
    ])

    expect(plan.map((step) => step.kind)).toEqual(['application', 'folder', 'website'])
    expect(plan.map((step) => step.item.sortOrder)).toEqual([0, 1, 2])
    expect(plan.map((step) => step.index)).toEqual([0, 1, 2])
  })

  it('puts Commands last, in their configured order, whatever their sort_order', () => {
    const plan = buildPlan([
      item('command', 0, { id: 'cmd-first' }),
      item('website', 1),
      item('command', 2, { id: 'cmd-second' }),
      item('application', 3)
    ])

    expect(plan.map((step) => step.item.id)).toEqual([
      'website-1',
      'application-3',
      'cmd-first',
      'cmd-second'
    ])
    expect(plan.map((step) => step.index)).toEqual([0, 1, 2, 3])
  })

  it('breaks a sort_order tie by the order the items were given in', () => {
    const plan = buildPlan([
      item('folder', 0, { id: 'second-in-window' }),
      item('application', 0, { id: 'first-in-window' })
    ])
    expect(plan.map((step) => step.item.id)).toEqual(['second-in-window', 'first-in-window'])
  })

  it('returns an empty plan when nothing is enabled', () => {
    expect(buildPlan([])).toEqual([])
    expect(buildPlan([item('application', 0, { enabled: false })])).toEqual([])
  })
})

describe('resolveLaunchMode', () => {
  it('uses the explicit choice over the stored preference', () => {
    expect(resolveLaunchMode('parallel', 'sequential')).toBe('parallel')
    expect(resolveLaunchMode('sequential', 'parallel')).toBe('sequential')
  })

  it('falls back to the stored preference when the renderer chose nothing', () => {
    expect(resolveLaunchMode(undefined, 'parallel')).toBe('parallel')
    expect(resolveLaunchMode(undefined, 'sequential')).toBe('sequential')
    expect(resolveLaunchMode(null, 'parallel')).toBe('parallel')
  })

  it('falls back to sequential for anything that is not a mode', () => {
    expect(resolveLaunchMode(undefined, undefined)).toBe('sequential')
    expect(resolveLaunchMode(undefined, 'sideways')).toBe('sequential')
    expect(resolveLaunchMode(undefined, 42)).toBe('sequential')
  })
})
