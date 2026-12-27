import { expect, test } from 'vitest'
import { scopeSummary } from '@/lib/selection-scope'

const groups = [
  { label: 'Sprint 40', ids: ['1', '2'] },
  { label: 'Sprint 41', ids: ['3'] },
]

test('names the single group a selection sits in', () => {
  const s = scopeSummary({
    selected: new Set(['1']),
    groups,
    loadedIds: ['1', '2', '3'],
    projectIds: ['1', '2', '3'],
  })
  expect(s.scope).toBe('in Sprint 40')
})

test('counts groups when a selection spans several', () => {
  const s = scopeSummary({
    selected: new Set(['1', '3']),
    groups,
    loadedIds: ['1', '2', '3'],
    projectIds: ['1', '2', '3'],
  })
  expect(s.scope).toBe('across 2 groups')
})

test('an ungrouped table gets no scope line rather than filler', () => {
  const s = scopeSummary({ selected: new Set(['1']), groups: [], loadedIds: ['1'], projectIds: ['1'] })
  expect(s.scope).toBeNull()
})

test('escalation appears only once every loaded row is selected and more exist', () => {
  const all = { selected: new Set(['1', '2', '3']), groups, loadedIds: ['1', '2', '3'] }
  expect(scopeSummary({ ...all, projectIds: ['1', '2', '3', '4', '5'] }).escalate).toEqual([
    '1',
    '2',
    '3',
    '4',
    '5',
  ])
  expect(scopeSummary({ ...all, projectIds: ['1', '2', '3'] }).escalate).toBeNull()
  expect(
    scopeSummary({ ...all, selected: new Set(['1']), projectIds: ['1', '2', '3', '4', '5'] }).escalate,
  ).toBeNull()
})
