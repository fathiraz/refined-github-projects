import { beforeEach, expect, test } from 'vitest'
import { selection, triState } from '@/lib/selection-store'

beforeEach(() => {
  selection.scope(null)
  selection.clear()
})

test('subscribers fire on change and stop after unsubscribe', () => {
  let calls = 0
  const off = selection.subscribe(() => {
    calls += 1
  })
  selection.setMany(['a'], true)
  expect(calls).toBe(1)
  off()
  selection.setMany(['b'], true)
  expect(calls).toBe(1)
})

test('snapshot is stable between changes so useSyncExternalStore does not loop', () => {
  selection.setMany(['a'], true)
  expect(selection.snapshot()).toBe(selection.snapshot())
})

test('reports none, some and all', () => {
  const ids = ['1', '2', '3']
  expect(triState(ids, new Set())).toBe('none')
  expect(triState(ids, new Set(['2']))).toBe('some')
  expect(triState(ids, new Set(['1', '2', '3']))).toBe('all')
})

test('an empty group is never "all" — an empty tick is a lie', () => {
  expect(triState([], new Set(['1']))).toBe('none')
})

test('selections outside the group do not make it complete', () => {
  expect(triState(['1'], new Set(['1', '9']))).toBe('all')
  expect(triState(['1', '2'], new Set(['1', '9']))).toBe('some')
})

test('toggleMany decides the direction from the ids it is handed, when it is called', () => {
  selection.setMany(['a'], true)
  selection.toggleMany(['a', 'b']) // some selected: select the lot
  expect([...selection.snapshot()].sort()).toEqual(['a', 'b'])
  selection.toggleMany(['a', 'b']) // all selected: deselect them
  expect(selection.snapshot().size).toBe(0)
  selection.toggleMany([]) // nothing to toggle is not a selection
  expect(selection.snapshot().size).toBe(0)
})

test('toggleMany follows ids that grew after the box was drawn', () => {
  selection.setMany(['a', 'b'], true)
  // a third row loaded since the group checkbox last rendered "all"
  selection.toggleMany(['a', 'b', 'c'])
  expect([...selection.snapshot()].sort()).toEqual(['a', 'b', 'c'])
})

test('a selection belongs to one project: moving to another drops it', () => {
  selection.scope('users/example/1')
  selection.setMany(['example-org/repo-a#12'], true)
  selection.scope('users/example/1') // another view of the same project
  expect(selection.snapshot().size).toBe(1)
  selection.scope('users/example/2')
  expect(selection.snapshot().size).toBe(0)
})

test('leaving a project page drops the selection', () => {
  selection.scope('users/example/1')
  selection.setMany(['x'], true)
  selection.scope(null)
  expect(selection.snapshot().size).toBe(0)
})

test('setMany applies a batch and notifies once', () => {
  let calls = 0
  const stop = selection.subscribe(() => {
    calls++
  })
  selection.setMany(['1', '2', '3'], true)
  expect(selection.snapshot().size).toBe(3)
  expect(calls).toBe(1)
  selection.setMany(['1', '2'], false)
  expect([...selection.snapshot()]).toEqual(['3'])
  stop() // the file's existing beforeEach already clears between tests
})
