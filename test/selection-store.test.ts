import { beforeEach, expect, test } from 'vitest'
import { selection, triState } from '@/lib/selection-store'

beforeEach(() => selection.clear())

test('toggle adds then removes', () => {
  selection.toggle('a')
  expect([...selection.snapshot()]).toEqual(['a'])
  selection.toggle('a')
  expect(selection.snapshot().size).toBe(0)
})

test('subscribers fire on change and stop after unsubscribe', () => {
  let calls = 0
  const off = selection.subscribe(() => {
    calls += 1
  })
  selection.toggle('a')
  expect(calls).toBe(1)
  off()
  selection.toggle('b')
  expect(calls).toBe(1)
})

test('snapshot is stable between changes so useSyncExternalStore does not loop', () => {
  selection.toggle('a')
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
