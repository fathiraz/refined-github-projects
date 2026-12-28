import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)

import { NATIVE_FIELDS } from '@/lib/field-kinds'
import { FieldEditor } from '@/ui/field-editor'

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
  const group = () => host.querySelector('.rgp-target-toggle > div')!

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
