import { expect, test } from 'vitest'
import { relativeTime } from '@/lib/relative-time'

const NOW = 1_700_000_000_000

test('collapses the last minute to "just now"', () => {
  expect(relativeTime(NOW - 5_000, NOW)).toBe('just now')
})

test('steps up through minutes, hours and days', () => {
  expect(relativeTime(NOW - 120_000, NOW)).toMatch(/2 min/)
  expect(relativeTime(NOW - 7_200_000, NOW)).toMatch(/2 hr/)
  expect(relativeTime(NOW - 172_800_000, NOW)).toMatch(/2 day/)
})
