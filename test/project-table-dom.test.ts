import { expect, test } from 'vitest'
import { contextFromUrl, itemIdOf } from '@/lib/project-table-dom'

function row(html: string): HTMLElement {
  const el = document.createElement('div')
  el.setAttribute('role', 'row')
  el.innerHTML = html
  return el
}

test('reads the issue number from the href', () => {
  expect(itemIdOf(row('<a href="/o/r/issues/77">t</a>'))).toBe('77')
})

test('returns null for a draft row with no issue link', () => {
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
