import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const enqueue = vi.hoisted(() => vi.fn())
vi.mock('@/lib/write-queue', async (original) => ({
  ...(await original<typeof import('@/lib/write-queue')>()),
  enqueueWrites: enqueue,
}))

import {
  CLOSE_ISSUE,
  LOCK_ISSUE,
  PIN_ISSUE,
  type ProjectItem,
  REOPEN_ISSUE,
  UNLOCK_ISSUE,
  UNPIN_ISSUE,
} from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { selection } from '@/lib/selection-store'
import { LockBody, markBody } from '@/ui/mark-step'
import type { PaletteProps } from '@/ui/palette'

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
const ITEMS = [item(1), item(2)]
const OPEN: State[] = ['OPEN', 'OPEN']
const CLOSED: State[] = ['CLOSED', 'CLOSED']

const propsFor = (over: Partial<PaletteProps> = {}) =>
  ({
    step: { kind: 'mark' },
    items: ITEMS,
    projectId: 'PVT_1',
    selected: new Set(ITEMS.map(itemKey)),
    close: vi.fn(),
    active: 0,
    setActive: vi.fn(),
    goTo: vi.fn(),
    setBusy: vi.fn(),
    ...over,
  }) as unknown as PaletteProps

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
})

const Mark = (props: PaletteProps) => markBody(props)
const show = (node: ReturnType<typeof createElement>) => act(async () => root.render(node))
type State = NonNullable<ProjectItem['state']>
/** Gives the props' items these states, by position: the Mark step counts from them. */
const showMark = (props: PaletteProps, states: State[] = OPEN) =>
  show(
    createElement(Mark, {
      ...props,
      items: props.items.map((i, n) => ({ ...i, state: states[n] })),
    }),
  )
const labels = () =>
  [...host.querySelectorAll('[data-component="ActionList.Item.Label"]')].map((l) => l.textContent)
const click = (el: Element | undefined) => act(async () => (el as HTMLElement).click())
const row = (label: string) =>
  [...host.querySelectorAll('button, [role="option"]')].find((b) => b.textContent?.includes(label))
const queued = () => enqueue.mock.calls[0]
const tasksOf = () => queued()[0] as { query: string; variables: unknown; label: string }[]

test('Close queues one closeIssue per selected item, completed, under the Close card', async () => {
  await showMark(propsFor())
  await click(row('Close 2 open issues'))

  expect(enqueue).toHaveBeenCalledTimes(1)
  expect(tasksOf()).toEqual([
    {
      query: CLOSE_ISSUE,
      variables: { id: 'CONTENT_1', reason: 'COMPLETED' },
      label: 'Example task 1',
    },
    {
      query: CLOSE_ISSUE,
      variables: { id: 'CONTENT_2', reason: 'COMPLETED' },
      label: 'Example task 2',
    },
  ])
  expect(queued()[1]).toEqual({ title: 'Close', verb: 'Closing', exclusive: true })
})

test('Close as not planned queues the same closeIssue with the NOT_PLANNED reason', async () => {
  await showMark(propsFor())
  expect(labels()).toContain('Close 2 open issues as not planned')
  await click(row('as not planned'))

  expect(tasksOf().map((t) => [t.query, t.variables])).toEqual([
    [CLOSE_ISSUE, { id: 'CONTENT_1', reason: 'NOT_PLANNED' }],
    [CLOSE_ISSUE, { id: 'CONTENT_2', reason: 'NOT_PLANNED' }],
  ])
  expect(queued()[1]).toEqual({ title: 'Close as not planned', verb: 'Closing', exclusive: true })
  expect(CLOSE_ISSUE).toMatch(/\$reason: IssueClosedStateReason/)
  expect(CLOSE_ISSUE).toMatch(/stateReason: \$reason/)
})

test('Reopen queues one reopenIssue per selected item, with the contentId only', async () => {
  await showMark(propsFor(), CLOSED)
  await click(row('Reopen 2 closed issues'))

  expect(tasksOf().map((t) => [t.query, t.variables])).toEqual([
    [REOPEN_ISSUE, { id: 'CONTENT_1' }],
    [REOPEN_ISSUE, { id: 'CONTENT_2' }],
  ])
  expect(queued()[1]).toEqual({ title: 'Reopen', verb: 'Reopening', exclusive: true })
})

test('Pin queues one pinIssue per selected item, with the contentId only', async () => {
  await showMark(propsFor())
  await click(row('Pin issues'))

  expect(tasksOf().map((t) => [t.query, t.variables])).toEqual([
    [PIN_ISSUE, { id: 'CONTENT_1' }],
    [PIN_ISSUE, { id: 'CONTENT_2' }],
  ])
  expect(queued()[1]).toEqual({ title: 'Pin', verb: 'Pinning', exclusive: true })
})

test('Unpin queues one unpinIssue per selected item, with the contentId only', async () => {
  await showMark(propsFor())
  await click(row('Unpin issues'))

  expect(tasksOf().map((t) => [t.query, t.variables])).toEqual([
    [UNPIN_ISSUE, { id: 'CONTENT_1' }],
    [UNPIN_ISSUE, { id: 'CONTENT_2' }],
  ])
  expect(queued()[1]).toEqual({ title: 'Unpin', verb: 'Unpinning', exclusive: true })
})

test('Unlock queues one unlockLockable per selected item, with the contentId only', async () => {
  await showMark(propsFor())
  await click(row('Unlock conversations'))

  expect(tasksOf().map((t) => [t.query, t.variables])).toEqual([
    [UNLOCK_ISSUE, { id: 'CONTENT_1' }],
    [UNLOCK_ISSUE, { id: 'CONTENT_2' }],
  ])
  expect(queued()[1]).toEqual({ title: 'Unlock', verb: 'Unlocking', exclusive: true })
})

test('a Mark row queues its writes on click, with no Apply step, then closes the palette', async () => {
  const props = propsFor()
  await showMark(props)
  expect(row('Apply')).toBeUndefined()

  await click(row('Pin issues'))

  expect(enqueue).toHaveBeenCalledTimes(1)
  expect(tasksOf().map((t) => [t.query, t.variables, t.label])).toEqual([
    [PIN_ISSUE, { id: 'CONTENT_1' }, 'Example task 1'],
    [PIN_ISSUE, { id: 'CONTENT_2' }, 'Example task 2'],
  ])
  expect(queued()[1]).toEqual({ title: 'Pin', verb: 'Pinning', exclusive: true })
  expect(props.close).toHaveBeenCalledTimes(1)
  expect(props.setBusy).not.toHaveBeenCalled()
})

test('a Mark row refused by a live run shows busy and keeps the palette open', async () => {
  enqueue.mockReturnValue(false)
  const props = propsFor()
  await showMark(props)
  await click(row('Pin issues'))

  expect(props.setBusy).toHaveBeenCalledWith(true)
  expect(props.close).not.toHaveBeenCalled()
})

test('the Close, Not planned and Reopen rows hide when no selected issue is in that state', async () => {
  await showMark(propsFor(), OPEN)
  expect(labels().filter((l) => /^(Close|Reopen)/.test(l ?? ''))).toEqual([
    'Close 2 open issues',
    'Close 2 open issues as not planned',
  ])

  await showMark(propsFor(), CLOSED)
  expect(labels().filter((l) => /^(Close|Reopen)/.test(l ?? ''))).toEqual([
    'Reopen 2 closed issues',
  ])

  await showMark(propsFor(), ['OPEN', 'CLOSED'])
  expect(labels().filter((l) => /^(Close|Reopen)/.test(l ?? ''))).toEqual([
    'Close 1 open issue',
    'Close 1 open issue as not planned',
    'Reopen 1 closed issue',
  ])
})

const statusRows = () => labels().filter((l) => /^(Close|Reopen)/.test(l ?? ''))

// GitHub draws a row's leading icon from the item's Status ("Todo issue" is a half-arc
// circle with no octicon-issue-* name), so the icon can never say open or closed.
test('counts open and closed from the loaded item state, with no table to read', async () => {
  const items = [
    { ...item(1), state: 'OPEN' as const },
    { ...item(2), state: 'OPEN' as const },
    { ...item(3), state: 'CLOSED' as const },
  ]
  await show(createElement(Mark, propsFor({ items, selected: new Set(items.map(itemKey)) })))
  expect(statusRows()).toEqual([
    'Close 2 open issues',
    'Close 2 open issues as not planned',
    'Reopen 1 closed issue',
  ])
})

test('an item whose state is not loaded is counted unknown, so both directions stay offered', async () => {
  const items = [{ ...item(1), state: 'OPEN' as const }, item(2)]
  await show(createElement(Mark, propsFor({ items, selected: new Set(items.map(itemKey)) })))
  expect(statusRows()).toEqual(['Close issues', 'Close issues as not planned', 'Reopen issues'])
})

const lockFoot = () => row('Lock conversations')
const radios = () => [...host.querySelectorAll('input[type=radio]')] as HTMLInputElement[]

test('Lock defaults to No reason and queues lockLockable with no reason key', async () => {
  await show(createElement(LockBody, propsFor({ step: { kind: 'lock' } })))
  expect(
    radios().map((r) => [
      r.nextElementSibling?.textContent ?? r.parentElement?.textContent,
      r.checked,
    ]),
  ).toEqual([
    ['No reason', true],
    ['Off-topic', false],
    ['Too heated', false],
    ['Resolved', false],
    ['Spam', false],
  ])

  await click(lockFoot())

  expect(tasksOf().map((t) => t.query)).toEqual([LOCK_ISSUE, LOCK_ISSUE])
  expect(tasksOf().map((t) => t.variables)).toEqual([{ id: 'CONTENT_1' }, { id: 'CONTENT_2' }])
  expect('reason' in (tasksOf()[0].variables as object)).toBe(false)
  expect(queued()[1]).toEqual({ title: 'Lock', verb: 'Locking', exclusive: true })
})

test('Lock says how many conversations it will lock, in the singular for one', async () => {
  await show(createElement(LockBody, propsFor({ step: { kind: 'lock' } })))
  expect(host.textContent).toContain('Lock 2 conversations')
  const one = new Set([itemKey(ITEMS[0])])
  await show(createElement(LockBody, propsFor({ step: { kind: 'lock' }, selected: one })))
  expect(host.textContent).toContain('Lock 1 conversation')
  expect(host.textContent).not.toContain('Lock 1 conversations')
})

test('Lock with each of the four reasons queues that reason on every item', async () => {
  const picked: unknown[] = []
  for (const [value, label] of [
    ['OFF_TOPIC', 'Off-topic'],
    ['TOO_HEATED', 'Too heated'],
    ['RESOLVED', 'Resolved'],
    ['SPAM', 'Spam'],
  ]) {
    enqueue.mockClear()
    await show(createElement(LockBody, propsFor({ step: { kind: 'lock' } })))
    const radio = radios().find((r) => r.value === value)!
    expect(radio.parentElement?.textContent).toContain(label)
    await click(radio)
    expect(radios().find((r) => r.checked)?.value).toBe(value)
    await click(lockFoot())
    picked.push(tasksOf().map((t) => [t.query, t.variables]))
    await show(createElement('div'))
  }

  expect(picked).toEqual(
    ['OFF_TOPIC', 'TOO_HEATED', 'RESOLVED', 'SPAM'].map((reason) => [
      [LOCK_ISSUE, { id: 'CONTENT_1', reason }],
      [LOCK_ISSUE, { id: 'CONTENT_2', reason }],
    ]),
  )
})

// Selection rule (owner, Q3): the verbs that take the items out of play clear the selection;
// the others keep it, so the next verb can act on the same rows.
const selectBoth = () => {
  selection.scope(null)
  selection.clear()
  selection.setMany(ITEMS.map(itemKey), true)
}

test.each([
  ['Close', 'Close 2 open issues'],
  ['Close as not planned', 'as not planned'],
])('%s clears the selection once it is queued', async (_verb, label) => {
  selectBoth()
  await showMark(propsFor(), OPEN)
  await click(row(label))
  expect(enqueue).toHaveBeenCalledTimes(1)
  expect(selection.snapshot().size).toBe(0)
})

test('Lock clears the selection once it is queued', async () => {
  selectBoth()
  await show(createElement(LockBody, propsFor({ step: { kind: 'lock' } })))
  await click(lockFoot())
  expect(enqueue).toHaveBeenCalledTimes(1)
  expect(selection.snapshot().size).toBe(0)
})

test.each([
  ['Reopen', 'Reopen 2 closed issues', CLOSED],
  ['Pin', 'Pin issues', OPEN],
  ['Unpin', 'Unpin issues', OPEN],
  ['Unlock', 'Unlock conversations', OPEN],
])('%s keeps the selection once it is queued', async (_verb, label, icons) => {
  selectBoth()
  await showMark(propsFor(), icons)
  await click(row(label))
  expect(enqueue).toHaveBeenCalledTimes(1)
  expect(selection.snapshot().size).toBe(2)
  selection.clear()
})

test('each Mark row shows its chord letter: C for status, P for pin, L for lock', async () => {
  const hints = () =>
    Object.fromEntries(
      [...host.querySelectorAll('[role="option"]')].map((r) => [
        r.querySelector('[data-component="ActionList.Item.Label"]')?.textContent,
        r.querySelector('.rgp-kbd')?.textContent,
      ]),
    )
  await showMark(propsFor(), ['OPEN', 'CLOSED'])
  expect(hints()).toEqual({
    'Close 1 open issue': 'C',
    'Close 1 open issue as not planned': 'C',
    'Reopen 1 closed issue': 'C',
    'Pin issues': 'P',
    'Unpin issues': 'P',
    'Lock conversations': 'L',
    'Unlock conversations': 'L',
  })
})

const pr = (n: number): ProjectItem => ({ ...item(n), typename: 'PullRequest' })

test.each([
  ['Close', CLOSE_ISSUE],
  ['as not planned', CLOSE_ISSUE],
  ['Pin issues', PIN_ISSUE],
  ['Unpin issues', UNPIN_ISSUE],
])('%s sends only the issues: a selected pull request is skipped', async (label, query) => {
  const items = [item(1), pr(2)]
  await showMark(propsFor({ items, selected: new Set(items.map(itemKey)) }))
  expect(host.textContent).toContain('1 pull request in the selection will be skipped')
  await click(row(label))
  expect(tasksOf().map((t) => [t.query, (t.variables as { id: string }).id])).toEqual([
    [query, 'CONTENT_1'],
  ])
})

test('Reopen skips a selected pull request too', async () => {
  const items = [item(1), pr(2)]
  await showMark(propsFor({ items, selected: new Set(items.map(itemKey)) }), ['CLOSED', 'MERGED'])
  await click(row('Reopen'))
  expect(tasksOf().map((t) => (t.variables as { id: string }).id)).toEqual(['CONTENT_1'])
})

test('Lock and Unlock still act on pull requests, which GitHub can lock', async () => {
  const items = [item(1), pr(2)]
  const props = propsFor({ items, selected: new Set(items.map(itemKey)) })
  await showMark(props)
  await click(row('Unlock conversations'))
  expect(tasksOf().map((t) => (t.variables as { id: string }).id)).toEqual([
    'CONTENT_1',
    'CONTENT_2',
  ])

  enqueue.mockClear()
  await show(createElement(LockBody, { ...props, step: { kind: 'lock' } }))
  await click(lockFoot())
  expect(tasksOf().map((t) => (t.variables as { id: string }).id)).toEqual([
    'CONTENT_1',
    'CONTENT_2',
  ])
})

test('a verb with only pull requests selected sends nothing and claims no run', async () => {
  const items = [pr(1)]
  const props = propsFor({ items, selected: new Set(items.map(itemKey)) })
  await showMark(props, ['OPEN'])
  await click(row('Pin issues'))
  expect(enqueue).not.toHaveBeenCalled()
  expect(props.setBusy).not.toHaveBeenCalled()
  expect(props.close).not.toHaveBeenCalled()
})

test('nothing loaded: no write, no busy flag, and the not-loaded note instead', async () => {
  const props = propsFor({ items: [] })
  await showMark(props)
  expect(host.textContent).toContain('Still loading the project…')
  await click(row('Pin issues'))
  expect(enqueue).not.toHaveBeenCalled()
  expect(props.setBusy).not.toHaveBeenCalled()
})

test('Lock with nothing loaded says the project has not loaded, and sends nothing', async () => {
  const props = propsFor({ step: { kind: 'lock' }, items: [] })
  await show(createElement(LockBody, props))
  expect(host.textContent).toContain('Still loading the project…')
  await click(lockFoot())
  expect(enqueue).not.toHaveBeenCalled()
  expect(props.setBusy).not.toHaveBeenCalled()
})
