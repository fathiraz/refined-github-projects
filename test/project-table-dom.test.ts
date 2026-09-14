import { describe, expect, it, test } from 'vitest'
import {
  contextFromUrl,
  groupHeaderRows,
  groupItemIds,
  groupLabel,
  groupLabelAbove,
  headerGutterCell,
  headerRow,
  isGroupHeaderRow,
  issueRefOf,
  issueStates,
  itemIdOf,
  rowGutterCell,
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

test('finds the leading gutter cell, not the title cell', () => {
  document.body.innerHTML = `
    <div role="row">
      <div role="gridcell"><div draggable="true"><div>2</div></div></div>
      <div role="rowheader"><div><a href="/o/r/issues/7">t</a></div></div>
    </div>`
  const cell = rowGutterCell(document.querySelector<HTMLElement>('[role="row"]')!)!
  expect(cell.getAttribute('role')).toBe('gridcell')
  expect(cell.querySelector('div[draggable="true"]')).not.toBeNull()
})

test('ignores group header rows that have no gridcell', () => {
  document.body.innerHTML = `<div role="row"><div>Sprint 12</div></div>`
  expect(rowGutterCell(document.querySelector<HTMLElement>('[role="row"]')!)).toBeNull()
})

test('widens the gutter variable on the table root', () => {
  document.body.innerHTML = `<div style="--column-row-drag-handle-width: 60"></div>`
  widenGutter()
  expect(tableRoot()!.style.getPropertyValue('--column-row-drag-handle-width')).toBe('98')
})

// Mirrors GitHub: the header row opens with an empty gutter cell carrying the
// drag-handle width variable, then the Title columnheader. The group chevron is
// an octicon <svg> inside a button and contributes no textContent, so the label
// needs no glyph-stripping.
const TABLE = `
  <div role="row">
    <div role="cell" style="width: calc(var(--column-row-drag-handle-width) * 1px)"></div>
    <div role="columnheader">Title</div>
  </div>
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

test('groupLabel reads only the sanitized name span, not the count/estimate/date siblings', () => {
  document.body.innerHTML = `
    <div role="row"><div role="cell">
      <button><svg></svg></button>
      <span class="sanitized-group-header-text-module__SanitizedHtml__DbNiO">Sprint 14</span>
      <span data-component="CounterLabel">10</span>
      <span data-component="Label">Estimate: 30</span>
      <span>Sep 16 - Sep 29</span>
    </div></div>`
  expect(groupLabel(document.querySelector<HTMLElement>('[role="row"]')!)).toBe('Sprint 14')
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

test('the header checkbox belongs in the leading gutter cell, not the Title header', () => {
  document.body.innerHTML = TABLE
  const cell = headerGutterCell()!
  expect(cell).toBe(headerRow()!.firstElementChild)
  expect(cell.getAttribute('role')).toBe('cell')
  expect(cell.textContent).toBe('')
})

// The header row now carries a role="cell" of its own, which is exactly the
// shape isGroupHeaderRow keys on — pin that the columnheader still excludes it.
test('a header row with a leading gutter cell is still not a group header', () => {
  document.body.innerHTML = TABLE
  expect(isGroupHeaderRow(headerRow()!)).toBe(false)
  expect(groupHeaderRows().map(groupLabel)).toEqual(['Sprint 40', 'Sprint 41'])
})

import { rowTitles } from '@/lib/project-table-dom'

test('rowTitles maps the issue number to the item title', () => {
  document.body.innerHTML = `
    <div role="row">
      <div role="gridcell"></div>
      <div role="gridcell"><a href="/o/r/issues/42"> Donation receipt PDF </a></div>
    </div>
    <div role="row">
      <div role="gridcell"></div>
      <div role="gridcell"><a href="/o/r/issues/43">Refund flow</a></div>
    </div>`
  expect(rowTitles()).toEqual(
    new Map([
      ['42', 'Donation receipt PDF'],
      ['43', 'Refund flow'],
    ]),
  )
})

test('rowTitles skips a row with no linked issue', () => {
  document.body.innerHTML = `<div role="row"><div role="gridcell">draft</div></div>`
  expect(rowTitles().size).toBe(0)
})

test('reads open and closed off the row status icon, and admits what it cannot see', () => {
  document.body.innerHTML = `
    <div role="row"><div role="gridcell">
      <a href="/o/r/issues/1"><svg class="octicon octicon-issue-opened"></svg>one</a>
    </div></div>
    <div role="row"><div role="gridcell">
      <a href="/o/r/issues/2"><svg class="octicon octicon-issue-closed"></svg>two</a>
    </div></div>
    <div role="row"><div role="gridcell"><a href="/o/r/issues/3">three</a></div></div>`

  // 4 is selected but not rendered — virtualised away, so it is unknown too.
  expect(issueStates(new Set(['1', '2', '3', '4']))).toEqual({ open: 1, closed: 1, unknown: 2 })
})

describe('issueRefOf', () => {
  it('reads owner, repo and number from the same href itemIdOf reads', () => {
    document.body.innerHTML = `
      <div role="row"><div role="gridcell">
        <a href="/fathiraz/ghpira/issues/121">Ship it</a>
      </div></div>`
    const row = document.querySelector<HTMLElement>('[role="row"]')!
    expect(issueRefOf(row)).toEqual({ owner: 'fathiraz', name: 'ghpira', number: 121 })
  })

  it('returns null for a row with no issue link', () => {
    document.body.innerHTML = `<div role="row"><div role="gridcell">Draft</div></div>`
    expect(issueRefOf(document.querySelector<HTMLElement>('[role="row"]')!)).toBeNull()
  })
})

describe('groupLabelAbove', () => {
  it('names the nearest group header above the row', () => {
    document.body.innerHTML = `
      <div role="row"><div role="cell"><button><svg></svg></button>Sprint 13</div></div>
      <div role="row"><div role="gridcell"><a href="/o/r/issues/1">a</a></div></div>
      <div role="row"><div role="cell"><button><svg></svg></button>Sprint 14</div></div>
      <div role="row"><div role="gridcell"><a href="/o/r/issues/2">b</a></div></div>`
    const rows = document.querySelectorAll<HTMLElement>('[role="row"]')
    expect(groupLabelAbove(rows[3])).toBe('Sprint 14')
    expect(groupLabelAbove(rows[1])).toBe('Sprint 13')
  })

  it('returns null in an ungrouped view', () => {
    document.body.innerHTML = `<div role="row"><div role="gridcell"><a href="/o/r/issues/1">a</a></div></div>`
    expect(groupLabelAbove(document.querySelector<HTMLElement>('[role="row"]')!)).toBeNull()
  })
})
