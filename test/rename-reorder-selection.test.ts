import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const enqueue = vi.hoisted(() => vi.fn())
vi.mock('@/lib/write-queue', async (original) => ({
  ...(await original<typeof import('@/lib/write-queue')>()),
  enqueueWrites: enqueue,
}))

import type { ProjectItem } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { selection } from '@/lib/selection-store'
import type { PaletteProps } from '@/ui/palette'
import { RenameBody } from '@/ui/rename-step'
import { reorderBody } from '@/ui/reorder-step'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Selection rule (owner, Q3): rename and reorder keep the selection, so the next verb can act on
 *  the same rows. */
const item = (n: number): ProjectItem => ({
  itemId: `PVTI_${n}`,
  contentId: `CONTENT_${n}`,
  number: n,
  title: `Example task ${n}`,
  typename: 'Issue',
  repo: 'example-org/example-repo',
  repoId: 'R_1',
})
const ITEMS = [item(1), item(2), item(3)]
const picked = [ITEMS[0], ITEMS[1]].map(itemKey)

const propsFor = () =>
  ({
    step: { kind: 'rename' },
    items: ITEMS,
    projectId: 'PVT_1',
    selected: new Set(picked),
    close: vi.fn(),
    active: 0,
    setActive: vi.fn(),
    goTo: vi.fn(),
    setBusy: vi.fn(),
  }) as unknown as PaletteProps

let host: HTMLElement
let root: Root

beforeEach(() => {
  enqueue.mockReset()
  enqueue.mockReturnValue(true)
  selection.scope(null)
  selection.clear()
  selection.setMany(picked, true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  selection.clear()
})

const click = (el: Element | undefined) => act(async () => (el as HTMLElement).click())
const button = (label: string) =>
  [...host.querySelectorAll('button, [role="option"]')].find((b) => b.textContent?.includes(label))

test('Rename keeps the selection once it is queued', async () => {
  const props = propsFor()
  await act(async () => root.render(createElement(RenameBody, props)))
  await click(button('Add to start'))
  const prefix = host.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(prefix, 'Q3 ')
    prefix.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(button('Rename 2 items'))

  expect(enqueue).toHaveBeenCalledTimes(1)
  expect(props.close).toHaveBeenCalledTimes(1)
  expect(selection.snapshot()).toEqual(new Set(picked))
})

test('Reorder keeps the selection once it is queued', async () => {
  const props = propsFor()
  await act(async () => root.render(reorderBody(props)))
  await click(button('Move to top'))

  expect(enqueue).toHaveBeenCalledTimes(1)
  expect(props.close).toHaveBeenCalledTimes(1)
  expect(selection.snapshot()).toEqual(new Set(picked))
})
