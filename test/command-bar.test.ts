import { describe, expect, test } from 'vitest'
import {
  chipOfOption,
  chipOfValue,
  diffLine,
  filterFields,
  filterOptions,
  isTyped,
  parseValue,
} from '@/lib/command-bar'
import { chipValue } from '@/lib/field-kinds'
import type { ProjectField } from '@/lib/github'

const status: ProjectField = {
  id: 'F1',
  name: 'Status',
  dataType: 'SINGLE_SELECT',
  options: [
    { id: 'o1', name: 'Todo' },
    { id: 'o2', name: 'In progress' },
  ],
}
const notes: ProjectField = { id: 'F2', name: 'Notes', dataType: 'TEXT', options: [] }
const points: ProjectField = { id: 'F3', name: 'Points', dataType: 'NUMBER', options: [] }
const due: ProjectField = { id: 'F4', name: 'Due', dataType: 'DATE', options: [] }
const sprint: ProjectField = {
  id: 'F5',
  name: 'Sprint',
  dataType: 'ITERATION',
  options: [{ id: 'i1', name: 'Sprint 11' }],
}

describe('step one — fields', () => {
  test('matches on the field name only, never on an option name', () => {
    // "prog" used to find Status via "In progress"; step one lists fields.
    expect(filterFields([status, notes], 'prog', []).map((f) => f.id)).toEqual([])
    expect(filterFields([status, notes], 'stat', []).map((f) => f.id)).toEqual(['F1'])
  })

  test('every whitespace-separated term has to land', () => {
    expect(filterFields([status, notes], 'no tes', []).map((f) => f.id)).toEqual(['F2'])
  })

  test('a field that already has a chip drops out — one chip per field', () => {
    const chip = chipOfOption(status, status.options[0])
    expect(filterFields([status, notes], '', [chip]).map((f) => f.id)).toEqual(['F2'])
  })

  test('text, number and date fields are settable now, not read-only rows', () => {
    expect([notes, points, due].every(isTyped)).toBe(true)
    expect(isTyped(status)).toBe(false)
  })
})

describe('step two — values', () => {
  test('filters options within the chosen field', () => {
    expect(filterOptions(status.options, 'prog').map((o) => o.id)).toEqual(['o2'])
  })

  test('a select chip writes its option id', () => {
    expect(chipValue(chipOfOption(status, status.options[1]))).toEqual({
      singleSelectOptionId: 'o2',
    })
  })

  test('an iteration chip writes its iteration id', () => {
    expect(chipValue(chipOfOption(sprint, sprint.options[0]))).toEqual({ iterationId: 'i1' })
  })

  test('typed chips write their own value key', () => {
    expect(chipValue(chipOfValue(notes, 'ship it'))).toEqual({ text: 'ship it' })
    expect(chipValue(chipOfValue(points, '5'))).toEqual({ number: 5 })
    expect(chipValue(chipOfValue(due, '2026-09-06'))).toEqual({ date: '2026-09-06' })
  })

  test('a value that GitHub would reject never reaches the queue', () => {
    expect(parseValue(points, '5')).toBe(true)
    expect(parseValue(points, 'five')).toBe(false)
    expect(parseValue(due, '2026-09-06')).toBe(true)
    expect(parseValue(due, '06/09/2026')).toBe(false)
    expect(parseValue(notes, '')).toBe(false)
    expect(parseValue(notes, 'anything')).toBe(true)
  })
})

test('the diff line names each edit and counts the items', () => {
  const chips = [chipOfOption(status, status.options[0]), chipOfValue(points, '5')]
  expect(diffLine(chips, 3)).toBe('Status → Todo, Points → 5 on 3 items')
  expect(diffLine([], 3)).toBe('')
})
