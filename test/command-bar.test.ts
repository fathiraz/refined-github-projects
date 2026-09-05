import { describe, expect, it } from 'vitest'
import { chipValue, diffLine, filterSuggestions, isSettable, suggestionsOf } from '@/lib/command-bar'
import type { ProjectField } from '@/lib/github'

const fields: ProjectField[] = [
  {
    id: 'F1',
    name: 'Status',
    dataType: 'SINGLE_SELECT',
    options: [
      { id: 'o1', name: 'In progress' },
      { id: 'o2', name: 'Done' },
    ],
  },
  { id: 'F2', name: 'Sprint', dataType: 'ITERATION', options: [{ id: 'i1', name: 'Sprint 11' }] },
  { id: 'F3', name: 'Estimate', dataType: 'NUMBER', options: [] },
]

describe('suggestionsOf', () => {
  it('emits one row per option', () => {
    const all = suggestionsOf(fields)
    expect(all.filter((s) => s.fieldId === 'F1')).toHaveLength(2)
  })

  it('still lists a field that has nothing selectable', () => {
    const estimate = suggestionsOf(fields).find((s) => s.fieldId === 'F3')
    expect(estimate).toMatchObject({ fieldName: 'Estimate', optionId: null, optionName: null })
  })
})

describe('filterSuggestions', () => {
  const all = suggestionsOf(fields)

  it('matches on the option name', () => {
    expect(filterSuggestions(all, 'prog', [])).toEqual([
      expect.objectContaining({ optionName: 'In progress' }),
    ])
  })

  it('requires every term, across field and option', () => {
    expect(filterSuggestions(all, 'st prog', [])).toHaveLength(1)
    expect(filterSuggestions(all, 'st nope', [])).toHaveLength(0)
  })

  it('drops a field that already has a chip', () => {
    const chip = all.filter(isSettable)[0]
    expect(filterSuggestions(all, '', [chip]).some((s) => s.fieldId === 'F1')).toBe(false)
  })

  it('sinks read-only fields below settable ones', () => {
    const names = filterSuggestions(all, '', []).map((s) => s.fieldName)
    expect(names[names.length - 1]).toBe('Estimate')
  })
})

describe('isSettable', () => {
  it('rejects a suggestion with no option', () => {
    const estimate = suggestionsOf(fields).find((s) => s.fieldId === 'F3')!
    expect(isSettable(estimate)).toBe(false)
  })
})

describe('chipValue', () => {
  const chips = suggestionsOf(fields).filter(isSettable)

  it('uses iterationId for iteration fields', () => {
    expect(chipValue(chips.find((c) => c.fieldId === 'F2')!)).toEqual({ iterationId: 'i1' })
  })

  it('uses singleSelectOptionId for everything else', () => {
    expect(chipValue(chips[0])).toEqual({ singleSelectOptionId: 'o1' })
  })
})

describe('diffLine', () => {
  const chips = suggestionsOf(fields).filter(isSettable)

  it('is empty with no chips', () => {
    expect(diffLine([], 12)).toBe('')
  })

  it('names every edit, the row count, and the write count', () => {
    expect(diffLine([chips[0], chips.find((c) => c.fieldId === 'F2')!], 12)).toBe(
      'Status → In progress, Sprint → Sprint 11 on 12 items · 24 writes',
    )
  })

  it('speaks singular for one row', () => {
    expect(diffLine([chips[0]], 1)).toBe('Status → In progress on 1 item · 1 write')
  })
})
