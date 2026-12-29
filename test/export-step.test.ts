import { StrictMode, act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const fetchValues = vi.hoisted(() => vi.fn())
vi.mock('@/lib/github', async (original) => ({
  ...(await original<typeof import('@/lib/github')>()),
  fetchItemValues: fetchValues,
}))
const download = vi.hoisted(() => vi.fn())
vi.mock('@/lib/csv', async (original) => ({
  ...(await original<typeof import('@/lib/csv')>()),
  downloadCsv: download,
}))
const clearSelection = vi.hoisted(() => vi.fn())
vi.mock('@/lib/selection-store', async (original) => {
  const real = await original<typeof import('@/lib/selection-store')>()
  return { ...real, selection: { ...real.selection, clear: clearSelection } }
})
const enqueue = vi.hoisted(() => vi.fn())
vi.mock('@/lib/write-queue', async (original) => ({
  ...(await original<typeof import('@/lib/write-queue')>()),
  enqueueWrites: enqueue,
}))

import type { ItemValues, ProjectField, ProjectItem } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { queryClient } from '@/lib/query-client'
import { ExportBody } from '@/ui/export-step'
import { ACTIONS, type PaletteProps, paletteRows } from '@/ui/palette'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const item = (n: number): ProjectItem => ({
  itemId: `PVTI_${n}`,
  contentId: `CONTENT_${n}`,
  number: n,
  title: `Example task ${n}`,
  typename: 'Issue',
  repo: 'example-org/example-repo',
  repoId: 'R_1',
})
const fields: ProjectField[] = [{ id: 'F_title', name: 'Title', dataType: 'TITLE', options: [] }]
const values = (n: number): ItemValues => ({
  id: `PVTI_${n}`,
  title: `Example task ${n}`,
  repository: 'example-org/example-repo',
  assignees: [],
  labels: [],
  created: '',
  updated: '',
  closed: '',
  parent: '',
  subIssues: '',
  issueType: '',
  values: {},
})

const all = [item(1), item(2), item(3)]
const propsFor = (over: Partial<PaletteProps> = {}) =>
  ({
    step: { kind: 'export' },
    setStep: vi.fn(),
    query: '',
    setQuery: vi.fn(),
    fields,
    fieldsTruncated: false,
    items: all,
    projectId: 'PVT_1',
    selected: new Set([itemKey(all[0]), itemKey(all[2])]),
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
  fetchValues.mockReset()
  download.mockReset()
  enqueue.mockReset()
  clearSelection.mockReset()
})

afterEach(() => {
  // A read still pending in one test would otherwise answer the next one's.
  queryClient.clear()
  act(() => root.unmount())
  host.remove()
})

const show = async (props: PaletteProps, strict = false) => {
  const body = createElement(ExportBody, props)
  await act(async () => root.render(strict ? createElement(StrictMode, null, body) : body))
}
const text = () => host.textContent ?? ''
// The error is the step's one Banner: a critical `section`, in an alert so it is announced.
const flash = () => host.querySelector('section[data-variant="critical"]')

describe('the export step', () => {
  it('downloads the CSV once, confirms the count, closes on Done, and leaves the selection alone', async () => {
    fetchValues.mockResolvedValue([values(1), values(3)])
    const props = propsFor()
    await show(props, true)
    expect(fetchValues).toHaveBeenCalledTimes(1)
    expect(fetchValues).toHaveBeenCalledWith(['PVTI_1', 'PVTI_3'])
    expect(download).toHaveBeenCalledTimes(1)
    const [csv, now] = download.mock.calls[0]
    expect(csv).toBe('"Title"\r\n"Example task 1"\r\n"Example task 3"')
    expect(now).toBeInstanceOf(Date)
    expect(props.close).not.toHaveBeenCalled()
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Downloaded 2 items.')
    const done = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Done')
    expect(done).toBeDefined()
    act(() => done!.click())
    expect(props.close).toHaveBeenCalledTimes(1)
    expect(clearSelection).not.toHaveBeenCalled()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('shows what it is reading while the read is pending', async () => {
    fetchValues.mockReturnValue(new Promise(() => {}))
    await show(propsFor())
    expect(text()).toContain('Reading 2 items…')
    expect(download).not.toHaveBeenCalled()
  })

  it('saves no file when the palette is left before the read finishes', async () => {
    let finish: (rows: ItemValues[]) => void = () => {}
    fetchValues.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const props = propsFor()
    await show(props)
    act(() => root.render(null))
    await act(async () => finish([values(1), values(3)]))
    expect(download).not.toHaveBeenCalled()
    expect(props.close).not.toHaveBeenCalled()
  })

  it('reads the selected items in board order, whatever order the selection was made in', async () => {
    fetchValues.mockResolvedValue([values(1), values(2), values(3)])
    await show(propsFor({ selected: new Set(all.map(itemKey).reverse()) }))
    expect(fetchValues).toHaveBeenCalledWith(['PVTI_1', 'PVTI_2', 'PVTI_3'])
  })

  it('refuses when the project has more fields than were read, and reads nothing', async () => {
    const props = propsFor({ fieldsTruncated: true })
    await show(props)
    expect(flash()?.textContent).toMatch(/too many fields/i)
    expect(fetchValues).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(props.close).not.toHaveBeenCalled()
  })

  it('shows the error and writes no file when the read fails', async () => {
    fetchValues.mockRejectedValue(new Error('boom'))
    const props = propsFor()
    await show(props)
    expect(flash()?.textContent).toContain('boom')
    expect(host.querySelectorAll('section')).toHaveLength(1)
    expect(flash()?.closest('[role="alert"]')).not.toBeNull()
    expect(download).not.toHaveBeenCalled()
    expect(props.close).not.toHaveBeenCalled()
  })

  it('writes no file when a selected item is not loaded, rather than a short one', async () => {
    const props = propsFor({ selected: new Set([itemKey(all[0]), 'example-org/gone#9']) })
    await show(props)
    expect(flash()?.textContent).toBe(
      'Some selected items are not in the loaded project, so no file was written.',
    )
    expect(fetchValues).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
  })

  it('goes back to the root from the error, through the Back button', async () => {
    fetchValues.mockRejectedValue(new Error('boom'))
    const props = propsFor()
    await show(props)
    const back = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Back')!
    act(() => back.click())
    expect(props.goTo).toHaveBeenCalledWith({ kind: 'root' })
  })
})

describe('the Export CSV row', () => {
  it('sits immediately before Remove from project with the cmd-shift-V hint', () => {
    const labels = ACTIONS.map((a) => a.label)
    expect(labels.indexOf('Export CSV')).toBe(labels.indexOf('Remove from project') - 1)
    expect(ACTIONS.find((a) => a.kind === 'export')).toMatchObject({ kbd: '⌘⇧V' })
  })

  it('shows for one selected item and not for none', () => {
    const at = (n: number) =>
      paletteRows([], '', [], n).some((r) => r.kind === 'action' && r.action.kind === 'export')
    expect(at(1)).toBe(true)
    expect(at(0)).toBe(false)
  })
})
