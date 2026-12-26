import { describe, expect, test } from 'vitest'
import { DEFAULT_RULE, previewRename, type RuleState } from '@/lib/rename-rules'
import type { ProjectItem } from '@/lib/github'

const item = (n: number, title: string): ProjectItem => ({
  itemId: `I${n}`, number: n, contentId: `G${n}`, title, typename: 'Issue',
  repo: 'fathiraz/nistip', repoId: 'R_1',
})
const items = [item(1, 'Refresh token rotation'), item(2, 'Donation receipt PDF')]
const rule = (patch: Partial<RuleState>): RuleState => ({ ...DEFAULT_RULE, ...patch })

describe('replace', () => {
  test('rewrites only the rows that match', () => {
    const { rows, changed } = previewRename(items, rule({ findText: 'token', replaceText: 'session' }))
    expect(changed).toBe(1)
    expect(rows[0]).toMatchObject({ next: 'Refresh session rotation', changed: true })
    expect(rows[1]).toMatchObject({ next: 'Donation receipt PDF', changed: false })
  })

  test('a literal find is escaped, so "." is a dot and not any character', () => {
    const { changed } = previewRename([item(1, 'a.b')], rule({ findText: '.', replaceText: '-' }))
    expect(previewRename([item(1, 'a.b')], rule({ findText: '.', replaceText: '-' })).rows[0].next).toBe('a-b')
    expect(changed).toBe(1)
  })

  test('case sensitivity is opt-in', () => {
    expect(previewRename([item(1, 'Token')], rule({ findText: 'token', replaceText: 'x' })).rows[0].next).toBe('x')
    expect(
      previewRename([item(1, 'Token')], rule({ findText: 'token', replaceText: 'x', caseSensitive: true })).rows[0].next,
    ).toBe('Token')
  })

  test('an invalid regex surfaces the engine message and changes nothing', () => {
    const { error, changed, rows } = previewRename(items, rule({ useRegex: true, findText: '[a-z', replaceText: 'x' }))
    expect(error).toMatch(/character class/i)
    expect(changed).toBe(0)
    expect(rows[0].next).toBe(rows[0].item.title)
  })
})

test('prefix and suffix', () => {
  expect(previewRename(items, rule({ tab: 'prefix', prefix: '[wip] ' })).rows[0].next).toBe('[wip] Refresh token rotation')
  expect(previewRename(items, rule({ tab: 'suffix', suffix: ' (q3)' })).rows[0].next).toBe('Refresh token rotation (q3)')
})

test('template expands {n}, {title}, {number} and {date} at the row', () => {
  const { rows } = previewRename(items, rule({ tab: 'template', template: '{n}/{number} {title}' }))
  expect(rows[0].next).toBe('1/1 Refresh token rotation')
  expect(rows[1].next).toBe('2/2 Donation receipt PDF')

  const dated = previewRename([item(7, 'x')], rule({ tab: 'template', template: '[{date}] {title}' }))
  expect(dated.rows[0].next).toMatch(/^\[\d{4}-\d{2}-\d{2}] x$/)
})

test('number appends from the chosen start in the chosen style', () => {
  const { rows } = previewRename(items, rule({ tab: 'number', numberStyle: 'bracket', numberStart: 4 }))
  expect(rows.map((r) => r.next)).toEqual(['Refresh token rotation[4]', 'Donation receipt PDF[5]'])
})

test('an empty rule is a no-op, so Apply has nothing to send', () => {
  expect(previewRename(items, DEFAULT_RULE).changed).toBe(0)
})
