import { expect, test } from 'vitest'
import { reorderOps } from '@/lib/reorder'
import type { ProjectItem } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'

const it = (n: number): ProjectItem => ({
  itemId: `I${n}`, number: n, contentId: `G${n}`, title: `t${n}`, typename: 'Issue',
  repo: 'fathiraz/nistip', repoId: 'R_1',
})
const all = [it(1), it(2), it(3), it(4)]
const sel = (...ns: number[]) => new Set(ns.map((n) => itemKey(it(n))))

test('top chains the selection from the head of the list', () => {
  // afterId null == first. 2 then lands after 3, keeping the picked order.
  expect(reorderOps(all, sel(2, 3), 'top')).toEqual([
    { itemId: 'I2', afterId: null },
    { itemId: 'I3', afterId: 'I2' },
  ])
})

test('bottom chains the selection onto the last unselected item', () => {
  expect(reorderOps(all, sel(1, 2), 'bottom')).toEqual([
    { itemId: 'I1', afterId: 'I4' },
    { itemId: 'I2', afterId: 'I1' },
  ])
})

test('before puts the selection immediately ahead of the target', () => {
  expect(reorderOps(all, sel(4), 'before', 'I2')).toEqual([{ itemId: 'I4', afterId: 'I1' }])
})

test('after puts the selection immediately behind the target', () => {
  expect(reorderOps(all, sel(1), 'after', 'I3')).toEqual([{ itemId: 'I1', afterId: 'I3' }])
})

test('only selected items move — one mutation per moved item, never per row', () => {
  expect(reorderOps(all, sel(2), 'top')).toHaveLength(1)
})

// Two repositories share #12. Ticking one must never move, or later delete, the other.
test('only the ticked repository moves when two repositories share a number', () => {
  const inRepo = (repo: string, n: number, id: string): ProjectItem => ({
    ...it(n),
    itemId: id,
    repo,
  })
  const items = [
    inRepo('example-org/repo-a', 12, 'A12'),
    inRepo('example-org/repo-b', 12, 'B12'),
    inRepo('example-org/repo-a', 13, 'A13'),
  ]
  const ticked = new Set([itemKey({ repo: 'example-org/repo-b', number: 12 })])
  expect(reorderOps(items, ticked, 'top')).toEqual([{ itemId: 'B12', afterId: null }])
})

test('an unknown or unselected-set target is a no-op rather than a scramble', () => {
  expect(reorderOps(all, sel(1), 'before', 'nope')).toEqual([])
  expect(reorderOps(all, new Set(), 'top')).toEqual([])
})
