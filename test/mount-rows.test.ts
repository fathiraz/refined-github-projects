import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountRows } from '@/entries/content/mount-rows'
import { selection } from '@/lib/selection-store'
import { sweepSlots } from '@/lib/slots'
import { realGroupHeader } from './group-header-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PROJECT = 'https://github.com/users/example/projects/1/views/1'
const setUrl = (url: string) =>
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url)

const A11 = 'example-org/repo-a#11'
const B11 = 'example-org/repo-b#11'
const A12 = 'example-org/repo-a#12'
const A13 = 'example-org/repo-a#13'

const item = (title: string) =>
  `<div role="row"><div role="gridcell"><div draggable="true">1</div></div>
     <div role="rowheader">${title}</div></div>`
const issue = (repo: string, n: number) =>
  item(`<a href="/example-org/${repo}/issues/${n}">${repo} issue ${n}</a>`)
const pullRequest = item('<a href="/example-org/repo-a/pull/5">a pull request</a>')
const draft = item('<span>A draft item</span>')
const addItem = '<div role="row"><div role="cell"><input role="combobox" /></div></div>'
const group = (label: string) => realGroupHeader(label)

// What GitHub renders: a header row with an empty gutter cell, then groups whose
// items are issues, a pull request, a draft, and the inline "add item" row.
const TABLE = `
  <div role="row"><div role="cell"></div><div role="columnheader">Title</div></div>
  ${group('Sprint 40')}
  ${issue('repo-a', 11)}
  ${pullRequest}
  ${draft}
  ${issue('repo-b', 11)}
  ${addItem}
  ${group('Sprint 41')}
  ${issue('repo-a', 13)}`

const mount = () => act(() => mountRows())
const click = (el: Element) =>
  act(() => {
    ;(el as HTMLElement).click()
  })
const rows = () => [...document.querySelectorAll<HTMLElement>('[role="row"]')]
const keyOf = (row: Element) => row.querySelector<HTMLElement>('.rgp-slot')?.dataset.rgpKey
const boxIn = (el: Element) => el.querySelector<HTMLElement>('.rgp-slot [role="checkbox"]')!
const groupBox = (i: number) =>
  boxIn(document.querySelectorAll('.rgp-slot-group')[i].parentElement!)
const selected = () => [...selection.snapshot()].sort()

// Row indexes in TABLE
const HEADER = 0
const SPRINT_40 = 1
const ROW_A11 = 2
const ROW_PR = 3
const ROW_DRAFT = 4
const ROW_B11 = 5
const ROW_ADD = 6

beforeEach(() => {
  document.body.innerHTML = ''
  act(() => sweepSlots())
  setUrl(PROJECT)
  selection.scope(null)
  selection.clear()
  document.body.innerHTML = TABLE
})

describe('boxes', () => {
  it('puts a checkbox on every issue row, keyed by repository and number', () => {
    mount()
    expect([ROW_A11, ROW_B11, 8].map((i) => keyOf(rows()[i]))).toEqual([A11, B11, A13])
  })

  it('puts none on a pull request, a draft or the add-item row', () => {
    mount()
    for (const i of [ROW_PR, ROW_DRAFT, ROW_ADD]) {
      expect(rows()[i].querySelector('.rgp-slot')).toBeNull()
    }
  })

  it('puts one group checkbox on each real group header, and one in the table header', () => {
    mount()
    expect(document.querySelectorAll('.rgp-slot-group')).toHaveLength(2)
    expect(rows()[SPRINT_40].querySelector('.rgp-slot-group')).not.toBeNull()
    expect(rows()[HEADER].querySelector('.rgp-slot-gutter')).not.toBeNull()
  })

  it('does not stack boxes when it runs again', () => {
    mount()
    const count = document.querySelectorAll('.rgp-slot').length
    mount()
    mount()
    expect(document.querySelectorAll('.rgp-slot')).toHaveLength(count)
  })

  it('draws the boxes again after GitHub wipes them out of the table', () => {
    mount()
    const count = document.querySelectorAll('.rgp-slot').length
    document.querySelectorAll('.rgp-slot').forEach((s) => s.remove())
    mount()
    expect(document.querySelectorAll('.rgp-slot')).toHaveLength(count)
  })
})

describe('a row box', () => {
  it('is the only checkbox on its row, so GitHub has none of its own to hide', () => {
    mount()
    const checkboxes = (row: Element) =>
      row.querySelectorAll('[role="checkbox"], input[type="checkbox"]')
    for (const i of [ROW_A11, ROW_B11]) expect(checkboxes(rows()[i])).toHaveLength(1)
    mount()
    expect(checkboxes(rows()[ROW_A11])).toHaveLength(1)
  })

  it('only toggles the selection: a click does not reach the row, and a press starts no drag', () => {
    mount()
    const row = rows()[ROW_A11]
    const reached: string[] = []
    for (const type of ['click', 'mousedown']) row.addEventListener(type, () => reached.push(type))
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    act(() => {
      boxIn(row).dispatchEvent(press)
    })
    click(boxIn(row))

    expect(reached).toEqual([])
    expect(press.defaultPrevented).toBe(true)
    expect(selected()).toEqual([A11])
  })

  it('highlights its row once ticked, by the checked state the stylesheet keys on', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/entries/content/style.css'), 'utf8')
    const rule = /\[role='row'\]:has\((.+?)\)\s*\{([^}]*)\}/.exec(css)!
    expect(rule[2]).toMatch(/background:\s*var\(--bgColor-accent-muted\)/)
    mount()
    expect(rows()[ROW_A11].querySelector(rule[1])).toBeNull()

    click(boxIn(rows()[ROW_A11]))

    expect(rows()[ROW_A11].querySelector(rule[1])).not.toBeNull()
    expect(rows()[ROW_B11].querySelector(rule[1])).toBeNull()
  })
})

describe('what a click selects', () => {
  it('a row box selects its own issue and not the same number in another repository', () => {
    mount()
    click(boxIn(rows()[ROW_A11]))
    expect(selected()).toEqual([A11])
    click(boxIn(rows()[ROW_B11]))
    expect(selected()).toEqual([A11, B11])
  })

  it('a group box selects its loaded issues, skipping the pull request and the draft', () => {
    mount()
    click(groupBox(0))
    expect(selected()).toEqual([A11, B11])
    click(groupBox(0))
    expect(selected()).toEqual([])
  })

  it('the header box selects every loaded issue', () => {
    mount()
    click(boxIn(rows()[HEADER]))
    expect(selected()).toEqual([A11, A13, B11])
  })

  it('a group box covers rows that loaded after it was drawn', () => {
    mount()
    click(groupBox(0))
    expect(groupBox(0).getAttribute('aria-checked')).toBe('true')

    rows()[ROW_B11].insertAdjacentHTML('afterend', issue('repo-a', 12))
    mount() // the observer's next pass
    expect(groupBox(0).getAttribute('aria-checked')).toBe('mixed')

    click(groupBox(0))
    expect(selected()).toEqual([A11, A12, B11])
  })
})

describe('GitHub reusing a row element', () => {
  const relink = (row: Element, href: string) => row.querySelector('a')!.setAttribute('href', href)

  it('re-keys the box when the row is reused for another issue', () => {
    mount()
    relink(rows()[ROW_A11], '/example-org/repo-c/issues/99')
    mount()
    expect(keyOf(rows()[ROW_A11])).toBe('example-org/repo-c#99')
    click(boxIn(rows()[ROW_A11]))
    expect(selected()).toEqual(['example-org/repo-c#99'])
  })

  it('removes the box when the row is reused for a pull request', () => {
    mount()
    relink(rows()[ROW_A11], '/example-org/repo-a/pull/7')
    mount()
    expect(rows()[ROW_A11].querySelector('.rgp-slot')).toBeNull()
  })

  it('a click before the next pass still acts on the issue the row shows now', () => {
    mount()
    relink(rows()[ROW_A11], '/example-org/repo-c/issues/99') // no pass has run yet
    click(boxIn(rows()[ROW_A11]))
    expect(selected()).toEqual(['example-org/repo-c#99'])
  })
})

describe('the project in the URL', () => {
  it('keeps the selection across views of one project', () => {
    mount()
    click(boxIn(rows()[ROW_A11]))
    setUrl('https://github.com/users/example/projects/1/views/2')
    mount()
    expect(selected()).toEqual([A11])
  })

  it('drops the selection when another project opens', () => {
    mount()
    click(boxIn(rows()[ROW_A11]))
    setUrl('https://github.com/users/example/projects/2/views/1')
    mount()
    expect(selected()).toEqual([])
  })
})

describe('leaving the project', () => {
  it('removes every box and draws none on a page that is not a project', () => {
    mount()
    expect(document.querySelectorAll('.rgp-slot').length).toBeGreaterThan(0)
    setUrl('https://github.com/example-org/repo-a/issues')
    mount()
    expect(document.querySelectorAll('.rgp-slot')).toHaveLength(0)
    document.body.insertAdjacentHTML('beforeend', issue('repo-a', 20))
    mount()
    expect(document.querySelectorAll('.rgp-slot')).toHaveLength(0)
  })
})

describe('accessible names', () => {
  it("names each row box by its item, and a group box by the group's own name", () => {
    mount()
    expect(boxIn(rows()[ROW_A11]).getAttribute('aria-label')).toBe('Select repo-a issue 11')
    expect(boxIn(rows()[ROW_B11]).getAttribute('aria-label')).toBe('Select repo-b issue 11')
    expect(groupBox(0).getAttribute('aria-label')).toBe('Select Sprint 40')
  })

  it('falls back to the owner/repo#number key when a row has no readable title', () => {
    rows()[ROW_A11].querySelector('a')!.textContent = '  '
    mount()
    expect(boxIn(rows()[ROW_A11]).getAttribute('aria-label')).toBe(`Select ${A11}`)
  })

  it('renames a row box when GitHub changes the title in place', () => {
    mount()
    rows()[ROW_A11].querySelector('a')!.textContent = 'Renamed in place'
    mount()
    expect(boxIn(rows()[ROW_A11]).getAttribute('aria-label')).toBe('Select Renamed in place')
  })

  it('re-renders no row box on a pass where no title changed', () => {
    mount()
    const proto = Object.getPrototypeOf(createRoot(document.createElement('div')))
    const render = vi.spyOn(proto, 'render')
    // Group and select-all boxes repaint every pass, so compare the call counts of two passes:
    // a pass that changes one row's title may cost exactly one more render than one that changes none.
    mount()
    const unchangedPass = render.mock.calls.length
    render.mockClear()
    rows()[ROW_A11].querySelector('a')!.textContent = 'Renamed in place'
    mount()
    const changedPass = render.mock.calls.length
    render.mockRestore()
    expect(changedPass).toBe(unchangedPass + 1)
  })

  it('stamps each row box with its item key, so tools never depend on its name', () => {
    mount()
    expect(boxIn(rows()[ROW_A11]).dataset.rgpKey).toBe(A11)
    expect(boxIn(rows()[ROW_B11]).dataset.rgpKey).toBe(B11)
    expect(groupBox(0).hasAttribute('data-rgp-key')).toBe(false)
  })

  it('names the group box by the bare name on the real header, collapsed or not', () => {
    document.body.innerHTML = `${realGroupHeader('Sprint 14', { collapsed: true })}${realGroupHeader('No Sprint', { dates: false })}`
    mount()
    expect(groupBox(0).getAttribute('aria-label')).toBe('Select Sprint 14')
    expect(groupBox(1).getAttribute('aria-label')).toBe('Select No Sprint')
  })

  it('keeps the group box when only its count changes, even where the label carries the count', () => {
    // An older header with no named button: the label falls back to the cell text, count and all.
    document.body.innerHTML = `<div role="row"><div role="cell"><button><svg></svg></button>Sprint 14<span class="count">6</span></div></div>${issue('repo-a', 11)}`
    mount()
    const before = document.querySelector('.rgp-slot-group')
    document.querySelector('.count')!.textContent = '5'
    mount()
    expect(document.querySelector('.rgp-slot-group')).toBe(before)
  })
})
