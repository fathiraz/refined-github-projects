import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { selection } from '@/lib/selection-store'
import { TriCheckbox } from '@/entries/content/mount-rows'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root

beforeEach(() => {
  selection.scope(null)
  selection.clear()
  document.body.innerHTML = ''
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
})

function mount(ids: () => string[], props: { label?: string; itemKey?: string } = {}): void {
  act(() => root.render(createElement(TriCheckbox, { ids, label: 'item', ...props })))
}

const box = () => host.querySelector<HTMLElement>('[role="checkbox"]')!

const click = () =>
  act(() => {
    host.querySelector<HTMLElement>('[role="checkbox"]')!.click()
  })

// The DOM a box reads its ids from keeps changing under it: GitHub reuses a row
// element for another issue, and a group gains rows as the list scrolls.
it('acts on the issue its row shows now, not the one it showed when drawn', () => {
  let ids = ['example-org/repo-a#12']
  mount(() => ids)
  ids = ['example-org/repo-b#12'] // the row was reused for another repository's #12
  click()
  expect([...selection.snapshot()]).toEqual(['example-org/repo-b#12'])
})

it('selects nothing once its row has become a draft or a pull request', () => {
  let ids = ['example-org/repo-a#12']
  mount(() => ids)
  ids = []
  click()
  expect(selection.snapshot().size).toBe(0)
})

it('a group box that has gained rows selects the new ones too', () => {
  selection.setMany(['a', 'b'], true)
  let ids = ['a', 'b']
  mount(() => ids)
  ids = ['a', 'b', 'c'] // a third row loaded since the box last drew "all"
  click()
  expect([...selection.snapshot()].sort()).toEqual(['a', 'b', 'c'])
})

it('deselects when every current id is already selected', () => {
  selection.setMany(['a', 'b'], true)
  mount(() => ['a', 'b'])
  click()
  expect(selection.snapshot().size).toBe(0)
})

it('takes focus on a mouse press, which still starts no drag and reaches nothing behind it', () => {
  mount(() => ['a'])
  const behind: Event[] = []
  const record = (e: Event) => behind.push(e)
  document.body.addEventListener('mousedown', record)
  const box = host.querySelector<HTMLElement>('[role="checkbox"]')!
  const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true })

  act(() => {
    box.dispatchEvent(press)
  })

  expect(document.activeElement).toBe(box)
  expect(press.defaultPrevented).toBe(true)
  document.body.removeEventListener('mousedown', record)
  expect(behind).toEqual([])
})

it('keeps one name whatever its state, and leaves the state to aria-checked', () => {
  mount(() => ['a'], { label: 'Fix the login bug' })
  expect(box().getAttribute('aria-label')).toBe('Select Fix the login bug')
  expect(box().getAttribute('aria-checked')).toBe('false')
  click()
  expect(box().getAttribute('aria-checked')).toBe('true')
  expect(box().getAttribute('aria-label')).toBe('Select Fix the login bug')
})

it('carries the item key as data-rgp-key when given one, and none otherwise', () => {
  mount(() => ['example-org/example-repo#12'], { itemKey: 'example-org/example-repo#12' })
  expect(box().dataset.rgpKey).toBe('example-org/example-repo#12')
  act(() => root.render(createElement(TriCheckbox, { ids: () => [], label: 'x' })))
  expect(box().hasAttribute('data-rgp-key')).toBe(false)
})

it('shows a partly selected set as mixed, under the same name', () => {
  selection.setMany(['a'], true)
  mount(() => ['a', 'b'], { label: 'Sprint 40' })
  expect(box().getAttribute('aria-checked')).toBe('mixed')
  expect(box().getAttribute('aria-label')).toBe('Select Sprint 40')
})
