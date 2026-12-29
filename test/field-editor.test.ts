import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A form's field is named by its label only when Primer's own FormControl wires them, so these
// tests take Primer's text input beside the stub's other parts (as rename-step.test.ts does).
// The formatting buttons are Primer's own IconButton too: it names each one through its Tooltip
// (`aria-labelledby`), which is what a screen reader hears, not an `aria-label` on the button.
vi.mock('@primer/react', async () => {
  const { primerStub, realTextInput } = await import('./primer-stub')
  const { IconButton } = await vi.importActual<typeof import('@primer/react')>(
    '../node_modules/@primer/react/dist/Button/IconButton.js',
  )
  return { ...primerStub, TextInput: realTextInput, IconButton }
})
const request = vi.hoisted(() => vi.fn())
vi.mock('@/lib/query-client', async (original) => ({
  ...(await original<typeof import('@/lib/query-client')>()),
  request,
}))

import { NATIVE_FIELDS } from '@/lib/field-kinds'
import { FieldEditor } from '@/ui/field-editor'
import type { ProjectItem } from '@/lib/github'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const field = (id: string) => NATIVE_FIELDS.find((f) => f.id === id)!

let host: HTMLElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const show = (node: ReturnType<typeof createElement>) =>
  act(async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    root.render(createElement(QueryClientProvider, { client }, node))
  })

const editor = (id: string, over: Record<string, unknown> = {}) =>
  createElement(FieldEditor, {
    field: field(id),
    items: [],
    onCommit: vi.fn(),
    onCancel: vi.fn(),
    ...over,
  })

describe('FieldEditor: a selection with no repository', () => {
  it('does not call a selection that is still loading a draft', async () => {
    await show(editor('rgp:assignees', { pending: true }))
    expect(host.textContent).not.toContain('Draft items have no repository')
    expect(host.textContent).toContain('Still loading the project…')
  })

  it('gives the neutral sentence once the project is loaded', async () => {
    await show(editor('rgp:assignees'))
    expect(host.textContent).toContain('No repository in this selection.')
    expect(host.textContent).not.toContain('Draft items have no repository')
  })
})

describe('FieldEditor: the Add or remove control', () => {
  const group = () => host.querySelector('.rgp-target-toggle ul')!

  it('is named for what its buttons say on the Parent field', async () => {
    await show(editor('rgp:parent'))
    expect(group().getAttribute('aria-label')).toBe('Set or remove')
    expect([...group().querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Set',
      'Remove',
    ])
  })

  it('stays Add or remove on a multi-value field', async () => {
    await show(editor('rgp:blockedBy'))
    expect(group().getAttribute('aria-label')).toBe('Add or remove')
  })
})

const labelFor = (el: Element) => host.querySelector(`label[for="${el.id}"]`)?.textContent
const press = (el: Element, key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
    )
  })
const typeInto = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(() => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
const click = (el: Element | null) => act(async () => (el as HTMLElement).click())

describe('FieldEditor: the Description editor', () => {
  const textarea = () => host.querySelector('textarea')!
  // A button's name as the browser computes it: the text of the element `aria-labelledby` points at.
  const nameOf = (b: Element) =>
    b.getAttribute('aria-labelledby')
      ? document.getElementById(b.getAttribute('aria-labelledby')!)?.textContent
      : b.getAttribute('aria-label')
  const toolbar = () => [...host.querySelectorAll<HTMLButtonElement>('[role=group] button')]
  const tool = (name: string) => toolbar().find((b) => nameOf(b) === name)!

  it('names the textarea by its label, and keeps the formatting buttons outside that label', async () => {
    await show(editor('rgp:body'))
    expect(labelFor(textarea())).toBe('Description')
    const names = ['Bold', 'Italic', 'Quote', 'Code', 'Link']
    expect(toolbar().map(nameOf)).toEqual(names)
    for (const name of names) expect(tool(name).closest('label')).toBeNull()
  })

  it('fills the panel width, as its single-line sibling does', async () => {
    await show(editor('rgp:body'))
    await show(editor('rgp:title'))
    expect(host.querySelector('input')!.closest('[data-block]')).not.toBeNull()
    await show(editor('rgp:body'))
    expect(textarea().closest('[data-block]')).not.toBeNull()
  })

  it('does not press Bold when the field name is clicked', async () => {
    await show(editor('rgp:body'))
    await click(host.querySelector(`label[for="${textarea().id}"]`))
    expect(textarea().value).toBe('')
  })

  it('wraps the selection with the same markers each button always used', async () => {
    const cases: [string, string][] = [
      ['Bold', '**abc**'],
      ['Italic', '_abc_'],
      ['Quote', '> abc'],
      ['Code', '`abc`'],
      ['Link', '[abc](url)'],
    ]
    for (const [name, wrapped] of cases) {
      await show(editor('rgp:body'))
      await typeInto(textarea(), 'abc')
      textarea().setSelectionRange(0, 3)
      await click(tool(name))
      expect(textarea().value, name).toBe(wrapped)
      act(() => root.unmount())
      root = createRoot(host)
    }
  })

  it('names a single-line field by its label too', async () => {
    await show(editor('rgp:title'))
    expect(labelFor(host.querySelector('input')!)).toBe('Title')
  })
})

describe('FieldEditor: the pickers', () => {
  const items = [
    {
      itemId: 'PVTI_1',
      contentId: 'I_1',
      number: 1,
      title: 'Plan the launch',
      typename: 'Issue',
      repo: 'example-org/example-repo',
      repoId: 'R_1',
    },
  ] as ProjectItem[]
  const rows = () => [...host.querySelectorAll<HTMLElement>('[role=option]')]
  const input = () => host.querySelector('input')!

  beforeEach(() => {
    request.mockReset()
    request.mockResolvedValue({
      repository: {
        assignableUsers: {
          nodes: [
            { id: 'U_1', login: 'ada', name: null, avatarUrl: 'https://example.test/a.png' },
            { id: 'U_2', login: 'grace', name: null, avatarUrl: 'https://example.test/g.png' },
          ],
        },
        labels: {
          nodes: [
            { id: 'LA_1', name: 'docs', color: '0075ca' },
            { id: 'LA_2', name: 'bug', color: 'd73a4a' },
          ],
        },
      },
    })
  })

  it('lists people as named options in a named listbox, with the first one active', async () => {
    await show(editor('rgp:assignees', { items }))
    await vi.waitFor(() => expect(rows()).toHaveLength(2))
    expect(input().getAttribute('aria-label')).toBe('Search Assignees')
    expect(host.querySelector('[role=listbox]')!.getAttribute('aria-label')).toBe('Assignees')
    expect(rows().map((r) => r.getAttribute('aria-selected'))).toEqual(['true', 'false'])
    expect(rows().map((r) => r.getAttribute('tabindex'))).toEqual(['-1', '-1'])
  })

  it('moves the active row with the arrow keys and commits it with Enter', async () => {
    const onCommit = vi.fn()
    await show(editor('rgp:assignees', { items, onCommit }))
    await vi.waitFor(() => expect(rows()).toHaveLength(2))
    await press(input(), 'ArrowDown')
    expect(rows().map((r) => r.getAttribute('aria-selected'))).toEqual(['false', 'true'])
    expect(input().getAttribute('aria-activedescendant')).toBe(rows()[1].id)
    await press(input(), 'ArrowUp')
    expect(rows()[0].getAttribute('aria-selected')).toBe('true')
    await press(input(), 'ArrowDown')
    await press(input(), 'Enter')
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit.mock.calls[0][0]).toMatchObject({ optionId: 'U_2' })
  })

  it('does not commit a row when Enter confirms an IME candidate', async () => {
    const onCommit = vi.fn()
    await show(editor('rgp:assignees', { items, onCommit }))
    await vi.waitFor(() => expect(rows()).toHaveLength(2))
    await press(input(), 'Enter', { isComposing: true })
    expect(onCommit).not.toHaveBeenCalled()
    await press(input(), 'Enter')
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it('scrolls the newly active row into view on an arrow key, and not on a mouse hover', async () => {
    const scrolled = vi.fn(function (this: Element) {})
    const proto = Element.prototype as { scrollIntoView?: unknown }
    const had = Object.getOwnPropertyDescriptor(proto, 'scrollIntoView')
    proto.scrollIntoView = scrolled
    try {
      await show(editor('rgp:assignees', { items }))
      await vi.waitFor(() => expect(rows()).toHaveLength(2))
      scrolled.mockClear()
      await press(input(), 'ArrowDown')
      expect(scrolled).toHaveBeenCalledTimes(1)
      expect(scrolled.mock.contexts[0]).toBe(rows()[1])
      expect(scrolled).toHaveBeenCalledWith({ block: 'nearest' })
      scrolled.mockClear()
      await act(async () => {
        rows()[0].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      })
      expect(rows()[0].getAttribute('aria-selected')).toBe('true')
      expect(scrolled).not.toHaveBeenCalled()
    } finally {
      if (had) Object.defineProperty(proto, 'scrollIntoView', had)
      else delete proto.scrollIntoView
    }
  })

  it('does not commit a row while the list still shows the previous query', async () => {
    const onCommit = vi.fn()
    // The default two people answer every query but `gr`, which only one other person matches,
    // so that person's row proves the deferred results rendered.
    const users = (nodes: object[]) => ({ repository: { assignableUsers: { nodes } } })
    request.mockImplementation(async (_query: string, vars: { q?: string }) =>
      users(
        vars?.q === 'gr'
          ? [
              {
                id: 'U_9',
                login: 'grace-only',
                name: null,
                avatarUrl: 'https://example.test/o.png',
              },
            ]
          : [
              { id: 'U_1', login: 'ada', name: null, avatarUrl: 'https://example.test/a.png' },
              { id: 'U_2', login: 'grace', name: null, avatarUrl: 'https://example.test/g.png' },
            ],
      ),
    )
    await show(editor('rgp:assignees', { items, onCommit }))
    await vi.waitFor(() => expect(rows()).toHaveLength(2))
    // One act batch: the input event renders the new query at once, and the deferred value
    // (so the rows) catches up only when the batch ends, so Enter lands in the stale window.
    let prevented = false
    await act(async () => {
      const el = input()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, 'gr')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      el.dispatchEvent(enter)
      prevented = enter.defaultPrevented
    })
    expect(prevented).toBe(true)
    expect(onCommit).not.toHaveBeenCalled()
    await vi.waitFor(() =>
      expect(rows().map((r) => r.textContent)).toEqual([expect.stringContaining('grace-only')]),
    )
    await press(input(), 'Enter')
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit.mock.calls[0][0]).toMatchObject({ optionId: 'U_9' })
  })

  it('still commits a clicked row', async () => {
    const onCommit = vi.fn()
    await show(editor('rgp:assignees', { items, onCommit }))
    await vi.waitFor(() => expect(rows()).toHaveLength(2))
    await click(rows()[1])
    expect(onCommit.mock.calls[0][0]).toMatchObject({ optionId: 'U_2' })
  })

  it('draws each label as a pill in its own colour', async () => {
    await show(editor('rgp:labels', { items }))
    await vi.waitFor(() => expect(rows()).toHaveLength(2))
    const pills = [...host.querySelectorAll<HTMLElement>('[role=option] span[style]')]
    expect(pills.map((p) => p.textContent)).toEqual(['docs', 'bug'])
    expect(pills[0].style.background).toBe('#0075ca')
    expect(pills.map((p) => p.style.color)).toEqual([
      'var(--fgColor-white)',
      'var(--fgColor-white)',
    ])
  })

  describe('the issue search', () => {
    beforeEach(() => {
      request.mockResolvedValue({
        search: {
          nodes: [
            {
              id: 'I_2',
              number: 2,
              title: 'Second',
              repository: { nameWithOwner: 'example-org/example-repo' },
            },
            {
              id: 'I_3',
              number: 3,
              title: 'Third',
              repository: { nameWithOwner: 'example-org/example-repo' },
            },
          ],
        },
      })
    })

    it('names its input, and says what to do with plain note text, not an inline style', async () => {
      await show(editor('rgp:blockedBy', { items }))
      expect(input().getAttribute('aria-label')).toBe('Search issues')
      const note = host.querySelector('.rgp-palette-note')
      expect(note?.textContent).toBe('Type to search issues')
      expect(note?.closest('[style]')).toBeNull()
    })

    it('says so with the same note when nothing matches', async () => {
      request.mockResolvedValue({ search: { nodes: [] } })
      await show(editor('rgp:blockedBy', { items }))
      await typeInto(input(), 'zzz')
      await vi.waitFor(() =>
        expect(host.querySelector('.rgp-palette-note')?.textContent).toBe('No matching issues'),
      )
      expect(host.querySelector('.rgp-palette-note')?.closest('[style]')).toBeNull()
    })

    it('lists the matches as options, moves with the arrows and commits with Enter', async () => {
      const onCommit = vi.fn()
      await show(editor('rgp:blockedBy', { items, onCommit }))
      await typeInto(input(), 'th')
      await vi.waitFor(() => expect(rows()).toHaveLength(2))
      expect(host.querySelector('[role=listbox]')!.getAttribute('aria-label')).toBe('Blocked by')
      expect(rows().map((r) => r.getAttribute('aria-selected'))).toEqual(['true', 'false'])
      await press(input(), 'ArrowDown')
      expect(rows().map((r) => r.getAttribute('aria-selected'))).toEqual(['false', 'true'])
      await press(input(), 'Enter')
      expect(onCommit.mock.calls[0][0]).toMatchObject({ optionId: 'I_3', display: '#3' })
    })
  })
})
