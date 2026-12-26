import { expect, test } from 'vitest'
import { markRows, verbQuery } from '@/lib/mark-verbs'
import {
  CLOSE_ISSUE,
  LOCK_ISSUE,
  PIN_ISSUE,
  REOPEN_ISSUE,
  UNLOCK_ISSUE,
  UNPIN_ISSUE,
} from '@/lib/github'

const rows = (s: Parameters<typeof markRows>[0]) => markRows(s).map((r) => `${r.section}:${r.label}`)

test('counts the rows it can see', () => {
  expect(rows({ open: 2, closed: 1, unknown: 0 })).toEqual([
    'Status:Close 2 open issues',
    'Status:Close 2 open issues as not planned',
    'Status:Reopen 1 closed issue',
    'Visibility:Pin issues',
    'Visibility:Unpin issues',
    'Conversation:Lock conversations',
    'Conversation:Unlock conversations',
  ])
})

test('one unknown item drops the counts on both status rows rather than lying', () => {
  expect(rows({ open: 2, closed: 0, unknown: 1 }).slice(0, 3)).toEqual([
    'Status:Close issues',
    'Status:Close issues as not planned',
    'Status:Reopen issues',
  ])
})

test('a status with no items on either side hides that row', () => {
  expect(rows({ open: 3, closed: 0, unknown: 0 }).slice(0, 2)).toEqual([
    'Status:Close 3 open issues',
    'Status:Close 3 open issues as not planned',
  ])
})

test('each verb maps to its own mutation', () => {
  expect(verbQuery('close')).toBe(CLOSE_ISSUE)
  expect(verbQuery('notPlanned')).toBe(CLOSE_ISSUE)
  expect(verbQuery('reopen')).toBe(REOPEN_ISSUE)
  expect(verbQuery('pin')).toBe(PIN_ISSUE)
  expect(verbQuery('unpin')).toBe(UNPIN_ISSUE)
  expect(verbQuery('lock')).toBe(LOCK_ISSUE)
  expect(verbQuery('unlock')).toBe(UNLOCK_ISSUE)
})
