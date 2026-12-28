import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const enqueue = vi.hoisted(() => vi.fn())
vi.mock('@/lib/write-queue', async (original) => ({
  ...(await original<typeof import('@/lib/write-queue')>()),
  enqueueWrites: enqueue,
}))
const fetchOptions = vi.hoisted(() => vi.fn())
vi.mock('@/ui/field-editor', async (original) => ({
  ...(await original<typeof import('@/ui/field-editor')>()),
  fetchRepoOptions: fetchOptions,
}))

import {
  ADD_ASSIGNEES,
  type FieldOption,
  type ProjectItem,
  SET_ISSUE_ASSIGNEES,
  SET_PR_ASSIGNEES,
} from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { selection } from '@/lib/selection-store'
import { AssignBody } from '@/ui/assign-step'
import { ACTIONS, Palette, type PaletteProps, paletteRows } from '@/ui/palette'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const item = (n: number, patch: Partial<ProjectItem> = {}): ProjectItem => ({
  itemId: `PVTI_${n}`,
  contentId: `CONTENT_${n}`,
  number: n,
  title: `Example task ${n}`,
  typename: 'Issue',
  repo: 'example-org/example-repo',
  repoId: 'R_1',
  ...patch,
})
const items = (count: number) => Array.from({ length: count }, (_, i) => item(i + 1))
const keys = (list: readonly ProjectItem[]) => new Set(list.map(itemKey))
const person = (name: string): FieldOption => ({
  id: `U_${name}`,
  name,
  avatarUrl: `https://example.test/${name}.png`,
})
const PEOPLE = [person('ada'), person('bob'), person('cyd')]

const propsFor = (all: ProjectItem[], selected: Set<string>, over: Partial<PaletteProps> = {}) =>
  ({
    step: { kind: 'assign' },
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
let client: QueryClient

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  enqueue.mockReset()
  enqueue.mockReturnValue(true)
  fetchOptions.mockReset()
  fetchOptions.mockResolvedValue(PEOPLE)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

const tick = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
const mount = async (node: ReturnType<typeof createElement>) => {
  await act(async () => root.render(createElement(QueryClientProvider, { client }, node)))
  await tick()
}
const show = (props: PaletteProps) => mount(createElement(AssignBody, props))
const buttons = () => [...host.querySelectorAll('button')]
const button = (text: string | RegExp) =>
  buttons().find((b) =>
    typeof text === 'string' ? b.textContent === text : text.test(b.textContent ?? ''),
  )!
const click = (el: Element) => act(async () => (el as HTMLElement).click())
const rowOf = (name: string) =>
  [...host.querySelectorAll('.rgp-assign-row')].find((r) => r.textContent?.includes(name))!
const checkboxOf = (name: string) => rowOf(name).querySelector('input[type=checkbox]')!
const pick = (...names: string[]) =>
  names.reduce((p, n) => p.then(() => click(checkboxOf(n))), Promise.resolve())
const applyButton = () => button(/^Assign \d+ items?$/)
const rowNames = () =>
  [...host.querySelectorAll('.rgp-assign-row')].map(
    (r) => r.querySelector('.rgp-assign-name')?.textContent,
  )
const countOf = (name: string) => rowOf(name).querySelector('.rgp-assign-count')?.textContent
const queued = () =>
  enqueue.mock.calls[0][0] as { query: string; variables: { id: string; ids: string[] } }[]

describe('the Random assign palette row', () => {
  it('lists Random assign right after Reorder items, with an A hint', () => {
    const labels = ACTIONS.map((a) => a.label)
    expect(labels.indexOf('Share out between people')).toBe(labels.indexOf('Move items') + 1)
    expect(ACTIONS.find((a) => a.kind === 'assign')).toMatchObject({ kbd: 'A' })
  })

  it('opens a step headed "Random assign" once, with the body not repeating it', async () => {
    const all = items(2)
    await mount(createElement(Palette, propsFor(all, keys(all))))
    expect(host.querySelector('.rgp-palette-heading')?.textContent).toBe('Share out between people')
    expect(host.querySelector('.rgp-palette-assign .rgp-assign')).not.toBeNull()
    expect(host.textContent?.match(/Share out between people/g)).toHaveLength(1)
  })

  it('lists rename, reorder, random assign, transfer, export and delete, plus duplicate for one item only', () => {
    const labelsAt = (n: number) =>
      paletteRows([], '', [], n).flatMap((r) => (r.kind === 'action' ? [r.action.label] : []))
    const secondary = [
      'Rename titles',
      'Move items',
      'Share out between people',
      'Transfer issues',
      'Export CSV',
      'Remove from project',
    ]
    expect(labelsAt(1)).toEqual(expect.arrayContaining([...secondary, 'Duplicate with links']))
    expect(labelsAt(2)).toEqual(expect.arrayContaining(secondary))
    expect(labelsAt(2)).not.toContain('Duplicate with links')
    expect(labelsAt(1)).toContain('Share out between people')
    expect(labelsAt(0)).not.toContain('Share out between people')
  })
})

describe('AssignBody: picking people', () => {
  it("lists the repository's people with avatars and puts the picked ones first", async () => {
    const all = items(3)
    await show(propsFor(all, keys(all)))
    expect(fetchOptions).toHaveBeenCalledWith('RGP_ASSIGNEES', 'example-org', 'example-repo', '')
    expect(rowNames()).toEqual(['ada', 'bob', 'cyd'])
    expect(rowOf('ada').querySelector('img')?.getAttribute('src')).toBe(
      'https://example.test/ada.png',
    )

    await pick('cyd')
    expect(rowNames()).toEqual(['cyd', 'ada', 'bob'])
    expect((checkboxOf('cyd') as HTMLInputElement).checked).toBe(true)
  })

  it('searches the repository as you type, and keeps the picked people when the list changes', async () => {
    const all = items(3)
    await show(propsFor(all, keys(all)))
    await pick('ada')
    fetchOptions.mockResolvedValue([person('bob')])
    const box = host.querySelector('input[type=text], input:not([type])') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'bo')
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await tick()
    expect(fetchOptions).toHaveBeenLastCalledWith(
      'RGP_ASSIGNEES',
      'example-org',
      'example-repo',
      'bo',
    )
    expect(rowNames()).toEqual(['ada', 'bob'])
  })

  it('labels Apply "Assign N items" and disables it until somebody is picked', async () => {
    const all = items(3)
    await show(propsFor(all, keys(all)))
    expect(applyButton().textContent).toBe('Assign 3 items')
    expect(applyButton().disabled).toBe(true)
    await pick('ada')
    expect(applyButton().textContent).toBe('Assign 3 items')
    await pick('bob')
    expect(applyButton().textContent).toBe('Assign 3 items')
    expect(applyButton().disabled).toBe(false)
  })

  it('does not open a second heading: the palette already names the step', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    expect(host.querySelector('.rgp-step-title')?.textContent).not.toMatch(/^Random assign/)
  })

  it('refuses a selection that spans two repositories, with the shared per-repository warning', async () => {
    const all = [item(1), item(2, { repo: 'example-org/other-repo', repoId: 'R_2' })]
    await show(propsFor(all, keys(all)))
    expect(host.textContent).toContain(
      'To change Assignees, select items from one repository. These come from 2 repositories.',
    )
    expect(host.querySelector('.rgp-assign-row')).toBeNull()
    expect(fetchOptions).not.toHaveBeenCalled()
    expect(applyButton().disabled).toBe(true)
  })
})

describe('AssignBody: the preview', () => {
  it('lists each picked person with how many items they get, before anything is written', async () => {
    const all = items(5)
    await show(propsFor(all, keys(all)))
    await pick('ada', 'bob')
    const counts = [countOf('ada'), countOf('bob')].map((c) => Number(c?.match(/\d+/)?.[0]))
    expect(counts.reduce((a, b) => a + b, 0)).toBe(5)
    expect(Math.abs(counts[0] - counts[1])).toBeLessThanOrEqual(1)
    expect(countOf('cyd')).toBeUndefined()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('re-rolls on Shuffle, and Shuffle is disabled for round-robin', async () => {
    const all = items(4)
    const dice = vi.spyOn(Math, 'random')
    dice.mockReturnValue(0)
    await show(propsFor(all, keys(all)))
    await click(host.querySelector('summary')!)
    await click(host.querySelector('input[type=radio][value=random]')!)
    await pick('ada', 'bob')
    expect(countOf('ada')).toBe('4 items')
    expect(countOf('bob')).toBe('0 items')

    dice.mockReturnValue(0.99)
    await click(button('Shuffle'))
    expect(countOf('ada')).toBe('0 items')
    expect(countOf('bob')).toBe('4 items')

    await click(host.querySelector('input[type=radio][value=round-robin]')!)
    expect(button('Shuffle').disabled).toBe(true)
    expect(countOf('ada')).toBe('2 items')
    expect(countOf('bob')).toBe('2 items')
  })

  it('offers Even, Random and Take turns in a collapsed section, Even first, each with a help line', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    const details = host.querySelector('details')!
    expect(details.hasAttribute('open')).toBe(false)
    expect(details.querySelector('summary')?.textContent).toBe('How to share: Even')
    const radios = [...details.querySelectorAll('input[type=radio]')] as HTMLInputElement[]
    expect(radios.map((r) => r.value)).toEqual(['balanced', 'random', 'round-robin'])
    expect(radios.map((r) => r.checked)).toEqual([true, false, false])
    expect(details.textContent).toContain('Everyone gets the same number')
    expect(details.textContent).toContain('Anyone, picked by chance')
    expect(details.textContent).toContain('One after another, in order')

    await click(radios[1])
    expect(host.querySelector('summary')?.textContent).toBe('How to share: Random')
  })
})

describe('AssignBody: Apply', () => {
  it('sends exactly the previewed map, not a fresh roll', async () => {
    const all = items(3)
    const selected = keys(all)
    const dice = vi.spyOn(Math, 'random')
    dice.mockReturnValue(0)
    const props = propsFor(all, selected)
    await show(props)
    await click(host.querySelector('summary')!)
    await click(host.querySelector('input[type=radio][value=random]')!)
    await pick('ada', 'bob')
    expect([countOf('ada'), countOf('bob')]).toEqual(['3 items', '0 items'])

    dice.mockReturnValue(0.99)
    await click(button('Shuffle'))
    expect([countOf('ada'), countOf('bob')]).toEqual(['0 items', '3 items'])

    // Anything that rolled again now would land the items on ada.
    dice.mockReturnValue(0)
    await click(applyButton())
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(queued().map((t) => [t.variables.id, t.variables.ids])).toEqual([
      ['CONTENT_1', ['U_bob']],
      ['CONTENT_2', ['U_bob']],
      ['CONTENT_3', ['U_bob']],
    ])
  })

  it('replaces the assignees by default, on the issue or pull request mutation, as "Clearing and reassigning"', async () => {
    const all = [item(1), item(2, { typename: 'PullRequest' })]
    await show(propsFor(all, keys(all)))
    await pick('ada')
    await click(applyButton())
    const queryOf = Object.fromEntries(queued().map((t) => [t.variables.id, t.query]))
    expect(queryOf).toEqual({ CONTENT_1: SET_ISSUE_ASSIGNEES, CONTENT_2: SET_PR_ASSIGNEES })
    expect(enqueue.mock.calls[0][1]).toEqual({
      title: 'Random assign',
      verb: 'Clearing and reassigning',
      exclusive: true,
    })
  })

  it('adds to the existing assignees when "Keep current assignees" is ticked, as "Assigning"', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    await pick('ada')
    const keep = [...host.querySelectorAll('label')].find(
      (l) => l.textContent === 'Keep current assignees',
    )
    await click(keep!.parentElement!.querySelector('input[type=checkbox]')!)
    await click(applyButton())
    expect(queued().map((t) => t.query)).toEqual([ADD_ASSIGNEES, ADD_ASSIGNEES])
    expect(enqueue.mock.calls[0][1]).toEqual({
      title: 'Random assign',
      verb: 'Assigning',
      exclusive: true,
    })
  })

  it('closes the palette and keeps the selection', async () => {
    const all = items(2)
    const props = propsFor(all, keys(all))
    selection.setMany([...keys(all)], true)
    await show(props)
    await pick('ada')
    await click(applyButton())
    expect(props.close).toHaveBeenCalledTimes(1)
    expect(selection.snapshot().size).toBe(2)
    selection.clear()
  })

  it('says a run is already going, and stays open, when the queue refuses', async () => {
    enqueue.mockReturnValue(false)
    const all = items(2)
    const props = propsFor(all, keys(all))
    await show(props)
    await pick('ada')
    await click(applyButton())
    expect(props.setBusy).toHaveBeenCalledWith(true)
    expect(props.close).not.toHaveBeenCalled()
  })

  it('is disabled while there is no project id', async () => {
    const all = items(3)
    await show(propsFor(all, keys(all), { projectId: undefined }))
    await pick('ada')
    expect(applyButton().disabled).toBe(true)
    await click(applyButton())
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('is disabled once the selection changes after the preview, so it cannot widen or swap the write', async () => {
    const all = items(3)
    await show(propsFor(all, keys(all)))
    await pick('ada')
    expect(applyButton().disabled).toBe(false)
    await show(propsFor(all, keys(all.slice(0, 2))))
    expect(host.textContent).toContain('The selection changed')
    const staleNote = [...host.querySelectorAll('.rgp-step-note')].find((n) =>
      n.textContent?.startsWith('The selection changed'),
    )
    expect(staleNote).toBeTruthy()
    expect(staleNote!.closest('[role="status"]')).toBeTruthy()
    expect(host.querySelectorAll('section')).toHaveLength(0)
    expect(applyButton().disabled).toBe(true)
    await click(applyButton())
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('Cancel goes back to the palette root', async () => {
    const all = items(2)
    const props = propsFor(all, keys(all))
    await show(props)
    await click(button('Cancel'))
    expect(props.goTo).toHaveBeenCalledWith({ kind: 'root' })
  })
})

describe('AssignBody: the states that are not a plain list', () => {
  it('says no repository instead of spinning when no selected item is loaded', async () => {
    await show(propsFor([], keys(items(2))))
    expect(host.textContent).not.toContain('Draft items have no repository')
    expect(host.textContent).not.toContain('No repository in this selection.')
    expect(host.textContent).toContain('2 selected items not loaded yet; they are skipped.')
    expect(host.textContent).not.toContain('Loading people')
    expect(host.querySelector('input[aria-label="Filter assignees"]')).toBeNull()
    expect(fetchOptions).not.toHaveBeenCalled()
    expect(applyButton().disabled).toBe(true)
  })

  it('does not call a selection that is still loading a draft when the project is not loaded', async () => {
    await show(propsFor([], keys(items(2)), { projectId: undefined }))
    expect(host.textContent).not.toContain('Draft items have no repository')
    expect(host.textContent).toContain('2 selected items not loaded yet; they are skipped.')
  })

  it('gives the neutral sentence when nothing is selected', async () => {
    await show(propsFor([], new Set()))
    expect(host.textContent).toContain('No repository in this selection.')
    expect(host.textContent).not.toContain('Draft items have no repository')
  })

  it('keeps the picked people and their counts on screen when a later search fails', async () => {
    const all = items(3)
    await show(propsFor(all, keys(all)))
    await pick('ada')
    fetchOptions.mockRejectedValue(new Error('boom'))
    const box = host.querySelector('input[type=text], input:not([type])') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'zz')
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await tick()
    expect(host.textContent).toContain("Could not load the repository's people.")
    const banners = host.querySelectorAll('section')
    expect(banners).toHaveLength(1)
    expect(banners[0].getAttribute('data-variant')).toBe('critical')
    expect(banners[0].closest('[role="alert"]')).not.toBeNull()
    expect(rowNames()).toEqual(['ada'])
    expect(countOf('ada')).toBe('3 items')
    expect(applyButton().disabled).toBe(false)
  })
})
