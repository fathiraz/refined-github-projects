import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, createElement } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const enqueue = vi.hoisted(() => vi.fn())
vi.mock('@/lib/write-queue', async (original) => ({
  ...(await original<typeof import('@/lib/write-queue')>()),
  enqueueWrites: enqueue,
}))
const focusAddItem = vi.hoisted(() => vi.fn())
vi.mock('@/lib/create-issue-dom', async (original) => ({
  ...(await original<typeof import('@/lib/create-issue-dom')>()),
  focusAddItem,
}))
vi.mock('@/lib/messages', async (original) => {
  const real = await original<typeof import('@/lib/messages')>()
  return {
    ...real,
    sendMessage: (name: string, ...rest: unknown[]) =>
      name === 'getTokenStatus'
        ? Promise.resolve({ login: 'example-user', scopes: null, checkedAt: 1 })
        : (real.sendMessage as (...a: unknown[]) => unknown)(name, ...rest),
  }
})
const project = vi.hoisted(() => ({
  projectId: 'PVT_1',
  fieldsTruncated: false,
  fields: [
    {
      id: 'F_status',
      name: 'Status',
      dataType: 'SINGLE_SELECT',
      options: [{ id: 'O_todo', name: 'Todo' }],
    },
  ],
  items: [
    {
      itemId: 'PVTI_1',
      contentId: 'CONTENT_1',
      number: 1,
      title: 'Example task 1',
      typename: 'Issue',
      repo: 'example-org/example-repo',
      repoId: 'R_1',
    },
    {
      itemId: 'PVTI_2',
      contentId: 'CONTENT_2',
      number: 2,
      title: 'Example pull 2',
      typename: 'PullRequest',
      repo: 'example-org/example-repo',
      repoId: 'R_1',
    },
  ],
}))
vi.mock('@/lib/use-project-fields', () => ({ useProjectFields: () => project }))

import { PALETTE_ID, type Step } from '@/lib/command-bar'
import { palette } from '@/lib/palette-store'
import { itemKey } from '@/lib/project-table-dom'
import { queryClient } from '@/lib/query-client'
import { selection } from '@/lib/selection-store'
import { ACTIONS, type PaletteProps, type PaletteRowSpec, runStep, selectRow } from '@/ui/palette'
import { SelectionBar } from '@/ui/selection-bar'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root

beforeEach(async () => {
  palette.set(null)
  enqueue.mockReset()
  enqueue.mockReturnValue(true)
  focusAddItem.mockReset()
  selection.scope(null)
  selection.clear()
  selection.setMany([itemKey(project.items[0] as never), itemKey(project.items[1] as never)], true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () =>
    root.render(
      createElement(QueryClientProvider, { client: queryClient }, createElement(SelectionBar)),
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  queryClient.clear()
})

const input = () => host.querySelector<HTMLInputElement>('input.rgp-bar-input')!
const open = (step: Step) => act(async () => palette.set(step))
const press = (key: string) =>
  act(() => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), text)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
const options = () => [...host.querySelectorAll<HTMLElement>('.rgp-palette [role="option"]')]

describe('every palette list is a listbox the bar input controls', () => {
  for (const step of [
    { kind: 'root' },
    { kind: 'mark' },
    { kind: 'reorder' },
    { kind: 'target', action: 'before' },
    { kind: 'field', field: project.fields[0] },
  ] as Step[]) {
    it(`${step.kind}: each option sits in a role="listbox", and aria-controls resolves to it`, async () => {
      // Custom position never offers the selection itself, so free one item to be a target.
      if (step.kind === 'target') selection.setMany([itemKey(project.items[1] as never)], false)
      await open(step)
      expect(options().length).toBeGreaterThan(0)
      const lists = host.querySelectorAll('[role="listbox"]')
      expect(lists).toHaveLength(1)
      expect(lists[0].id).toBe(PALETTE_ID)
      expect(input().getAttribute('aria-controls')).toBe(PALETTE_ID)
      for (const option of options()) expect(option.closest('[role="listbox"]')).not.toBeNull()
      const target = document.getElementById(input().getAttribute('aria-controls')!)
      expect(target).not.toBeNull()
      expect(target!.getAttribute('role')).toBe('listbox')
      expect(target!.getAttribute('aria-label')).toBeTruthy()
    })
  }

  it('a listbox holds only options and groups; a group names itself by its heading', async () => {
    for (const step of [{ kind: 'root' }, { kind: 'mark' }] as Step[]) {
      await open(step)
      const list = host.querySelector('[role="listbox"]')!
      for (const child of list.children) {
        expect(['option', 'group']).toContain(child.getAttribute('role'))
        if (child.getAttribute('role') === 'group') {
          const heading = document.getElementById(child.getAttribute('aria-labelledby')!)
          expect(heading).not.toBeNull()
          expect(child.contains(heading)).toBe(true)
          expect(heading!.textContent).toBeTruthy()
          expect(heading!.id).not.toMatch(/^rgp-group-/)
        }
      }
    }
  })

  it('Mark notes keep the 6px inset they had inside the list', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/entries/content/style.css'), 'utf8')
    const rule = css.match(/\.rgp-mark-note\s*\{([^}]*)\}/)
    expect(rule).not.toBeNull()
    expect(rule![1]).toMatch(/padding:\s*6px 6px 0\b/)
    const next = css.match(/\.rgp-mark-note\s*\+\s*\.rgp-palette-list\s*\{([^}]*)\}/)
    expect(next).not.toBeNull()
    expect(next![1]).toMatch(/padding-top:\s*0\b/)
  })

  it('Mark notes carry that class', async () => {
    await open({ kind: 'mark' })
    expect(host.querySelector('.rgp-step-note')!.classList.contains('rgp-mark-note')).toBe(true)
  })

  it('Mark keeps its notes outside the listbox', async () => {
    await open({ kind: 'mark' })
    const note = host.querySelector('.rgp-step-note')!
    expect(note.textContent).toContain('pull request')
    expect(note.closest('[role="listbox"], .rgp-palette-list')).toBeNull()
  })
})

const propsFor = (): PaletteProps =>
  ({ close: vi.fn(), setBusy: vi.fn() }) as unknown as PaletteProps

describe('runStep', () => {
  it('starts the queue with the tasks and the run, then closes', () => {
    const p = propsFor()
    const tasks = [{ query: 'q', variables: {}, label: 'Example task 1' }]
    const run = { title: 'Move', verb: 'Moving' }
    expect(runStep(p, tasks, run)).toBe(true)
    expect(enqueue).toHaveBeenCalledWith(tasks, run)
    expect(p.close).toHaveBeenCalledTimes(1)
    expect(p.setBusy).not.toHaveBeenCalled()
  })

  it('sets busy and stays open when the queue refuses', () => {
    enqueue.mockReturnValue(false)
    const p = propsFor()
    expect(runStep(p, [{ query: 'q', variables: {}, label: 'x' }])).toBe(false)
    expect(p.setBusy).toHaveBeenCalledWith(true)
    expect(p.close).not.toHaveBeenCalled()
  })
})

describe('selectRow', () => {
  const field = project.fields[0] as never
  const action = (kind: string) => ACTIONS.find((a) => a.kind === kind)!
  const rows: Record<string, PaletteRowSpec> = {
    field: { kind: 'field', section: 'Issue properties' as never, field },
    action: { kind: 'action', section: 'Actions', action: action('rename') },
    create: { kind: 'action', section: 'Actions', action: action('create') },
  }

  it('opens the field step for a field row', () => {
    const goTo = vi.fn()
    const close = vi.fn()
    selectRow(rows.field, goTo, close)
    expect(goTo).toHaveBeenCalledWith({ kind: 'field', field })
    expect(close).not.toHaveBeenCalled()
  })

  it('opens the action step for an action row', () => {
    const goTo = vi.fn()
    selectRow(rows.action, goTo, vi.fn())
    expect(goTo).toHaveBeenCalledWith({ kind: 'rename' })
  })

  it('focuses the create dialog and closes for the create row', () => {
    const goTo = vi.fn()
    const close = vi.fn()
    selectRow(rows.create, goTo, close)
    expect(focusAddItem).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(1)
    expect(goTo).not.toHaveBeenCalled()
  })

  // The same row, once by Enter in the bar and once by a click on it, ends in the same place.
  const labels = { field: 'Status', action: 'Rename titles', create: 'New issue' }
  for (const kind of ['field', 'action', 'create'] as const) {
    it(`Enter and a click agree on the ${kind} row`, async () => {
      await open({ kind: 'root' })
      await type(labels[kind])
      const clicked = async () => {
        await act(async () => options()[0].click())
        return { step: palette.snapshot(), focused: focusAddItem.mock.calls.length }
      }
      const entered = async () => {
        await press('Enter')
        return { step: palette.snapshot(), focused: focusAddItem.mock.calls.length }
      }
      const viaEnter = await entered()
      palette.set(null)
      focusAddItem.mockReset()
      await open({ kind: 'root' })
      await type(labels[kind])
      expect(await clicked()).toEqual(viaEnter)
      expect(selection.snapshot().size).toBe(2)
    })
  }
})

describe('step titles and search boxes are not repeated', () => {
  it('Custom position has no search box of its own: the bar input filters it', async () => {
    await open({ kind: 'target', action: 'before' })
    expect(host.querySelector('.rgp-palette input')).toBeNull()
    expect(host.querySelector('.rgp-palette-heading')?.textContent).toBe('Next to an item')
  })

  it('Export and Lock open no title under the palette heading', async () => {
    await open({ kind: 'export' })
    expect(host.querySelector('.rgp-palette-heading')?.textContent).toBe('Export CSV')
    expect(host.querySelector('.rgp-step-title')).toBeNull()
    await open({ kind: 'lock' })
    expect(host.querySelector('.rgp-palette-heading')?.textContent).toBe('Lock conversations')
    expect(host.querySelector('.rgp-palette-lock-heading')).toBeNull()
    expect(host.querySelector('.rgp-step-title')).toBeNull()
    // The count is one plain line (U4), never a title of its own.
    expect(host.querySelector('.rgp-step-note')?.textContent).toMatch(/^Lock \d+ conversations$/)
  })
})

describe('palette rows keep the contract the bar input relies on', () => {
  const active = () => document.getElementById(input().getAttribute('aria-activedescendant')!)
  const groupOf = (el: Element | null) => el?.closest('[role="group"]') ?? null
  const hover = (el: Element) =>
    act(() => {
      el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }))
    })

  it('the active descendant is an option inside the bar listbox, and only it is aria-selected', async () => {
    await open({ kind: 'root' })
    const el = active()
    expect(el).not.toBeNull()
    expect(el!.getAttribute('role')).toBe('option')
    expect(el!.closest('[role="listbox"]')!.id).toBe(PALETTE_ID)
    expect(el!.getAttribute('aria-selected')).toBe('true')
    for (const option of options().filter((o) => o !== el))
      expect(option.getAttribute('aria-selected')).toBe('false')
  })

  it('ArrowDown and ArrowUp move the active option across a group boundary', async () => {
    await open({ kind: 'root' })
    const first = groupOf(options()[0])
    const crossing = options().findIndex((o) => groupOf(o) !== first)
    expect(crossing).toBeGreaterThan(0)
    for (let i = 0; i < crossing; i++) press('ArrowDown')
    expect(active()).toBe(options()[crossing])
    expect(groupOf(active())).not.toBe(first)
    press('ArrowUp')
    expect(active()).toBe(options()[crossing - 1])
    expect(groupOf(active())).toBe(first)
  })

  it('Enter selects the active row', async () => {
    await open({ kind: 'root' })
    const at = options().findIndex((o) => o.textContent?.includes('Rename titles'))
    for (let i = 0; i < at; i++) press('ArrowDown')
    press('Enter')
    expect(palette.snapshot()).toEqual({ kind: 'rename' })
  })

  it('hovering a row makes it the active one', async () => {
    await open({ kind: 'root' })
    const row = options()[2]
    await hover(row)
    expect(row.getAttribute('aria-selected')).toBe('true')
    expect(active()).toBe(row)
  })

  it('a click selects the row', async () => {
    await open({ kind: 'root' })
    const row = options().find((o) => o.textContent?.includes('Reorder items'))!
    await act(async () => row.click())
    expect(palette.snapshot()).toEqual({ kind: 'reorder' })
  })

  it('a press on a row is default-prevented, so focus stays in the bar input', async () => {
    // happy-dom moves no focus on mousedown, so asserting document.activeElement would prove nothing.
    await open({ kind: 'root' })
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    act(() => {
      options()[0].dispatchEvent(down)
    })
    expect(down.defaultPrevented).toBe(true)
  })

  it('hovering a disabled row leaves the highlight where it was', async () => {
    const items = project.items
    project.items = []
    try {
      await open({ kind: 'reorder' })
      await hover(options()[2])
      expect(options()[2].getAttribute('aria-selected')).toBe('false')
      expect(active()).toBe(options()[0])
    } finally {
      project.items = items
    }
  })

  it('a disabled row is marked disabled, and neither a click nor Enter selects it', async () => {
    const items = project.items
    project.items = []
    try {
      await open({ kind: 'reorder' })
      const row = options()[0]
      expect(row.matches(':disabled') || row.getAttribute('aria-disabled') === 'true').toBe(true)
      await act(async () => row.click())
      press('Enter')
      expect(enqueue).not.toHaveBeenCalled()
      expect(palette.snapshot()).toEqual({ kind: 'reorder' })
    } finally {
      project.items = items
    }
  })
})
