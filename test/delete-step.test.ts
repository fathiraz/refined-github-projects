import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const enqueue = vi.hoisted(() => vi.fn())
vi.mock('@/lib/write-queue', async (original) => ({
  ...(await original<typeof import('@/lib/write-queue')>()),
  enqueueWrites: enqueue,
}))

import { DELETE_RUN } from '@/lib/delete-plan'
import type { ProjectItem } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { selection } from '@/lib/selection-store'
import { DeleteBody } from '@/ui/delete-step'
import { Palette, type PaletteProps, paletteRows } from '@/ui/palette'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const item = (n: number, patch: Partial<ProjectItem> = {}): ProjectItem => ({
  itemId: `PVTI_${n}`,
  contentId: `CONTENT_${n}`,
  number: n,
  title: `Example task ${n}`,
  typename: 'Issue',
  repo: 'example-org/repo-a',
  repoId: 'R_a',
  ...patch,
})
const items = (count: number) => Array.from({ length: count }, (_, i) => item(i + 1))
const keys = (list: readonly ProjectItem[]) => new Set(list.map(itemKey))

const propsFor = (all: ProjectItem[], selected: Set<string>, over: Partial<PaletteProps> = {}) =>
  ({
    step: { kind: 'delete' },
    setStep: vi.fn(),
    query: '',
    setQuery: vi.fn(),
    fields: [],
    items: all,
    projectId: 'PVT_1',
    selected,
    chips: [],
    recent: [],
    addChip: vi.fn(),
    close: vi.fn(),
    active: 0,
    setActive: vi.fn(),
    goTo: vi.fn(),
    busy: false,
    setBusy: vi.fn(),
    ...over,
  }) as PaletteProps

let host: HTMLElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  enqueue.mockReset()
  enqueue.mockReturnValue(true)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

const show = (props: PaletteProps) => act(() => root.render(createElement(DeleteBody, props)))
const buttons = () => [...host.querySelectorAll('button')]
const button = (text: string | RegExp) =>
  buttons().find((b) =>
    typeof text === 'string' ? b.textContent === text : text.test(b.textContent ?? ''),
  )!
const click = (el: Element) => act(() => (el as HTMLElement).click())
const text = () => host.textContent ?? ''
/** Primer's Banner is a `section` named by its title: the one message a screen reader lands on. */
const banners = () => [...host.querySelectorAll<HTMLElement>('section')]
const nameOf = (el: HTMLElement) =>
  document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent
const STAY = 'The issues and pull requests stay where they are.'
const LOST = "Their values in this project's fields are lost, and this cannot be undone."
const typeInto = (input: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })

describe('the delete step says what it will do', () => {
  it('asks Delete N items before it deletes anything', () => {
    const all = items(3)
    show(propsFor(all, keys(all)))
    expect(text()).toContain('Remove 3 items from this project?')
    expect(button('Remove 3 items')).toBeTruthy()
    expect(button('Cancel')).toBeTruthy()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('says the issues and pull requests are not deleted', () => {
    const all = items(3)
    show(propsFor(all, keys(all)))
    expect(banners()).toHaveLength(1)
    expect(banners()[0].getAttribute('data-variant')).toBe('warning')
    expect(nameOf(banners()[0])).toBe(STAY)
    expect(text()).not.toContain('Removes 3 items from the project.')
  })

  it('warns that it cannot be undone, even for one item', () => {
    show(propsFor(items(1), keys(items(1))))
    expect(banners()).toHaveLength(1)
    expect(banners()[0].textContent).toContain(LOST)
    expect(host.querySelector('.rgp-delete-warn')).toBeNull()
  })

  it('says item, not items, for one', () => {
    show(propsFor(items(1), keys(items(1))))
    expect(text()).toContain('Remove 1 item from this project?')
    expect(button('Remove 1 item')).toBeTruthy()
  })

  it('previews the first five titles and reveals the rest on demand', () => {
    const all = items(7)
    show(propsFor(all, keys(all)))
    const titles = () => [...host.querySelectorAll('li')].map((li) => li.textContent)
    expect(titles()).toEqual([
      'Example task 1',
      'Example task 2',
      'Example task 3',
      'Example task 4',
      'Example task 5',
    ])
    click(button('Show 2 more'))
    expect(titles()).toHaveLength(7)
    click(button('Hide'))
    expect(titles()).toHaveLength(5)
  })

  it('offers no expander when five or fewer titles fit', () => {
    const all = items(5)
    show(propsFor(all, keys(all)))
    expect(buttons().some((b) => /more/.test(b.textContent ?? ''))).toBe(false)
  })

  it('counts the pull requests among the items', () => {
    const all = [
      item(1),
      item(2, { typename: 'PullRequest' }),
      item(3, { typename: 'PullRequest' }),
    ]
    show(propsFor(all, keys(all)))
    expect(text()).toContain('2 of these are pull requests.')
  })

  it('says nothing about pull requests when there are none', () => {
    const all = items(2)
    show(propsFor(all, keys(all)))
    expect(text()).not.toMatch(/pull request(?!s stay)/)
  })

  it('says how many selected items are not loaded and will not be deleted', () => {
    const all = items(2)
    show(propsFor(all, new Set([...keys(all), 'example-org/repo-z#99'])))
    expect(text()).toContain('Remove 2 items from this project?')
    expect(text()).toContain('1 selected item is not loaded and will not be removed.')
  })
})

describe('Confirm', () => {
  it('enqueues exactly the snapshot, once, as a Bulk delete run, then closes and clears the selection', () => {
    const clear = vi.spyOn(selection, 'clear')
    const all = items(3)
    const props = propsFor(all, keys(all))
    show(props)
    click(button('Remove 3 items'))
    expect(enqueue).toHaveBeenCalledTimes(1)
    const [tasks, run] = enqueue.mock.calls[0]
    expect(run).toEqual(DELETE_RUN)
    expect(tasks.map((t: { variables: unknown }) => t.variables)).toEqual([
      { project: 'PVT_1', item: 'PVTI_1' },
      { project: 'PVT_1', item: 'PVTI_2' },
      { project: 'PVT_1', item: 'PVTI_3' },
    ])
    expect(props.close).toHaveBeenCalledTimes(1)
    expect(clear).toHaveBeenCalledTimes(1)
  })

  it('sends the list it showed even if more items load afterwards', () => {
    const all = items(3)
    const selected = keys(all)
    show(propsFor(all.slice(0, 2), selected))
    expect(text()).toContain('Remove 2 items from this project?')
    show(propsFor(all, selected))
    click(button('Remove 2 items'))
    expect(enqueue.mock.calls[0][0].map((t: { label: string }) => t.label)).toEqual([
      'Example task 1',
      'Example task 2',
    ])
  })

  it('stays open and flags the busy run when the queue refuses', () => {
    enqueue.mockReturnValue(false)
    const clear = vi.spyOn(selection, 'clear')
    const all = items(2)
    const props = propsFor(all, keys(all))
    show(props)
    click(button('Remove 2 items'))
    expect(props.setBusy).toHaveBeenCalledWith(true)
    expect(props.close).not.toHaveBeenCalled()
    expect(clear).not.toHaveBeenCalled()
  })

  it('is disabled until the project has loaded', () => {
    const all = items(2)
    show(propsFor(all, keys(all), { projectId: undefined }))
    expect(button(/^Remove/).disabled).toBe(true)
    expect(text()).toContain('Still loading the project…')
    click(button(/^Remove/))
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('is disabled, and says so, when no selected item is loaded', () => {
    show(propsFor([], new Set(['example-org/repo-z#99'])))
    expect(text()).toContain('Nothing to remove')
    expect(button(/^Remove/).disabled).toBe(true)
    click(button(/^Remove/))
    expect(enqueue).not.toHaveBeenCalled()
  })
})

describe('ten items or more', () => {
  const ten = items(10)

  it('keeps Confirm disabled until the exact lowercase word is typed', () => {
    show(propsFor(ten, keys(ten)))
    const input = host.querySelector('input') as HTMLInputElement
    expect(text()).toContain('Type delete to confirm')
    expect(button('Remove 10 items').disabled).toBe(true)
    typeInto(input, 'Delete')
    expect(button('Remove 10 items').disabled).toBe(true)
    typeInto(input, 'delete ')
    expect(button('Remove 10 items').disabled).toBe(true)
    click(button('Remove 10 items'))
    expect(enqueue).not.toHaveBeenCalled()
    typeInto(input, 'delete')
    expect(button('Remove 10 items').disabled).toBe(false)
    click(button('Remove 10 items'))
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(enqueue.mock.calls[0][0]).toHaveLength(10)
  })

  it('asks for no typing at nine', () => {
    const nine = items(9)
    show(propsFor(nine, keys(nine)))
    expect(host.querySelector('input')).toBeNull()
    expect(button('Remove 9 items').disabled).toBe(false)
  })
})

describe('focus starts on the safe choice', () => {
  it('starts focus on Cancel, or on the word field from ten items', () => {
    const few = items(3)
    show(propsFor(few, keys(few)))
    expect(document.activeElement).toBe(button('Cancel'))
    act(() => root.unmount())
    root = createRoot(host)
    const ten = items(10)
    show(propsFor(ten, keys(ten)))
    expect(document.activeElement).toBe(host.querySelector('input'))
  })
})

describe('a stale snapshot never deletes', () => {
  it('disables Confirm when a different item replaces one of the same count', () => {
    const all = items(4)
    show(propsFor(all, new Set([itemKey(all[0]), itemKey(all[1])])))
    expect(button('Remove 2 items').disabled).toBe(false)
    show(propsFor(all, new Set([itemKey(all[0]), itemKey(all[2])])))
    expect(text()).toContain('The selection changed. Go back and open Remove from project again.')
    expect(button(/^Remove/).disabled).toBe(true)
    click(button(/^Remove/))
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('shows the stale message as the one Banner and demotes the consequence to a plain note', () => {
    const all = items(4)
    show(propsFor(all, keys(all.slice(0, 2))))
    expect(nameOf(banners()[0])).toBe(STAY)
    show(propsFor(all, keys(all.slice(0, 3))))
    expect(banners()).toHaveLength(1)
    expect(nameOf(banners()[0])).toBe(
      'The selection changed. Go back and open Remove from project again.',
    )
    expect(banners()[0].getAttribute('data-variant')).toBe('warning')
    const notes = [...host.querySelectorAll('.rgp-step-note')].map((n) => n.textContent)
    expect(notes).toContain(`${STAY} ${LOST}`)
  })

  it('announces the stale Banner, which appears after the step opened, and leaves the warning at open unannounced', () => {
    const all = items(4)
    show(propsFor(all, keys(all.slice(0, 2))))
    expect(banners()).toHaveLength(1)
    expect(banners()[0].closest('[role="status"]')).toBeNull()
    show(propsFor(all, keys(all.slice(0, 3))))
    expect(banners()).toHaveLength(1)
    expect(banners()[0].closest('[role="status"]')).toBeTruthy()
  })

  it('disables Confirm when the selection grows or shrinks', () => {
    const all = items(4)
    show(propsFor(all, keys(all.slice(0, 2))))
    show(propsFor(all, keys(all.slice(0, 3))))
    expect(button(/^Remove/).disabled).toBe(true)
    show(propsFor(all, keys(all.slice(0, 1))))
    expect(button(/^Remove/).disabled).toBe(true)
  })

  it('disables Confirm when another project is open', () => {
    const all = items(2)
    show(propsFor(all, keys(all)))
    show(propsFor(all, keys(all), { projectId: 'PVT_2' }))
    expect(text()).toContain('The selection changed. Go back and open Remove from project again.')
    expect(button(/^Remove/).disabled).toBe(true)
  })

  it('still lets the user cancel out', () => {
    const all = items(4)
    show(propsFor(all, keys(all.slice(0, 2))))
    const props = propsFor(all, keys(all.slice(0, 3)))
    show(props)
    click(button('Cancel'))
    expect(props.goTo).toHaveBeenCalledWith({ kind: 'root' })
  })
})

describe('leaving the step', () => {
  it('goes back to the palette root on Cancel and on Escape', () => {
    const all = items(2)
    const props = propsFor(all, keys(all))
    show(props)
    click(button('Cancel'))
    expect(props.goTo).toHaveBeenLastCalledWith({ kind: 'root' })
    ;(props.goTo as ReturnType<typeof vi.fn>).mockClear()
    // Esc is the palette's, from any focus inside the step.
    act(() => root.render(createElement(Palette, props)))
    act(() => {
      host
        .querySelector('.rgp-delete button')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(props.goTo).toHaveBeenLastCalledWith({ kind: 'root' })
    expect(enqueue).not.toHaveBeenCalled()
  })
})

describe('the palette routes to it', () => {
  it('lists Delete as an action once something is selected, and not before', () => {
    const labels = (count: number) =>
      paletteRows([], '', [], count)
        .filter((r) => r.kind === 'action')
        .map((r) => (r.kind === 'action' ? r.action.label : ''))
    expect(labels(0)).not.toContain('Remove from project')
    expect(labels(1)).toContain('Remove from project')
    expect(labels(5)).toContain('Remove from project')
  })

  it('renders the delete step under a Delete heading', () => {
    const all = items(2)
    act(() => root.render(createElement(Palette, propsFor(all, keys(all)))))
    expect(host.querySelector('.rgp-palette-heading')?.textContent).toBe('Remove from project')
    expect(host.querySelector('.rgp-palette-delete')).not.toBeNull()
    expect(text()).toContain('Remove 2 items from this project?')
  })
})
