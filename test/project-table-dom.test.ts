import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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
  itemKey,
  projectKey,
  rowGutterCell,
  tableRoot,
  widenGutter,
} from '@/lib/project-table-dom'
import { realGroupHeader } from './group-header-fixture'

function row(html: string): HTMLElement {
  const el = document.createElement('div')
  el.setAttribute('role', 'row')
  el.innerHTML = html
  return el
}

test('keys an issue row by repository and number', () => {
  expect(itemIdOf(row('<a href="/o/r/issues/77">t</a>'))).toBe('o/r#77')
})

test('returns null for a draft row with no issue link', () => {
  expect(itemIdOf(row('<span>Draft</span>'))).toBeNull()
})

describe('item identity', () => {
  it('keys an item by repository and number, lowercased', () => {
    expect(itemKey({ repo: 'Example-Org/Example-Repo', number: 12 })).toBe(
      'example-org/example-repo#12',
    )
  })

  it('gives the same number in two repositories two different keys', () => {
    const a = itemIdOf(row('<a href="/example-org/repo-a/issues/12">a</a>'))
    const b = itemIdOf(row('<a href="/example-org/repo-b/issues/12">b</a>'))
    expect(a).toBe('example-org/repo-a#12')
    expect(b).toBe('example-org/repo-b#12')
    expect(a).not.toBe(b)
  })

  it('reads the same key off a row link and off an API item', () => {
    const fromRow = itemIdOf(
      row('<a href="https://github.com/Example-Org/Example-Repo/issues/12">t</a>'),
    )
    expect(fromRow).toBe(itemKey({ repo: 'example-org/example-repo', number: 12 }))
  })

  it('does not key a pull request row', () => {
    expect(itemIdOf(row('<a href="/o/r/pull/5">a pull request</a>'))).toBeNull()
  })
})

describe('projectKey', () => {
  it('is one key for every view of a project', () => {
    expect(projectKey('https://github.com/users/Example/projects/1')).toBe('users/example/1')
    expect(projectKey('https://github.com/users/example/projects/1/views/3?layout=table')).toBe(
      'users/example/1',
    )
  })

  it('tells projects, and users from orgs, apart', () => {
    const user = projectKey('https://github.com/users/example/projects/1')
    expect(projectKey('https://github.com/users/example/projects/2')).not.toBe(user)
    expect(projectKey('https://github.com/orgs/example/projects/1')).not.toBe(user)
  })

  it('is null off a project page', () => {
    expect(projectKey('https://github.com/example/repo')).toBeNull()
  })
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

test('the content script runs on user and organisation project pages and nowhere else on github.com', () => {
  const source = readFileSync(resolve(process.cwd(), 'src/entries/content/index.tsx'), 'utf8')
  const patterns = [...(/matches:\s*\[([^\]]*)\]/.exec(source)?.[1] ?? '').matchAll(/'([^']+)'/g)]
  const regexes = patterns.map(
    ([, p]) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`),
  )
  const runsOn = (url: string) => regexes.some((r) => r.test(url))

  expect(regexes).toHaveLength(2)
  expect(runsOn('https://github.com/users/example-user/projects/1')).toBe(true)
  expect(runsOn('https://github.com/orgs/example-org/projects/3/views/2')).toBe(true)
  expect(runsOn('https://github.com/orgs/example-org/projects')).toBe(false)
  expect(runsOn('https://github.com/users/example-user/projects')).toBe(false)
  expect(runsOn('https://github.com/example-org/example-repo/projects/1')).toBe(false)
  expect(runsOn('https://github.com/example-org/example-repo/issues/1')).toBe(false)
  expect(runsOn('https://example.com/orgs/example-org/projects/3')).toBe(false)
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
  ${realGroupHeader('Sprint 40')}
  <div role="row"><div role="gridcell"><div draggable="true">1</div></div>
    <div role="rowheader"><a href="/o/r/issues/11">a</a></div></div>
  <div role="row"><div role="gridcell"><div draggable="true">2</div></div>
    <div role="rowheader"><a href="/o/r/issues/12">b</a></div></div>
  ${realGroupHeader('Sprint 41', { collapsed: true })}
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

test('groupLabel reads the bare name off the real header: expanded, collapsed and a No value group', () => {
  for (const [header, name] of [
    [realGroupHeader('Sprint 14'), 'Sprint 14'],
    [realGroupHeader('Sprint 14', { collapsed: true }), 'Sprint 14'],
    [realGroupHeader('No Sprint', { dates: false, count: 2 }), 'No Sprint'],
  ]) {
    document.body.innerHTML = header
    expect(groupLabel(document.querySelector<HTMLElement>('[role="row"]')!)).toBe(name)
  }
})

// The tooltip is read first: with the SanitizedHtml span gone, only it holds the bare name (the
// cell text carries the counts, estimate and dates too). A group literally named "Collapse group
// x" loses only the one prefix the tooltip adds.
test.each(['Sprint 14', 'Collapse group x'])(
  'groupLabel reads %s off the collapse tooltip when there is no SanitizedHtml span',
  (name) => {
    document.body.innerHTML = realGroupHeader(name).replace(
      /<span class="SanitizedHtml[^"]*">[^<]*<\/span>/,
      '',
    )
    expect(document.querySelector('[class*="SanitizedHtml"]')).toBeNull()
    expect(groupLabel(document.querySelector<HTMLElement>('[role="row"]')!)).toBe(name)
  },
)

test("groupLabel falls back to the SanitizedHtml span when the button's tooltip is missing", () => {
  document.body.innerHTML = realGroupHeader('Sprint 14').replace(
    /<span id="_r_c\d+_"[^>]*>[^<]*<\/span>/,
    '',
  )
  expect(groupLabel(document.querySelector<HTMLElement>('[role="row"]')!)).toBe('Sprint 14')
})

test("groupLabel reads the group's name off its collapse button when there is no sanitized span", () => {
  for (const button of [
    '<button aria-label="Collapse group Sprint 14"><svg></svg></button>',
    '<button><span>Expand group Sprint 14</span></button>',
  ]) {
    document.body.innerHTML = `
      <div role="row"><div role="cell">
        ${button}Sprint 14<span data-component="CounterLabel">6</span>
        <span data-component="Label">Estimate: 5</span><span>Sep 16 - Sep 29</span>
      </div></div>`
    expect(groupLabel(document.querySelector<HTMLElement>('[role="row"]')!)).toBe('Sprint 14')
  }
})

test('a group owns the rows between it and the next group header', () => {
  document.body.innerHTML = TABLE
  const [first, second] = groupHeaderRows()
  expect(groupItemIds(first)).toEqual(['o/r#11', 'o/r#12'])
  expect(groupItemIds(second)).toEqual(['o/r#13'])
})

// An item row carries a gridcell whatever it holds. A pull request or a draft
// has no /issues/ link, which used to make it look like a group header: it got a
// stray group checkbox and split its real group in two.
const MIXED = `
  <div role="row"><div role="cell"><button><svg></svg></button>Sprint 40</div></div>
  <div role="row"><div role="gridcell"><div draggable="true">1</div></div>
    <div role="rowheader"><a href="/o/r/issues/11">an issue</a></div></div>
  <div role="row"><div role="gridcell"><div draggable="true">2</div></div>
    <div role="rowheader"><a href="/o/r/pull/5">a pull request</a></div></div>
  <div role="row"><div role="gridcell"><div draggable="true">3</div></div>
    <div role="rowheader"><span>A draft item</span></div></div>
  <div role="row"><div role="gridcell"><div draggable="true">4</div></div>
    <div role="rowheader"><a href="/o/r/issues/12">an issue</a></div></div>
  <div role="row"><div role="cell"><button><svg></svg></button>Sprint 41</div></div>
  <div role="row"><div role="gridcell"><div draggable="true">5</div></div>
    <div role="rowheader"><a href="/o/r/issues/13">an issue</a></div></div>`

test('the inline add-item row is not a group header', () => {
  document.body.innerHTML = '<div role="row"><div role="cell"><input role="combobox" /></div></div>'
  expect(isGroupHeaderRow(document.querySelector('[role="row"]')!)).toBe(false)
})

test('a pull request or draft row is not a group header', () => {
  document.body.innerHTML = MIXED
  expect(groupHeaderRows().map(groupLabel)).toEqual(['Sprint 40', 'Sprint 41'])
})

test('rows after a pull request or draft stay in the same group', () => {
  document.body.innerHTML = MIXED
  const [first, second] = groupHeaderRows()
  expect(groupItemIds(first)).toEqual(['o/r#11', 'o/r#12'])
  expect(groupItemIds(second)).toEqual(['o/r#13'])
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
  expect(issueStates(new Set(['o/r#1', 'o/r#2', 'o/r#3', 'o/r#4']))).toEqual({
    open: 1,
    closed: 1,
    unknown: 2,
  })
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
      ${realGroupHeader('Sprint 13')}
      <div role="row"><div role="gridcell"><a href="/o/r/issues/1">a</a></div></div>
      ${realGroupHeader('Sprint 14')}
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
