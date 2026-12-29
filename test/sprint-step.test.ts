import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const fetchSprint = vi.hoisted(() => vi.fn())
vi.mock('@/lib/github', async (original) => ({
  ...(await original<typeof import('@/lib/github')>()),
  fetchSprintData: fetchSprint,
}))
const executeMutation = vi.hoisted(() => vi.fn())
vi.mock('@/lib/query-client', async (original) => ({
  ...(await original<typeof import('@/lib/query-client')>()),
  executeGithubMutation: executeMutation,
}))
const enqueue = vi.hoisted(() => vi.fn())
vi.mock('@/lib/write-queue', async (original) => {
  const real = await original<typeof import('@/lib/write-queue')>()
  enqueue.mockImplementation(real.enqueueWrites)
  return { ...real, enqueueWrites: enqueue }
})

import type { Iteration, ProjectField, SprintItem, SprintValue } from '@/lib/github'
import { fmt, fmtRange, SPRINT_RUN } from '@/lib/sprint-plan'
import { type SprintSettings, sprintSettingsStorage, v1SprintSettingsStorage } from '@/lib/storage'
import { cancelQueue, enqueueWrites } from '@/lib/write-queue'
import { QueueToast } from '@/ui/queue-toast'
import { palette } from '@/lib/palette-store'
import { sweepSlots } from '@/lib/slots'
import { SprintBody, syncSprintButton } from '@/ui/sprint-step'
import { ACTIONS, Palette, type PaletteProps, paletteRows } from '@/ui/palette'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const setUrl = (url: string) =>
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url)

const option = (id: string, name: string) => ({ id, name })
const FIELDS: ProjectField[] = [
  {
    id: 'F_sprint',
    name: 'Sprint',
    dataType: 'ITERATION',
    options: [option('ITER_15', 'Sprint 15'), option('ITER_16', 'Sprint 16')],
  },
  {
    id: 'F_status',
    name: 'Status',
    dataType: 'SINGLE_SELECT',
    options: [option('O_todo', 'Todo'), option('O_doing', 'Doing'), option('O_done', 'Done')],
  },
  { id: 'F_note', name: 'Notes', dataType: 'TEXT', options: [] },
  { id: 'F_pts', name: 'Estimate', dataType: 'NUMBER', options: [] },
  { id: 'F_title', name: 'Title', dataType: 'TITLE', options: [] },
]

const SETTINGS: SprintSettings = {
  sprintFieldId: 'F_sprint',
  sprintFieldName: 'Sprint',
  doneFieldId: 'F_status',
  doneFieldName: 'Status',
  doneFieldType: 'SINGLE_SELECT',
  doneOptionId: 'O_done',
  doneOptionName: 'Done',
}

const iter = (id: string, title: string, startDate: string, duration = 14): Iteration => ({
  id,
  title,
  startDate,
  duration,
})
const SPRINT_14 = iter('ITER_14', 'Sprint 14', '2026-11-09')
const SPRINT_15 = iter('ITER_15', 'Sprint 15', '2026-12-21')
const SPRINT_16 = iter('ITER_16', 'Sprint 16', '2027-01-04')
const SPRINT_17 = iter('ITER_17', 'Sprint 17', '2027-01-18')

const item = (
  id: string,
  values: Record<string, SprintValue>,
  title = `Task ${id}`,
): SprintItem => ({
  id,
  title,
  values,
})
const inSprint = (id: string) => ({ F_sprint: { iterationId: id } })
const status = (optionId: string) => ({ F_status: { optionId } })

const data = (items: SprintItem[], over: Record<string, unknown> = {}) => ({
  iterations: [SPRINT_15, SPRINT_16, SPRINT_17],
  completedIterations: [SPRINT_14],
  items,
  ...over,
})

const NOW = new Date('2026-12-25T10:00:00Z')

const propsFor = (over: Partial<PaletteProps> = {}) =>
  ({
    step: { kind: 'sprint' },
    setStep: vi.fn(),
    query: '',
    setQuery: vi.fn(),
    fields: FIELDS,
    fieldsTruncated: false,
    items: [],
    projectId: 'PVT_1',
    selected: new Set<string>(),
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

beforeEach(async () => {
  setUrl('https://github.com/orgs/example-org/projects/1')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  fetchSprint.mockReset()
  fetchSprint.mockResolvedValue(data([]))
  enqueue.mockClear()
  executeMutation.mockReset()
  // A write that never answers keeps a run live, which is the state a second start is refused in.
  executeMutation.mockImplementation(() => new Promise(() => {}))
  palette.set(null)
  await sprintSettingsStorage.setValue({})
  await v1SprintSettingsStorage.setValue({})
})

afterEach(() => {
  act(() => {
    cancelQueue()
    root.unmount()
  })
  host.remove()
  vi.useRealTimers()
})

const tick = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
const mount = async (node: ReturnType<typeof createElement>) => {
  await act(async () => root.render(createElement(QueryClientProvider, { client }, node)))
  await tick()
  await tick()
}
const show = (props = propsFor()) => mount(createElement(SprintBody, props))
/** A step opened anew: the old one is unmounted first, so it keeps no state of the last. */
const fresh = async (props = propsFor()) => {
  await act(async () => root.render(createElement('div')))
  client.clear()
  await show(props)
}
const text = () => host.textContent ?? ''
const buttons = () => [...host.querySelectorAll('button')]
const button = (name: string | RegExp) =>
  buttons().find((b) =>
    typeof name === 'string' ? b.textContent === name : name.test(b.textContent ?? ''),
  )!
const click = async (el: Element | undefined) => {
  await act(async () => (el as HTMLElement).click())
  await tick()
}
const change = async (el: Element | undefined, value: string) => {
  await act(async () => {
    const proto =
      el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el!.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    )
  })
}
/** The control inside the form group whose label reads `name`. */
const control = (name: string | RegExp) => {
  const label = [...host.querySelectorAll('label, span')].find((l) =>
    typeof name === 'string' ? l.textContent?.startsWith(name) : name.test(l.textContent ?? ''),
  )
  return label?.parentElement?.querySelector('select, input:not([type=radio])') ?? undefined
}
const radio = (name: string) =>
  [...host.querySelectorAll('label')]
    .find((l) => l.textContent === name)
    ?.parentElement?.querySelector('input[type=radio]') ?? undefined
const byLabel = (label: string) => host.querySelector(`[aria-label="${label}"]`) ?? undefined
const optionTexts = (select: Element | undefined) =>
  [...(select?.querySelectorAll('option') ?? [])].map((o) => o.textContent)
const saved = async () => (await sprintSettingsStorage.getValue()).PVT_1

const seed = (settings: SprintSettings = SETTINGS) =>
  sprintSettingsStorage.setValue({ PVT_1: settings })

describe('the Sprint palette row', () => {
  it('is listed with nothing selected, and with items selected', () => {
    const at = (n: number) =>
      paletteRows([], '', [], n).flatMap((r) => (r.kind === 'action' ? [r.action.label] : []))
    expect(at(0)).toContain('Sprint')
    expect(at(3)).toContain('Sprint')
    expect(ACTIONS.find((a) => a.kind === 'sprint')).toMatchObject({ min: 0, label: 'Sprint' })
  })

  it('opens a step headed "Sprint" once, with the body not repeating it', async () => {
    await mount(createElement(Palette, propsFor()))
    expect(host.querySelector('.rgp-palette-heading')?.textContent).toBe('Sprint')
    expect(host.querySelector('.rgp-palette-sprint .rgp-sprint')).not.toBeNull()
    expect(text().match(/Sprint tracking/g)).toHaveLength(1)
  })

  it('hosts Settings and End Sprint as views of one step, and Escape steps back one view at a time', async () => {
    await seed()
    const props = propsFor()
    await mount(createElement(Palette, props))
    const escape = async () => {
      await act(async () => {
        host
          .querySelector('.rgp-sprint')!
          .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      await tick()
    }

    // The palette heading names the step in every view; no view opens a second title under it.
    const heading = () => host.querySelector('.rgp-palette-heading')?.textContent
    await click(button('Settings'))
    expect(heading()).toBe('Sprint')
    expect(text()).toContain('Sprint field')
    expect(host.querySelector('.rgp-step-title')).toBeNull()
    await escape()
    expect(text()).not.toContain('Sprint field')

    await click(button('End sprint'))
    expect(heading()).toBe('Sprint')
    expect(button('Cancel')).toBeDefined()
    expect(host.querySelector('.rgp-step-title')).toBeNull()
    await escape()
    expect(button('Cancel')).toBeUndefined()
    expect(props.goTo).not.toHaveBeenCalled()

    // From the progress view, Escape leaves the step, as the palette's own back arrow does.
    await escape()
    expect(props.goTo).toHaveBeenCalledTimes(1)
    expect(props.goTo).toHaveBeenLastCalledWith({ kind: 'root' })
    await click(host.querySelector('.rgp-palette-back') ?? undefined)
    expect(props.goTo).toHaveBeenCalledTimes(2)
  })
})

describe('a project with no saved settings', () => {
  it("says tracking isn't set up, with a Set up sprint button that opens the settings form", async () => {
    await show()
    expect(text()).toContain("Sprint tracking isn't set up for this project yet")
    expect(fetchSprint).not.toHaveBeenCalled()
    await click(button('Set up sprint'))
    expect(text()).toContain('Sprint field')
  })

  it('waits for the project to load instead of offering setup', async () => {
    await show(propsFor({ projectId: undefined, fields: [] }))
    expect(text()).toContain('Still loading the project…')
    expect(text()).not.toContain('Set up sprint')
  })

  it("reads another project's saved settings as not set up", async () => {
    await sprintSettingsStorage.setValue({ PVT_2: SETTINGS })
    await show()
    expect(text()).toContain("Sprint tracking isn't set up")
  })
})

describe('the settings form', () => {
  const open = async () => {
    await show()
    await click(button('Set up sprint'))
  }
  const saveButton = () => button('Save') as HTMLButtonElement

  it('offers the iteration fields, captioned with their upcoming iterations, and says so when there is none', async () => {
    await open()
    const select = control('Sprint field')
    expect(optionTexts(select)).toEqual(['Select a field…', 'Sprint'])
    await change(select, 'F_sprint')
    expect(text()).toContain('2 upcoming iterations')

    await fresh(propsFor({ fields: FIELDS.filter((f) => f.dataType !== 'ITERATION') }))
    await click(button('Set up sprint'))
    expect(text()).toContain('Add an iteration field to this project to use sprints.')
  })

  it('offers single-select and text fields for the done condition, with their type', async () => {
    await open()
    expect(optionTexts(control('Field that marks an item done'))).toEqual([
      'Select a field…',
      'Status (Single select)',
      'Notes (Text)',
    ])
  })

  it('lists the done field options as a radio list, and a text field takes a typed value', async () => {
    await open()
    await change(control('Field that marks an item done'), 'F_status')
    expect(['Todo', 'Doing', 'Done'].map((n) => radio(n) !== undefined)).toEqual([true, true, true])
    await change(control('Field that marks an item done'), 'F_note')
    expect(radio('Todo')).toBeUndefined()
    expect(control('Done value')).toBeDefined()
    // Not started is a status, so only a single-select done field has one.
    expect(control('Count everything as done except')).toBeUndefined()
  })

  it('keeps Save enabled, shows inline validation and focuses the first missing field on submit', async () => {
    await open()
    expect(saveButton().disabled).toBe(false)

    await click(saveButton())
    expect(await saved()).toBeUndefined()
    expect(text()).toContain('Select a sprint field.')
    expect(document.activeElement).toBe(control('Sprint field'))

    await change(control('Sprint field'), 'F_sprint')
    await click(saveButton())
    expect(await saved()).toBeUndefined()
    expect(text()).toContain('Select a done field.')
    expect(document.activeElement).toBe(control('Field that marks an item done'))

    await change(control('Field that marks an item done'), 'F_status')
    await click(saveButton())
    expect(await saved()).toBeUndefined()
    expect(text()).toContain('Choose a done option.')
    expect(document.activeElement).toBe(radio('Todo'))

    await click(radio('Done'))
    await click(button('Add a rule'))
    await click(saveButton())
    expect(await saved()).toBeUndefined()
    expect(text()).toContain('Complete or remove every rule.')
    expect(document.activeElement).toBe(byLabel('Exclusion field'))

    await change(byLabel('Exclusion field'), 'F_status')
    await click(saveButton())
    expect(await saved()).toBeUndefined()
    expect(document.activeElement).toBe(byLabel('Exclusion option'))

    await change(byLabel('Exclusion option'), 'O_doing')
    await click(saveButton())
    expect(await saved()).toMatchObject({ sprintFieldId: 'F_sprint', doneOptionId: 'O_done' })
  })

  it('validates when the saved done option is no longer one of the field options', async () => {
    await seed({ ...SETTINGS, doneOptionId: 'O_deleted', doneOptionName: 'Gone' })
    await show()
    await click(button('Settings'))
    expect(radio('Done') && (radio('Done') as HTMLInputElement).checked).toBe(false)
    expect(saveButton().disabled).toBe(false)
    await click(saveButton())
    expect(text()).toContain('Choose a done option.')
    await click(radio('Done'))
    await click(saveButton())
    expect((await saved()).doneOptionId).toBe('O_done')
  })

  it('validates when a single-select rule names an option that was deleted, even if Advanced is collapsed', async () => {
    await seed({
      ...SETTINGS,
      excludeConditions: [
        {
          fieldId: 'F_status',
          fieldName: 'Status',
          fieldType: 'SINGLE_SELECT',
          optionId: 'O_deleted',
          optionName: 'Gone',
        },
      ],
    })
    await show()
    await click(button('Settings'))
    const advanced = host.querySelector('details.rgp-sprint-advanced') as HTMLDetailsElement
    await act(async () => {
      advanced.open = false
      advanced.dispatchEvent(new Event('toggle'))
    })
    expect(saveButton().disabled).toBe(false)
    await click(saveButton())
    expect(advanced.open).toBe(true)
    expect(text()).toContain('Complete or remove every rule.')
    expect(document.activeElement).toBe(byLabel('Exclusion option'))
    await change(byLabel('Exclusion option'), 'O_doing')
    await click(saveButton())
    expect((await saved()).excludeConditions).toHaveLength(1)
  })

  it('saves a text exclusion trimmed, so a trailing space cannot stop it matching', async () => {
    await seed()
    await show()
    await click(button('Settings'))
    await click(button('Add a rule'))
    await change(byLabel('Exclusion field'), 'F_note')
    await change(byLabel('Exclusion text'), ' blocked ')
    await click(saveButton())
    expect((await saved()).excludeConditions).toEqual([
      expect.objectContaining({ fieldId: 'F_note', fieldType: 'TEXT', optionName: 'blocked' }),
    ])
  })

  it('needs the done text for a text field', async () => {
    await open()
    await change(control('Sprint field'), 'F_sprint')
    await change(control('Field that marks an item done'), 'F_note')
    await click(saveButton())
    expect(await saved()).toBeUndefined()
    expect(text()).toContain('Enter a done value.')
    expect(document.activeElement).toBe(control('Done value'))
    await change(control('Done value'), '  Shipped ')
    await click(saveButton())
    expect((await saved()).doneOptionName).toBe('Shipped')
  })

  it('saves per project by node id, fills the form again when reopened, and is empty on another project', async () => {
    await open()
    expect(saveButton().disabled).toBe(false)
    await change(control('Sprint field'), 'F_sprint')
    await change(control('Field that marks an item done'), 'F_status')
    await click(radio('Done'))
    await click(saveButton())
    expect(await saved()).toMatchObject({
      sprintFieldId: 'F_sprint',
      sprintFieldName: 'Sprint',
      doneFieldId: 'F_status',
      doneFieldName: 'Status',
      doneFieldType: 'SINGLE_SELECT',
      doneOptionId: 'O_done',
      doneOptionName: 'Done',
    })
    expect(Object.keys(await sprintSettingsStorage.getValue())).toEqual(['PVT_1'])

    await click(button('Settings'))
    expect((control('Sprint field') as HTMLSelectElement).value).toBe('F_sprint')
    expect((control('Field that marks an item done') as HTMLSelectElement).value).toBe('F_status')
    expect((radio('Done') as HTMLInputElement).checked).toBe(true)
    expect(saveButton().disabled).toBe(false)

    await fresh(propsFor({ projectId: 'PVT_2' }))
    expect(text()).toContain("Sprint tracking isn't set up")
  })

  it('saves a text done condition trimmed, with no option id', async () => {
    await open()
    await change(control('Sprint field'), 'F_sprint')
    await change(control('Field that marks an item done'), 'F_note')
    await change(control('Done value'), '  Shipped ')
    await click(saveButton())
    expect(await saved()).toMatchObject({
      doneFieldType: 'TEXT',
      doneOptionId: '',
      doneOptionName: 'Shipped',
    })
  })

  it('goes on to the sprint once saved', async () => {
    await open()
    await change(control('Sprint field'), 'F_sprint')
    await change(control('Field that marks an item done'), 'F_status')
    await click(radio('Done'))
    await click(saveButton())
    expect(fetchSprint).toHaveBeenCalledWith('PVT_1', 'F_sprint')
    expect(text()).not.toContain('Save')
  })

  describe('the advanced section', () => {
    const advancedOf = () => host.querySelector('details.rgp-sprint-advanced') as HTMLDetailsElement
    const hint = () => host.querySelector('.rgp-sprint-hint')?.textContent

    it('is closed, with no summary, when nothing advanced is saved', async () => {
      await seed()
      await show()
      await click(button('Settings'))
      expect(advancedOf().open).toBe(false)
      expect(hint()).toBeUndefined()
    })

    it('opens by default when an advanced option is saved, and summarises them while collapsed', async () => {
      await seed({
        ...SETTINGS,
        notStartedOptionId: 'O_todo',
        notStartedOptionName: 'Todo',
        pointsFieldId: 'F_pts',
        pointsFieldName: 'Estimate',
        excludeConditions: [
          {
            fieldId: 'F_status',
            fieldName: 'Status',
            fieldType: 'SINGLE_SELECT',
            optionId: 'O_doing',
            optionName: 'Doing',
          },
        ],
      })
      await show()
      await click(button('Settings'))
      expect(advancedOf().open).toBe(true)
      expect(hint()).toBeUndefined()

      await act(async () => {
        advancedOf().open = false
        advancedOf().dispatchEvent(new Event('toggle'))
      })
      expect(hint()).toBe('Not started: Todo · 1 exclusion · Estimate')
    })

    it('offers only number fields for points, and not the done option as Not started', async () => {
      await seed()
      await show()
      await click(button('Settings'))
      expect(optionTexts(control('Points field'))).toEqual(['None', 'Estimate'])
      expect(optionTexts(control('Count everything as done except'))).toEqual([
        'None (only count the done value)',
        'Todo',
        'Doing',
      ])
    })

    it('saves the advanced options with their names', async () => {
      await seed()
      await show()
      await click(button('Settings'))
      await change(control('Count everything as done except'), 'O_todo')
      await change(control('Points field'), 'F_pts')
      await click(button('Save'))
      expect(await saved()).toMatchObject({
        notStartedOptionId: 'O_todo',
        notStartedOptionName: 'Todo',
        pointsFieldId: 'F_pts',
        pointsFieldName: 'Estimate',
      })
    })
  })
})

describe('upgrading from v1', () => {
  const legacy = { ...SETTINGS, doneFieldName: 'Legacy' }

  it("uses v1's entry when its sprint field is a field of this project", async () => {
    await v1SprintSettingsStorage.setValue({ 'org-project-1': legacy })
    fetchSprint.mockResolvedValue(data([item('a', inSprint('ITER_15'))]))
    await show()
    expect(fetchSprint).toHaveBeenCalledWith('PVT_1', 'F_sprint')
    expect(text()).not.toContain("isn't set up")
  })

  it("ignores v1's entry when its field is not in this project", async () => {
    await v1SprintSettingsStorage.setValue({
      'org-project-1': { ...legacy, sprintFieldId: 'F_elsewhere' },
    })
    await show()
    expect(text()).toContain("Sprint tracking isn't set up")
    expect(fetchSprint).not.toHaveBeenCalled()
  })

  it("lets this project's own settings win", async () => {
    // Done means Doing in v1's entry and Done in this project's own: the counts tell them apart.
    await v1SprintSettingsStorage.setValue({
      'org-project-1': { ...legacy, doneOptionId: 'O_doing' },
    })
    await seed()
    fetchSprint.mockResolvedValue(
      data([
        item('a', { ...inSprint('ITER_15'), ...status('O_done') }),
        item('b', { ...inSprint('ITER_15'), ...status('O_doing') }),
        item('c', { ...inSprint('ITER_15'), ...status('O_done') }),
      ]),
    )
    await show()
    expect(host.querySelector('.rgp-sprint-metric-count')?.textContent).toBe('2 of 3 (67%)')
  })

  it("never writes v1's table", async () => {
    const before = { 'org-project-1': legacy }
    await v1SprintSettingsStorage.setValue(before)
    await show()
    await click(button('Settings'))
    await click(button('Save'))
    expect(await v1SprintSettingsStorage.getValue()).toEqual(before)
    expect(await saved()).toMatchObject({ sprintFieldId: 'F_sprint' })
  })
})

describe('the progress view', () => {
  const rows = [
    item('a', { ...inSprint('ITER_15'), ...status('O_done'), F_pts: { number: 3 } }),
    item('b', { ...inSprint('ITER_15'), ...status('O_doing'), F_pts: { number: 5 } }),
    item('c', { ...inSprint('ITER_15'), ...status('O_done') }),
    item('d', { ...inSprint('ITER_14'), ...status('O_doing'), F_pts: { number: 99 } }),
  ]
  const metric = (label: string) =>
    [...host.querySelectorAll('.rgp-sprint-metric')]
      .find((m) => m.querySelector('.rgp-sprint-metric-label')?.textContent === label)
      ?.querySelector('.rgp-sprint-metric-count')?.textContent

  beforeEach(async () => {
    await seed()
    fetchSprint.mockResolvedValue(data(rows))
  })

  it('heads it with the title, the dates and a days-left badge: attention at 3 days, danger at 1', async () => {
    const days = () => host.querySelector('.rgp-sprint-days')
    await show()
    expect(text()).toContain('Sprint 15')
    // The last day shown is the inclusive one, Jan 3, though the end date is Jan 4.
    expect(text()).toContain(`${fmt('2026-12-21')} – ${fmt('2027-01-03')}`)
    expect(days()?.textContent).toBe('10 days left')
    expect(days()?.getAttribute('data-tone')).toBe('neutral')

    vi.setSystemTime(new Date('2027-01-01T10:00:00Z'))
    await fresh()
    expect(days()?.textContent).toBe('3 days left')
    expect(days()?.getAttribute('data-tone')).toBe('attention')

    vi.setSystemTime(new Date('2027-01-03T10:00:00Z'))
    await fresh()
    expect(days()?.textContent).toBe('1 day left')
    expect(days()?.getAttribute('data-tone')).toBe('danger')
  })

  it('reads once when it opens, and not again when the tab regains focus', async () => {
    await show()
    expect(fetchSprint).toHaveBeenCalledTimes(1)
    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'))
      window.dispatchEvent(new Event('online'))
    })
    await tick()
    expect(fetchSprint).toHaveBeenCalledTimes(1)
  })

  it('spins while it reads, then shows done over total with a rounded percentage, and warns when the read fails', async () => {
    let release!: (v: unknown) => void
    fetchSprint.mockReturnValue(new Promise((resolve) => (release = resolve)))
    await show()
    expect(host.querySelector('.rgp-sprint-metric')).toBeNull()
    expect(text()).toContain('Reading')
    await act(async () => release(data(rows)))
    await tick()
    expect(metric('Issues')).toBe('2 of 3 (67%)')

    fetchSprint.mockRejectedValue(new Error('boom'))
    await fresh()
    expect(host.querySelector('section[data-variant="warning"]')?.textContent).toContain(
      'Could not load sprint progress',
    )
    expect(button('Settings')).toBeDefined()
    expect(button('End sprint')).toBeUndefined()
  })

  it('has no points bar without a points field, and one labelled with its name with it', async () => {
    await show()
    expect(metric('Estimate')).toBeUndefined()
    await seed({ ...SETTINGS, pointsFieldId: 'F_pts', pointsFieldName: 'Estimate' })
    await fresh()
    expect(metric('Estimate')).toBe('3 of 8 (38%)')
  })

  it('names the sprint field and says there is no active sprint, with the next one when there is', async () => {
    fetchSprint.mockResolvedValue(
      data([], { iterations: [SPRINT_16, SPRINT_17], completedIterations: [SPRINT_14] }),
    )
    await seed({ ...SETTINGS, sprintFieldName: 'Planning' })
    await show()
    expect(host.querySelector('.rgp-sprint-name')?.textContent).toBe('Planning')
    expect(text()).toContain('No active sprint')
    expect(text()).toContain(`Next: Sprint 16 — starts ${fmt('2027-01-04')}`)
    expect(button('End sprint')).toBeUndefined()
  })

  it('says only "No active sprint" when nothing is upcoming, even with open items in a completed one', async () => {
    fetchSprint.mockResolvedValue(
      data([item('old', { ...inSprint('ITER_14'), ...status('O_doing') })], {
        iterations: [],
        completedIterations: [SPRINT_14],
      }),
    )
    await show()
    expect(text()).toContain('No active sprint')
    expect(text()).not.toContain('Next:')
    expect(button('End sprint')).toBeUndefined()
  })
})

describe('End Sprint', () => {
  const open = [
    item('o1', { ...inSprint('ITER_15'), ...status('O_doing') }, 'Fix the build'),
    item('o2', { ...inSprint('ITER_15'), ...status('O_todo') }, 'Write the docs'),
    item('o3', { ...inSprint('ITER_15') }, 'Spike: caching'),
    item('d1', { ...inSprint('ITER_15'), ...status('O_done') }, 'Ship it'),
  ]
  const stuck = Array.from({ length: 19 }, (_, i) =>
    item(`old-${i}`, { ...inSprint('ITER_14'), ...status('O_doing') }),
  )
  const confirm = () => button(/^End sprint$/) as HTMLButtonElement
  const queued = () =>
    enqueue.mock.calls[0][0] as { variables: Record<string, unknown>; label: string }[]
  const endView = async (items = [...stuck, ...open], over: Record<string, unknown> = {}) => {
    await seed()
    fetchSprint.mockResolvedValue(data(items, over))
  }
  const begin = async (props = propsFor()) => {
    await show(props)
    await click(button('End sprint'))
  }

  it('opens a confirm view that shows where the open items go and how many move, before anything is sent', async () => {
    await endView()
    await begin()
    expect(text()).toContain('Open items will be moved to')
    expect(text()).toContain('3 open items will move to Sprint 16')
    expect(text()).toContain('Done items remain in Sprint 15')
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('lists the later iterations earliest first with the earliest chosen, and warns when none follows', async () => {
    await endView()
    await begin()
    const select = control('Open items will be moved to') as HTMLSelectElement
    expect(select.value).toBe('ITER_16')
    expect(optionTexts(select)).toEqual([
      `Sprint 16 (${fmtRange('2027-01-04', '2027-01-18')})`,
      `Sprint 17 (${fmtRange('2027-01-18', '2027-02-01')})`,
    ])

    await endView(open, { iterations: [SPRINT_15] })
    await fresh()
    await click(button('End sprint'))
    expect(text()).toContain('No upcoming sprint')
    expect(confirm().disabled).toBe(true)
    await click(confirm())
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('lists the titles that will move', async () => {
    await endView()
    await begin()
    const titles = [...host.querySelectorAll('.rgp-step-list li')].map((li) => li.textContent)
    expect(titles).toEqual(['Fix the build', 'Write the docs', 'Spike: caching'])
  })

  it('queues one write per open item of the active sprint, as the End Sprint run, then closes', async () => {
    const props = propsFor()
    await endView()
    await begin(props)
    await click(confirm())
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(enqueue.mock.calls[0][1]).toEqual(SPRINT_RUN)
    expect(queued().map((w) => w.label)).toEqual([
      'Fix the build',
      'Write the docs',
      'Spike: caching',
    ])
    expect(queued()[0].variables).toEqual({
      project: 'PVT_1',
      item: 'o1',
      field: 'F_sprint',
      value: { iterationId: 'ITER_16' },
    })
    expect(props.close).toHaveBeenCalledTimes(1)
  })

  it('moves the open items and leaves the done ones, on a card named End Sprint that says Moving item 1 of 3', async () => {
    await endView()
    await begin()
    await click(confirm())
    expect(queued().map((w) => w.label)).not.toContain('Ship it')
    await act(async () => root.render(createElement(QueueToast)))
    await tick()
    expect(host.querySelector('.rgp-queue-title')?.textContent).toBe('End Sprint · 3 items')
    expect(host.querySelector('.rgp-queue-status')?.textContent).toMatch(/^Moving item 1 of 3…/)
  })

  it("never queues a write for a completed sprint's 19 open items", async () => {
    await endView()
    await begin()
    await click(confirm())
    const items = queued().map((w) => w.variables.item as string)
    expect(items).toEqual(['o1', 'o2', 'o3'])
    expect(items.some((id) => id.startsWith('old-'))).toBe(false)
  })

  it('moves to the iteration picked instead', async () => {
    await endView()
    await begin()
    await change(control('Open items will be moved to'), 'ITER_17')
    expect(text()).toContain('3 open items will move to Sprint 17')
    await click(confirm())
    expect(
      queued().every(
        (w) => (w.variables.value as { iterationId: string }).iterationId === 'ITER_17',
      ),
    ).toBe(true)
  })

  it('says "Nothing is open to move." and queues nothing when every item is done', async () => {
    await endView([item('d1', { ...inSprint('ITER_15'), ...status('O_done') })])
    await begin()
    expect(text()).toContain('Nothing is open to move.')
    expect(text()).not.toContain('All items are done')
    expect(confirm().disabled).toBe(true)
    await click(confirm())
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('says "Nothing is open to move." when an exclusion rule leaves only open items behind', async () => {
    await endView([item('o2', { ...inSprint('ITER_15'), ...status('O_todo') }, 'Write the docs')])
    await show()
    await click(button('Settings'))
    await click(button('Add a rule'))
    await change(byLabel('Exclusion field'), 'F_status')
    await change(byLabel('Exclusion option'), 'O_todo')
    await click(button('Save'))
    await click(button('End sprint'))
    expect(text()).toContain('Nothing is open to move.')
    expect(text()).not.toContain('All items are done')
    expect(confirm().disabled).toBe(true)
  })

  it('adds an exclusion rule in Settings, and End Sprint then leaves the matching open item', async () => {
    await endView(open)
    await show()
    await click(button('Settings'))
    await click(button('Add a rule'))
    await change(byLabel('Exclusion field'), 'F_status')
    await change(byLabel('Exclusion option'), 'O_todo')
    await click(button('Save'))
    await click(button('End sprint'))
    expect(text()).toContain('2 open items will move')
    await click(confirm())
    // Done items stay, and so does the Todo item the rule names.
    expect(queued().map((w) => w.label)).toEqual(['Fix the build', 'Spike: caching'])

    // Removing the rule puts the item back in the move.
    act(() => cancelQueue())
    enqueue.mockClear()
    await fresh()
    await click(button('Settings'))
    await click(byLabel('Remove rule'))
    await click(button('Save'))
    await click(button('End sprint'))
    expect(text()).toContain('3 open items will move')
  })

  it('with a Not started option, moves only the items still in that status', async () => {
    await endView(open)
    await show()
    await click(button('Settings'))
    expect(optionTexts(control('Count everything as done except'))).toEqual([
      'None (only count the done value)',
      'Todo',
      'Doing',
    ])
    await change(control('Count everything as done except'), 'O_todo')
    await click(button('Save'))
    await click(button('End sprint'))
    // Doing counts as done now. The item with no status has nothing to compare and still moves.
    expect(text()).toContain('2 open items will move')
    await click(confirm())
    expect(queued().map((w) => w.label)).toEqual(['Write the docs', 'Spike: caching'])
  })

  it('Cancel goes back to the progress view and sends nothing', async () => {
    await endView()
    await begin()
    await click(button('Cancel'))
    expect(button('End sprint')).toBeDefined()
    expect(host.querySelector('.rgp-sprint-days')).not.toBeNull()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('reads the items again when opened, so it plans on what is there now', async () => {
    await endView()
    await show()
    expect(fetchSprint).toHaveBeenCalledTimes(1)
    await click(button('End sprint'))
    expect(fetchSprint).toHaveBeenCalledTimes(2)
  })

  it('shows the error and offers no write when the read fails', async () => {
    await endView()
    await show()
    fetchSprint.mockRejectedValue(new Error('boom'))
    await click(button('End sprint'))
    expect(host.querySelector('section[data-variant="critical"]')?.textContent).toContain('boom')
    expect(confirm().disabled).toBe(true)
  })

  it('is disabled while a run is live, and so is Confirm if one starts in the meantime', async () => {
    await endView()
    await show()
    act(() => {
      enqueueWrites([{ query: 'q', variables: {}, label: 'other' }], {
        title: 'Bulk delete',
        verb: 'Removing',
      })
    })
    expect((button('End sprint') as HTMLButtonElement).disabled).toBe(true)

    act(() => cancelQueue())
    await click(button('End sprint'))
    expect(confirm().disabled).toBe(false)
    act(() => {
      enqueueWrites([{ query: 'q', variables: {}, label: 'other' }], {
        title: 'Bulk delete',
        verb: 'Removing',
      })
    })
    expect(confirm().disabled).toBe(true)
  })

  it('refuses a second End Sprint while one is running: the step cannot start it', async () => {
    const props = propsFor()
    await endView()
    await begin(props)
    await click(confirm())
    expect(props.close).toHaveBeenCalledTimes(1)
    enqueue.mockClear()

    await act(async () => root.render(createElement('div')))
    await show()
    expect((button('End sprint') as HTMLButtonElement).disabled).toBe(true)
    await click(button('End sprint'))
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('tells the palette to show its busy line when the queue refuses at the last moment', async () => {
    const props = propsFor()
    await endView()
    await begin(props)
    enqueue.mockReturnValueOnce(false)
    await click(confirm())
    expect(props.setBusy).toHaveBeenCalledWith(true)
    expect(props.close).not.toHaveBeenCalled()
  })

  it('drops the preview when the project changes, so nothing it read can be sent', async () => {
    await sprintSettingsStorage.setValue({ PVT_1: SETTINGS, PVT_2: SETTINGS })
    fetchSprint.mockResolvedValue(data(open))
    await begin()
    expect(text()).toContain('Open items will be moved to')

    await mount(createElement(SprintBody, propsFor({ projectId: 'PVT_2' })))
    expect(text()).not.toContain('Open items will be moved to')
    expect(buttons().filter((b) => b.textContent === 'Cancel')).toHaveLength(0)
    expect(enqueue).not.toHaveBeenCalled()
  })
})

/** GitHub's project header, as seen live: the status-update button sits in a wrapper div, which is
 *  one of the children of the header actions div. */
const ANCHOR = 'projects.header.view_status_updates'
const header = (withAnchor = true) => {
  const nav = document.createElement('div')
  nav.setAttribute('role', 'navigation')
  nav.innerHTML = `<div class="actions"><div class="wrap">${
    withAnchor ? `<button data-telemetry-action="${ANCHOR}">Add status update</button>` : ''
  }</div><div class="insights">Insights</div><div class="more">More</div></div>`
  document.body.append(nav)
  return nav
}
const sync = () => act(() => syncSprintButton())

describe('the Sprint button in the project header', () => {
  afterEach(() => {
    document.querySelectorAll('[role=navigation]').forEach((n) => n.remove())
    act(() => sweepSlots())
  })

  it('mounts once, right before the status-update button wrapper, across observer passes', async () => {
    const nav = header()
    await sync()
    await sync()
    await sync()
    const actions = nav.querySelector('.actions')!
    expect(nav.querySelectorAll('.rgp-slot-sprint')).toHaveLength(1)
    const slot = nav.querySelector('.rgp-slot-sprint')!
    expect(slot.parentElement).toBe(actions)
    expect(slot.nextElementSibling).toBe(nav.querySelector('.wrap'))
    expect(slot.textContent).toContain('Sprint')
  })

  it('mounts again after GitHub removes it', async () => {
    const nav = header()
    await sync()
    nav.querySelector('.rgp-slot-sprint')!.remove()
    await sync()
    expect(nav.querySelectorAll('.rgp-slot-sprint')).toHaveLength(1)
  })

  it('removes the button when GitHub drops the anchor and keeps the header, and brings it back with it', async () => {
    const nav = header()
    await sync()
    expect(nav.querySelectorAll('.rgp-slot-sprint')).toHaveLength(1)
    const wrap = nav.querySelector('.wrap')!
    const anchor = wrap.querySelector('button')!
    anchor.remove()
    await sync()
    expect(nav.querySelector('.rgp-slot-sprint')).toBeNull()
    wrap.append(anchor)
    await sync()
    expect(nav.querySelectorAll('.rgp-slot-sprint')).toHaveLength(1)
  })

  it('does not mount without the status-update button', async () => {
    const nav = header(false)
    await sync()
    expect(nav.querySelector('.rgp-slot')).toBeNull()
  })
})
