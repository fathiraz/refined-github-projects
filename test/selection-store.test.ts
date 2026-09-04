import { beforeEach, expect, test } from 'bun:test'
import { selection } from '@/lib/selection-store'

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
