import { expect, test } from 'vitest'
import { relativeTime } from '@/lib/relative-time'

const NOW = 1_700_000_000_000

test('collapses the last minute to "just now"', () => {
  expect(relativeTime(NOW - 5_000, NOW)).toBe('just now')
})

test('steps up through minutes, hours and days', () => {
  expect(relativeTime(NOW - 120_000, NOW)).toBe('2m ago')
  expect(relativeTime(NOW - 7_200_000, NOW)).toBe('2h ago')
  expect(relativeTime(NOW - 172_800_000, NOW)).toBe('2d ago')
})

test('survives a legacy stored record that has no checkedAt', () => {
  expect(relativeTime(undefined as unknown as number, NOW)).toBe('just now')
})
