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
vi.mock('@/lib/github', async (original) => ({
  ...(await original<typeof import('@/lib/github')>()),
  fetchItemValues: () => new Promise(() => {}),
}))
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
  ],
}))
vi.mock('@/lib/use-project-fields', () => ({ useProjectFields: () => project }))

import { itemKey } from '@/lib/project-table-dom'
import { queryClient } from '@/lib/query-client'
import { selection } from '@/lib/selection-store'
import { SelectionBar } from '@/ui/selection-bar'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root

beforeEach(async () => {
  enqueue.mockReset()
  enqueue.mockReturnValue(true)
  selection.scope(null)
  selection.clear()
  selection.setMany([itemKey(project.items[0] as never)], true)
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

const input = () => host.querySelector('input')!
const press = (key: string, target: EventTarget = input(), init: KeyboardEventInit = {}) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }))
  })
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), text)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })

/** Stages Status = Todo: the field row, then its first option. */
function stageStatus() {
  type('Status')
  press('Enter')
  press('Enter')
}

describe('Enter in the selection bar', () => {
  it('applies the staged edit once the palette is closed', () => {
    stageStatus()
    press('Escape')
    expect(enqueue).not.toHaveBeenCalled()
    press('Enter')
    expect(enqueue).toHaveBeenCalledTimes(1)
  })

  it('does nothing in the export step, which has no rows: no writes, selection kept', () => {
    stageStatus()
    press('v', document.body, { metaKey: true, shiftKey: true })
    expect(host.querySelector('.rgp-palette-export')).not.toBeNull()
    press('Enter')
    expect(enqueue).not.toHaveBeenCalled()
    expect(selection.snapshot().has(itemKey(project.items[0] as never))).toBe(true)
  })

  it('does nothing in the random assign step: Apply is the only way to queue its writes', () => {
    stageStatus()
    press('a', document.body, { metaKey: true, shiftKey: true })
    expect(host.querySelector('.rgp-palette-assign')).not.toBeNull()
    press('Enter')
    expect(enqueue).not.toHaveBeenCalled()
    expect(selection.snapshot().has(itemKey(project.items[0] as never))).toBe(true)
  })
})
