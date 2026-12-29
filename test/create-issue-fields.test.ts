import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const apply = vi.hoisted(() => vi.fn())
vi.mock('@/lib/create-issue-dom', async (original) => ({
  ...(await original<typeof import('@/lib/create-issue-dom')>()),
  applyFieldsToNewIssue: apply,
}))
const report = vi.hoisted(() => vi.fn())
vi.mock('@/lib/write-queue', async (original) => ({
  ...(await original<typeof import('@/lib/write-queue')>()),
  reportFailure: report,
}))
const project = vi.hoisted(() => ({
  projectId: 'PVT_1',
  fieldsTruncated: false,
  items: [],
  fields: [
    { id: 'F_notes', name: 'Notes', dataType: 'TEXT', options: [] },
    { id: 'F_estimate', name: 'Estimate', dataType: 'NUMBER', options: [] },
    { id: 'F_due', name: 'Due', dataType: 'DATE', options: [] },
    {
      id: 'F_status',
      name: 'Status',
      dataType: 'SINGLE_SELECT',
      options: [
        { id: 'O_todo', name: 'Todo' },
        { id: 'O_done', name: 'Done' },
      ],
    },
    {
      id: 'F_sprint',
      name: 'Sprint',
      dataType: 'ITERATION',
      options: [{ id: 'I_1', name: 'Sprint 1', startDate: '2026-07-01', duration: 14 }],
    },
  ],
}))
vi.mock('@/lib/use-project-fields', () => ({ useProjectFields: () => project }))

import { clearCreateClick, snapshotRows } from '@/lib/create-issue-dom'
import { CreateIssueFields } from '@/ui/create-issue-fields'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** GitHub's dialog, with a title input and the Create button, mounted beside our own root. */
const DIALOG = `
  <div class="backdrop">
    <div role="dialog" class="prc-Dialog-Dialog-bbbbb CreateIssueDialogContainer-module__container__ccccc">
      <div class="CreateIssue-module__CreateIssueContainer__ggggg">
        <input id="issue-title" placeholder="Title" />
        <div class="MetadataFooter-module__MetadataFooterContainer__jjjjj"></div>
      </div>
      <button data-testid="create-issue-button">Create</button>
    </div>
  </div>`

let host: HTMLElement
let page: HTMLElement
let root: Root

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
const openDialog = () => {
  page.insertAdjacentHTML('beforeend', DIALOG)
  return settle()
}
const closeDialog = () => {
  page.querySelector('.backdrop')!.remove()
  return settle()
}
const addRow = (n: number) =>
  page.insertAdjacentHTML(
    'beforeend',
    `<div role="row"><div role="gridcell"><a href="/example-org/example-repo/issues/${n}">i${n}</a></div></div>`,
  )
const createButton = () => page.querySelector('[data-testid="create-issue-button"]')!
const slot = () => page.querySelector('.rgp-ci-slot')
const row = (name: string) =>
  [...(slot()?.querySelectorAll('.rgp-ci-field') ?? [])].find(
    (f) => f.querySelector('.rgp-ci-name')?.textContent === name,
  )!
const value = (name: string) => row(name).querySelector('.rgp-ci-value')?.textContent
const click = (el: Element) => act(async () => (el as HTMLElement).click())
const type = (input: HTMLInputElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
const button = (within: Element, label: string) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!

/** Opens a field's row and stages a typed value through the real editor. */
async function stageTyped(name: string, text: string) {
  await click(row(name).querySelector('.rgp-ci-row')!)
  await type(row(name).querySelector('input')!, text)
  await click(button(row(name), 'Add'))
}
async function stageOption(name: string, option: string) {
  await click(row(name).querySelector('.rgp-ci-row')!)
  await click(
    [...row(name).querySelectorAll('[role="option"]')].find((o) =>
      o.textContent?.includes(option),
    )!,
  )
}
const typeTitle = (text: string) =>
  type(page.querySelector<HTMLInputElement>('#issue-title')!, text)
const pressEnter = (target: Element, init: KeyboardEventInit) =>
  act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...init }))
  })

beforeEach(async () => {
  clearCreateClick()
  report.mockReset()
  apply.mockReset()
  apply.mockResolvedValue(undefined)
  page = document.createElement('div')
  host = document.createElement('div')
  document.body.append(page, host)
  root = createRoot(host)
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(CreateIssueFields),
      ),
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  page.remove()
})

describe('the staged fields', () => {
  it('survive GitHub wiping the slot while it re-renders the dialog', async () => {
    await openDialog()
    await stageTyped('Estimate', '4')
    expect(value('Estimate')).toBe('4')

    slot()!.remove()
    await settle()

    expect(page.querySelectorAll('.rgp-ci-slot')).toHaveLength(1)
    expect(value('Estimate')).toBe('4')
  })

  it('are carried by "Create more" to the next issue, and applied for each', async () => {
    // The real apply re-arms the row baseline once it has found its row.
    apply.mockImplementation(async () => snapshotRows())
    await openDialog()
    await stageTyped('Estimate', '4')
    await typeTitle('Plan the launch')

    await click(createButton())
    addRow(7)
    await settle()

    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply.mock.calls[0][0]).toMatchObject([{ fieldName: 'Estimate', display: '4' }])
    expect(value('Estimate')).toBe('4')

    await typeTitle('Plan the next step')
    await click(createButton())
    addRow(8)
    await settle()

    expect(apply).toHaveBeenCalledTimes(2)
    expect(apply.mock.calls[1][0]).toMatchObject([{ fieldName: 'Estimate', display: '4' }])
    expect(value('Estimate')).toBe('4')
  })

  it('with "Create more", a create with nothing staged is not given the fields staged for the next issue', async () => {
    apply.mockImplementation(async () => snapshotRows())
    await openDialog()
    await typeTitle('Plan the launch')
    await click(createButton())
    addRow(7)
    await settle()
    expect(apply).not.toHaveBeenCalled()

    await stageTyped('Estimate', '4')
    await settle()
    expect(apply).not.toHaveBeenCalled()

    // The first create's row is no longer new: a page change before the next row appears applies nothing.
    await typeTitle('Plan the next step')
    await click(createButton())
    page.insertAdjacentHTML('beforeend', '<div class="unrelated"></div>')
    await settle()
    expect(apply).not.toHaveBeenCalled()

    addRow(8)
    await settle()
    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply.mock.calls[0][0]).toMatchObject([{ fieldName: 'Estimate', display: '4' }])
  })

  it('are dropped only once the dialog really closes, after the create has read them', async () => {
    await openDialog()
    await stageTyped('Estimate', '4')
    await typeTitle('Plan the launch')
    await click(page.querySelector('[data-testid="create-issue-button"]')!)
    await closeDialog()

    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply.mock.calls[0][0]).toMatchObject([{ fieldName: 'Estimate', display: '4' }])

    await openDialog()
    expect(value('Estimate')).toBe('Not set')
  })

  it('say so on the queue card when the dialog closes while an earlier apply is still running', async () => {
    // The first create's apply never finishes: it is still waiting for its row.
    apply.mockImplementation(() => new Promise(() => {}))
    await openDialog()
    await stageTyped('Estimate', '4')
    await typeTitle('Plan the launch')
    await click(createButton())
    addRow(7)
    await settle()
    expect(apply).toHaveBeenCalledTimes(1)

    await typeTitle('Plan the next step')
    await click(createButton())
    await closeDialog()

    expect(apply).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledTimes(1)
    expect(report.mock.calls[0][0]).toMatchObject({ title: 'New issue' })
    expect(report.mock.calls[0][2]).toContain("Project fields weren't set on the new issue")
  })

  it('are dropped when the dialog is cancelled, and nothing is applied', async () => {
    await openDialog()
    await stageTyped('Estimate', '4')
    await closeDialog()
    expect(apply).not.toHaveBeenCalled()

    await openDialog()
    expect(value('Estimate')).toBe('Not set')
  })
})

describe('submitting from the keyboard', () => {
  it('Cmd+Enter in the title carries the staged fields, as a click on Create does', async () => {
    await openDialog()
    await stageTyped('Estimate', '4')
    await typeTitle('Plan the launch')

    await pressEnter(page.querySelector('#issue-title')!, { metaKey: true })
    await closeDialog()

    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply.mock.calls[0][0]).toMatchObject([{ fieldName: 'Estimate', display: '4' }])
  })

  it('Ctrl+Enter does the same', async () => {
    await openDialog()
    await stageTyped('Estimate', '4')
    await typeTitle('Plan the launch')

    await pressEnter(page.querySelector('#issue-title')!, { ctrlKey: true })
    await closeDialog()

    expect(apply).toHaveBeenCalledTimes(1)
    expect(apply.mock.calls[0][0]).toMatchObject([{ fieldName: 'Estimate', display: '4' }])
  })

  it('a plain Enter, or Cmd+Enter outside the dialog, is no evidence of a create', async () => {
    await openDialog()
    await stageTyped('Estimate', '4')
    page.insertAdjacentHTML('beforeend', '<input id="elsewhere" />')

    await typeTitle('Plan the launch')

    await pressEnter(page.querySelector('#issue-title')!, {})
    await pressEnter(page.querySelector('#elsewhere')!, { metaKey: true })
    await closeDialog()

    expect(apply).not.toHaveBeenCalled()
  })

  it('a Cmd+Enter that GitHub refuses on an empty or blank title is no evidence: a Cancel after it applies nothing', async () => {
    await openDialog()
    await stageTyped('Estimate', '4')
    await pressEnter(page.querySelector('#issue-title')!, { metaKey: true })
    await typeTitle('   ')
    await pressEnter(page.querySelector('#issue-title')!, { ctrlKey: true })
    await closeDialog()

    expect(apply).not.toHaveBeenCalled()
  })

  it('a click on Create that GitHub refuses on an empty or blank title is no evidence either', async () => {
    await openDialog()
    await stageTyped('Estimate', '4')
    await click(page.querySelector('[data-testid="create-issue-button"]')!)
    await typeTitle('   ')
    await click(page.querySelector('[data-testid="create-issue-button"]')!)
    await closeDialog()

    expect(apply).not.toHaveBeenCalled()
  })

  it('a create with nothing staged leaves no evidence behind for the next dialog', async () => {
    await openDialog()
    await typeTitle('Plan the launch')
    await pressEnter(page.querySelector('#issue-title')!, { metaKey: true })
    await click(page.querySelector('[data-testid="create-issue-button"]')!)
    await closeDialog()
    expect(apply).not.toHaveBeenCalled()

    await openDialog()
    await stageTyped('Estimate', '4')
    await closeDialog()

    expect(apply).not.toHaveBeenCalled()
  })
})

describe('the field pickers', () => {
  it('stage a text, number, date, single select and iteration value, all carried to the create', async () => {
    await openDialog()
    await stageTyped('Notes', 'hello')
    await stageTyped('Estimate', '4')
    await stageTyped('Due', '2026-07-01')
    await stageOption('Status', 'Done')

    await click(row('Sprint').querySelector('.rgp-ci-row')!)
    expect(row('Sprint').textContent).toContain('Starts 2026-07-01 · 14 days')
    await click(row('Sprint').querySelector('[role="option"]')!)

    expect(['Notes', 'Estimate', 'Due', 'Status', 'Sprint'].map(value)).toEqual([
      'hello',
      '4',
      '2026-07-01',
      'Done',
      'Sprint 1',
    ])

    await typeTitle('Plan the launch')
    await pressEnter(page.querySelector('#issue-title')!, { metaKey: true })
    await closeDialog()

    const chips = apply.mock.calls[0][0] as { fieldName: string; dataType: string }[]
    expect(chips.map((c) => [c.fieldName, c.dataType]).sort()).toEqual(
      [
        ['Notes', 'TEXT'],
        ['Estimate', 'NUMBER'],
        ['Due', 'DATE'],
        ['Status', 'SINGLE_SELECT'],
        ['Sprint', 'ITERATION'],
      ].sort(),
    )
  })

  it('Escape inside an open field editor closes only the editor, restores focus, and never reaches the dialog', async () => {
    await openDialog()
    const dialog = page.querySelector('[role="dialog"]')!
    const dialogEsc = vi.fn()
    dialog.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Escape') dialogEsc()
    })

    const statusBtn = row('Status').querySelector<HTMLButtonElement>('.rgp-ci-row')!
    await click(statusBtn)
    expect(row('Status').querySelector('.rgp-chip-unfold')).not.toBeNull()

    const target = row('Status').querySelector<HTMLElement>('.rgp-chip-unfold [role="option"]')!
    await act(async () => {
      target.focus()
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })

    expect(dialogEsc).not.toHaveBeenCalled()
    expect(row('Status').querySelector('.rgp-chip-unfold')).toBeNull()
    expect(document.activeElement).toBe(statusBtn)
  })
})
