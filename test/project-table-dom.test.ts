import { expect, test } from 'vitest'
import {
  contextFromUrl,
  groupHeaderRows,
  groupItemIds,
  groupLabel,
  headerRow,
  isGroupHeaderRow,
  itemIdOf,
  rowGutter,
  tableRoot,
  widenGutter,
} from '@/lib/project-table-dom'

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

test('finds the gutter drag container, not the title cell', () => {
  document.body.innerHTML = `
    <div role="row">
      <div role="gridcell"><div draggable="true"><div>2</div></div></div>
      <div role="rowheader"><div><a href="/o/r/issues/7">t</a></div></div>
    </div>`
  const rowEl = document.querySelector<HTMLElement>('[role="row"]')!
  expect(rowGutter(rowEl)?.getAttribute('draggable')).toBe('true')
})

test('ignores group header rows that have no gridcell', () => {
  document.body.innerHTML = `<div role="row"><div>Sprint 12</div></div>`
  expect(rowGutter(document.querySelector<HTMLElement>('[role="row"]')!)).toBeNull()
})

test('widens the gutter variable on the table root', () => {
  document.body.innerHTML = `<div style="--column-row-drag-handle-width: 60"></div>`
  widenGutter()
  expect(tableRoot()!.style.getPropertyValue('--column-row-drag-handle-width')).toBe('88')
})

// Mirrors GitHub: the group chevron is an octicon <svg> inside a button and
// contributes no textContent, so the label needs no glyph-stripping.
const TABLE = `
  <div role="row"><div role="columnheader">Title</div></div>
  <div role="row"><div role="cell"><button><svg></svg></button>Sprint 40</div></div>
  <div role="row"><div role="gridcell"><div draggable="true">1</div></div>
    <div role="rowheader"><a href="/o/r/issues/11">a</a></div></div>
  <div role="row"><div role="gridcell"><div draggable="true">2</div></div>
    <div role="rowheader"><a href="/o/r/issues/12">b</a></div></div>
  <div role="row"><div role="cell"><button><svg></svg></button>Sprint 41</div></div>
  <div role="row"><div role="gridcell"><div draggable="true">3</div></div>
    <div role="rowheader"><a href="/o/r/issues/13">c</a></div></div>`

test('a group header is a row with a cell but no columnheader and no item', () => {
  document.body.innerHTML = TABLE
  expect(groupHeaderRows().map(groupLabel)).toEqual(['Sprint 40', 'Sprint 41'])
})

test('a group owns the rows between it and the next group header', () => {
  document.body.innerHTML = TABLE
  const [first, second] = groupHeaderRows()
  expect(groupItemIds(first)).toEqual(['11', '12'])
  expect(groupItemIds(second)).toEqual(['13'])
})

test('the column header row is neither a group nor an item row', () => {
  document.body.innerHTML = TABLE
  expect(headerRow()!.querySelector('[role="columnheader"]')).not.toBeNull()
  expect(isGroupHeaderRow(headerRow()!)).toBe(false)
})
