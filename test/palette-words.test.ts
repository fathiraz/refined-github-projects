import { describe, expect, it } from 'vitest'
import { ACTIONS, paletteRows } from '@/ui/palette'

// Every old name stays a search alias (owner decision 3), so a user who knew the old words still
// finds the action; the visible label is the new plain one.
const OLD_NAMES: [string, string][] = [
  ['Deep duplicate', 'duplicate'],
  ['Random assign', 'assign'],
  ['Custom position', 'reorder'],
  ['Top of board', 'reorder'],
  ['Bottom of board', 'reorder'],
  ['Delete', 'delete'],
  ['Reorder items', 'reorder'],
  ['Reorder', 'reorder'],
]

// The new visible names of the Move step's options are searchable too.
const NEW_NAMES: [string, string][] = [
  ['Move to top', 'reorder'],
  ['Move to bottom', 'reorder'],
  ['Next to an item', 'reorder'],
]

const kindsFor = (query: string, count = 1) =>
  paletteRows([], query, [], count).flatMap((r) => (r.kind === 'action' ? [r.action.kind] : []))

describe('plain action names and their old names as search aliases', () => {
  it('shows the plain labels', () => {
    expect(ACTIONS.map((a) => a.label)).toEqual([
      'New issue',
      'Sprint',
      'Duplicate with links',
      'Rename titles',
      'Move items',
      'Share out between people',
      'Transfer issues',
      'Export CSV',
      'Remove from project',
    ])
  })

  it.each(OLD_NAMES)('finds the action for the old name %s', (name, kind) => {
    expect(kindsFor(name)).toContain(kind)
    expect(kindsFor(name.toUpperCase())).toContain(kind)
  })

  it.each(NEW_NAMES)('finds the action for the new name %s', (name, kind) => {
    expect(kindsFor(name)).toContain(kind)
    expect(kindsFor(name.toUpperCase())).toContain(kind)
  })

  it('keeps every ACTIONS kind reachable from the search box by label and from More', () => {
    for (const a of ACTIONS) {
      const count = Math.max(a.min ?? 1, 1)
      expect(kindsFor(a.label, count)).toContain(a.kind)
      const more = paletteRows([], '', [], count, [], 'actions')
      expect(more.flatMap((r) => (r.kind === 'action' ? [r.action.kind] : []))).toContain(a.kind)
    }
  })

  it('gives every action an aliases list of strings', () => {
    for (const a of ACTIONS) expect(a.aliases.every((s) => typeof s === 'string')).toBe(true)
  })
})
