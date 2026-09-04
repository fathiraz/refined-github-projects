import { expect, test } from 'bun:test'
import { contextFromUrl, itemIdOf } from '@/lib/project-table-dom'

function row(html: string): HTMLElement {
  const el = document.createElement('div')
  el.setAttribute('role', 'row')
  el.innerHTML = html
  return el
}

test('prefers the hovercard subject tag', () => {
  expect(itemIdOf(row('<a data-hovercard-subject-tag="issue:12345"></a>'))).toBe('issue:12345')
})

test('falls back to the issue number in the href', () => {
  expect(itemIdOf(row('<a href="/o/r/issues/77">t</a>'))).toBe('issue-number:77')
})

test('returns null for a draft row with neither', () => {
  expect(itemIdOf(row('<span>Draft</span>'))).toBeNull()
})

test('parses user and org project urls', () => {
  expect(contextFromUrl('https://github.com/users/fathiraz/projects/1/views/1')).toEqual({
    login: 'fathiraz',
    number: 1,
    isOrg: false,
  })
  expect(contextFromUrl('https://github.com/orgs/acme/projects/9')).toEqual({
    login: 'acme',
    number: 9,
    isOrg: true,
  })
  expect(contextFromUrl('https://github.com/fathiraz')).toBeNull()
})
