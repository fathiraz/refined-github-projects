import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const enqueue = vi.hoisted(() => vi.fn())
vi.mock('@/lib/write-queue', async (original) => ({
  ...(await original<typeof import('@/lib/write-queue')>()),
  enqueueWrites: enqueue,
}))
const request = vi.hoisted(() => vi.fn())
vi.mock('@/lib/query-client', async (original) => ({
  ...(await original<typeof import('@/lib/query-client')>()),
  request,
}))
vi.mock('@/lib/github', async (original) => ({
  ...(await original<typeof import('@/lib/github')>()),
  fetchItemValues: () => new Promise(() => {}),
}))
// The bar reads the token status; these tests are about the bar, so a token is saved.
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
  fields: [],
  items: [
    {
      itemId: 'PVTI_1',
      contentId: 'I_1',
      number: 1,
      title: 'Plan the launch',
      typename: 'Issue',
      repo: 'example-org/example-repo',
      repoId: 'R_1',
    },
  ],
}))
vi.mock('@/lib/use-project-fields', () => ({ useProjectFields: () => project }))

import {
  ADD_BLOCKED_BY,
  ADD_SUB_ISSUE,
  ADD_TO_PROJECT,
  CREATE_ISSUE,
  UPDATE_ISSUE_TYPE,
  UPDATE_ITEM_FIELD,
} from '@/lib/github'
import { palette } from '@/lib/palette-store'
import { itemKey } from '@/lib/project-table-dom'
import { selection } from '@/lib/selection-store'
import { SelectionBar } from '@/ui/selection-bar'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const KEY = itemKey(project.items[0] as never)

/** What `ITEM_DETAILS` returns for the one selected issue: every carried-over
 *  section present, so each default shows up as a row. */
const reply = (content: Record<string, unknown> = {}) => ({
  node: {
    id: 'PVTI_1',
    content: {
      id: 'I_1',
      number: 1,
      title: 'Plan the launch',
      body: 'Source body',
      state: 'OPEN',
      repository: { id: 'R_1', nameWithOwner: 'example-org/example-repo' },
      assignees: { nodes: [{ id: 'U_1', login: 'ada', avatarUrl: 'https://example.test/a.png' }] },
      labels: { nodes: [{ id: 'LA_1', name: 'docs', color: '0075ca' }] },
      issueType: { id: 'IT_1', name: 'Bug', color: 'RED' },
      milestone: null,
      parent: {
        id: 'I_9',
        number: 9,
        title: 'Parent',
        repository: { nameWithOwner: 'example-org/example-repo' },
      },
      subIssuesSummary: { total: 0, completed: 0 },
      subIssues: { nodes: [] },
      blockedBy: { totalCount: 1, nodes: [{ id: 'I_12', number: 12, title: 'Blocker' }] },
      blocking: { totalCount: 1, nodes: [{ id: 'I_13', number: 13, title: 'Blocked' }] },
      ...content,
    },
    fieldValues: {
      nodes: [
        {
          name: 'Todo',
          optionId: 'O_todo',
          color: 'GRAY',
          field: { id: 'F_status', name: 'Status', dataType: 'SINGLE_SELECT' },
        },
      ],
    },
  },
})

let host: HTMLElement
let root: Root
let client: QueryClient

beforeEach(async () => {
  palette.set(null)
  enqueue.mockReset()
  enqueue.mockReturnValue(true)
  request.mockReset()
  request.mockResolvedValue(reply())
  selection.scope(null)
  selection.clear()
  selection.setMany([KEY], true)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () =>
    root.render(createElement(QueryClientProvider, { client }, createElement(SelectionBar))),
  )
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  client.clear()
})

const tick = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
const openDialog = async () => {
  act(() => palette.set({ kind: 'duplicate' }))
  await vi.waitFor(() => expect(dialog()?.querySelector('.rgp-dup-loading')).toBeNull())
  await tick()
}
const dialog = () => document.querySelector('[role=dialog]')
const subtitle = () => dialog()?.querySelector('.stub-dialog-subtitle')?.textContent
const titleInput = () =>
  dialog()?.querySelector<HTMLInputElement>('.rgp-dup-dialog input:not([type=checkbox])')
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click())
const button = (text: string | RegExp) =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find((b) =>
    typeof text === 'string' ? b.textContent === text : text.test(b.textContent ?? ''),
  )
const labelOf = (box: Element) => dialog()?.querySelector(`label[for="${box.id}"]`)?.textContent
const rowBoxes = () => [
  ...(dialog()?.querySelectorAll<HTMLInputElement>('.rgp-dup-grid input[type=checkbox]') ?? []),
]
const rowOf = (text: string) => rowBoxes().find((b) => labelOf(b)?.startsWith(text))
const rowsOn = () => Object.fromEntries(rowBoxes().map((b) => [labelOf(b), b.checked]))
const summary = () => dialog()?.querySelector('.rgp-dup-summary')?.textContent
const moreBox = () =>
  [...(dialog()?.querySelectorAll<HTMLInputElement>('input[type=checkbox]') ?? [])].find(
    (b) => labelOf(b) === 'Create more',
  )
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(() => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
const escape = () =>
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
const queued = () =>
  enqueue.mock.calls[0][0] as {
    query: string
    variables: unknown
    label: string
    onData?: (d: unknown) => void
  }[]
const vars = (t: { variables: unknown }) =>
  typeof t.variables === 'function' ? (t.variables as () => unknown)() : t.variables

test('a duplicate starts from the source defaults: a (copy) title, with the description, assignees, labels, issue type and fields carried over and the parent left off', async () => {
  await openDialog()
  expect(titleInput()?.value).toBe('Plan the launch (copy)')
  expect(rowsOn()).toMatchObject({
    Description: true,
    'Assignees (1)': true,
    'Labels (1)': true,
    'Issue type Bug': true,
    'Fields (1)': true,
    'Parent #9 Parent': false,
  })

  await click(button('Duplicate'))

  const tasks = queued()
  expect(tasks[0].query).toBe(CREATE_ISSUE)
  expect(tasks[0].variables).toEqual({
    repo: 'R_1',
    title: 'Plan the launch (copy)',
    body: 'Source body',
    assignees: ['U_1'],
    labels: ['LA_1'],
  })
  tasks[0].onData?.({ createIssue: { issue: { id: 'I_new' } } })
  tasks[1].onData?.({ addProjectV2ItemById: { item: { id: 'PVTI_new' } } })
  expect(tasks.map((t) => t.query)).toEqual([
    CREATE_ISSUE,
    ADD_TO_PROJECT,
    UPDATE_ISSUE_TYPE,
    UPDATE_ITEM_FIELD,
  ])
  expect(vars(tasks[2])).toEqual({ id: 'I_new', type: 'IT_1' })
  expect(vars(tasks[3])).toMatchObject({ item: 'PVTI_new', field: 'F_status' })
})

const linkVars = (tasks: ReturnType<typeof queued>) => {
  tasks[0].onData?.({ createIssue: { issue: { id: 'I_new' } } })
  return tasks
    .filter((t) => t.query === ADD_BLOCKED_BY || t.query === ADD_SUB_ISSUE)
    .map((t) => [t.query === ADD_SUB_ISSUE ? 'parent' : 'blocked', vars(t)])
}

test('the relationships start off, the subtitle says to choose, and they are copied only once ticked', async () => {
  await openDialog()
  expect(subtitle()).toBe('Choose what to copy.')
  expect(rowsOn()).toMatchObject({
    'Blocked by (1)': false,
    'Blocking (1)': false,
    'Parent #9 Parent': false,
  })
  expect(summary()).toBe('Copying: 5 of 8 sections')

  await click(moreBox())
  await click(button('Duplicate'))
  expect(linkVars(queued())).toEqual([])

  for (const label of ['Parent', 'Blocked by', 'Blocking']) await click(rowOf(label))
  await click(button('Duplicate'))
  expect(linkVars(enqueue.mock.calls[1][0])).toHaveLength(3)
})

test('ticked relationships link the copy to the source parent and keep Blocked by and Blocking in the source direction', async () => {
  await openDialog()
  for (const label of ['Parent', 'Blocked by', 'Blocking']) await click(rowOf(label))
  await click(button('Duplicate'))

  expect(linkVars(queued())).toEqual([
    ['parent', { parent: 'I_9', child: 'I_new' }],
    ['blocked', { id: 'I_new', blocker: 'I_12' }],
    ['blocked', { id: 'I_13', blocker: 'I_new' }],
  ])
})

test('the summary reads Everything when every row is on, Nothing when none is, otherwise N of M sections', async () => {
  await openDialog()
  for (const label of ['Parent', 'Blocked by', 'Blocking']) await click(rowOf(label))
  expect(summary()).toBe('Copying: everything')

  for (const label of [
    'Description',
    'Assignees',
    'Labels',
    'Issue type',
    'Fields',
    'Parent',
    'Blocked by',
    'Blocking',
  ])
    await click(rowOf(label))
  expect(summary()).toBe('Copying: nothing')

  await click(rowOf('Labels'))
  expect(summary()).toBe('Copying: 1 of 8 sections')
})

test('an unticked Parent row keeps the summary from saying Everything', async () => {
  request.mockResolvedValue(
    reply({ blockedBy: { totalCount: 0, nodes: [] }, blocking: { totalCount: 0, nodes: [] } }),
  )
  await openDialog()
  expect(rowsOn()['Parent #9 Parent']).toBe(false)
  expect(summary()).toBe('Copying: 5 of 6 sections')

  await click(rowOf('Parent'))
  expect(summary()).toBe('Copying: everything')
})

test('an edited description is the body the copy is created with', async () => {
  await openDialog()
  await click(button(/^Edit description/))
  const body = dialog()!.querySelector('textarea') as HTMLTextAreaElement
  expect(body.value).toBe('Source body')
  await type(body, 'Rewritten body')
  await click(button('Add'))
  expect(button(/^Edit description/)).toBeDefined()

  await click(button('Duplicate'))

  expect(queued()[0].variables).toMatchObject({ body: 'Rewritten body' })
})

test('Escape closes the duplicate dialog and leaves the selection and the queue alone', async () => {
  await openDialog()
  expect(dialog()).not.toBeNull()

  await escape()

  expect(dialog()).toBeNull()
  expect(selection.snapshot().has(KEY)).toBe(true)
  expect(enqueue).not.toHaveBeenCalled()
})

test('Create more keeps the dialog open and the selection, re-armed to the source defaults', async () => {
  await openDialog()
  await click(moreBox())
  await type(titleInput()!, 'Edited title')
  await click(rowOf('Labels'))
  await click(rowOf('Blocked by'))
  expect(titleInput()?.value).toBe('Edited title')

  await click(button('Duplicate'))

  expect(enqueue).toHaveBeenCalledTimes(1)
  expect(dialog()).not.toBeNull()
  expect(selection.snapshot().has(KEY)).toBe(true)
  expect(titleInput()?.value).toBe('Plan the launch (copy)')
  expect(rowsOn()).toMatchObject({ 'Labels (1)': true, 'Blocked by (1)': false, 'Blocking (1)': false })

  await click(button('Duplicate'))
  expect(enqueue).toHaveBeenCalledTimes(2)
})

test('without Create more a duplicate closes the dialog and keeps the selection', async () => {
  await openDialog()
  await click(button('Duplicate'))

  expect(enqueue).toHaveBeenCalledTimes(1)
  expect(dialog()).toBeNull()
  expect(selection.snapshot().has(KEY)).toBe(true)
})

test('a failed details read, or a pull request, shows the error view in place of the form, and Close keeps the selection', async () => {
  const cases: [() => void, string][] = [
    [() => request.mockRejectedValue(new Error('GitHub is down')), 'GitHub is down'],
    // A pull request or a draft matches no `... on Issue` fragment: its content is `{}`.
    [
      () =>
        request.mockResolvedValue({
          node: { id: 'PVTI_1', content: {}, fieldValues: { nodes: [] } },
        }),
      'Item is not a supported type (must be a GitHub Issue)',
    ],
  ]
  for (const [arrange, message] of cases) {
    client.clear()
    arrange()
    await openDialog()

    expect(subtitle()).toBe("Couldn't load this item. Close and try again.")
    expect(dialog()!.querySelector('section[data-variant=critical]')?.textContent).toBe(message)
    expect(dialog()!.querySelectorAll('section')).toHaveLength(1)
    expect(dialog()!.querySelector('section')?.closest('[role=alert]')).not.toBeNull()
    expect(dialog()!.querySelector('.rgp-dup-dialog')).toBeNull()
    expect(button('Duplicate')).toBeUndefined()
    expect(dialog()!.querySelector('input')).toBeNull()

    await click(button('Close'))

    expect(dialog()).toBeNull()
    expect(selection.snapshot().has(KEY)).toBe(true)
    expect(enqueue).not.toHaveBeenCalled()
  }
})

test('an error with no message reads the plain could-not-load sentence', async () => {
  request.mockRejectedValue(new Error(''))
  await openDialog()

  expect(dialog()!.querySelector('section[data-variant=critical]')?.textContent).toBe("Couldn't load this item. Close and try again.")
})

test('an error with no message says the sentence once, not in both the subtitle and the alert', async () => {
  request.mockRejectedValue(new Error(''))
  await openDialog()

  const sentence = "Couldn't load this item. Close and try again."
  expect(dialog()!.textContent!.split(sentence)).toHaveLength(2)
})

test('a refetch that fails after a good read keeps the form and the edited title', async () => {
  await openDialog()
  await type(titleInput()!, 'My own title')

  request.mockRejectedValue(new Error('GitHub is down'))
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['itemDetails', 'PVTI_1'] })
  })
  await tick()

  expect(titleInput()?.value).toBe('My own title')
  expect(dialog()!.querySelector('section')).toBeNull()
  expect(subtitle()).not.toBe("Couldn't load this item. Close and try again.")
})

test('a blank title disables Duplicate, so no untitled issue is queued', async () => {
  await openDialog()
  await type(titleInput()!, '   ')
  expect(button('Duplicate')?.hasAttribute('disabled')).toBe(true)
  await click(button('Duplicate'))
  expect(enqueue).not.toHaveBeenCalled()
})

test('each copy row is a checkbox named by its label, Parent is one of them, and none is a toggle button', async () => {
  await openDialog()
  expect(rowBoxes().map((b) => [labelOf(b), b.type, b.checked])).toEqual([
    ['Description', 'checkbox', true],
    ['Assignees (1)', 'checkbox', true],
    ['Labels (1)', 'checkbox', true],
    ['Issue type Bug', 'checkbox', true],
    ['Fields (1)', 'checkbox', true],
    ['Blocked by (1)', 'checkbox', false],
    ['Blocking (1)', 'checkbox', false],
    ['Parent #9 Parent', 'checkbox', false],
  ])
  expect(dialog()!.querySelector('[aria-pressed]')).toBeNull()
  expect(dialog()!.querySelector('.rgp-dup-row')).toBeNull()

  await click(rowOf('Parent'))
  expect(rowOf('Parent')!.checked).toBe(true)
})

test('one Dialog shell holds the loading view, the error view and the form', async () => {
  request.mockReturnValue(new Promise(() => {}))
  act(() => palette.set({ kind: 'duplicate' }))
  await tick()
  expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1)
  expect(dialog()!.querySelector('.rgp-dup-loading')).not.toBeNull()

  act(() => palette.set(null))
  client.clear()
  request.mockRejectedValue(new Error('GitHub is down'))
  await openDialog()
  expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1)
  expect(dialog()!.querySelector('section[data-variant=critical]')).not.toBeNull()

  act(() => palette.set(null))
  client.clear()
  request.mockResolvedValue(reply())
  await openDialog()
  expect(document.querySelectorAll('[role=dialog]')).toHaveLength(1)
  expect(dialog()!.querySelector('.rgp-dup-dialog')).not.toBeNull()

  const source = readFileSync(resolve(process.cwd(), 'src/ui/duplicate-dialog.tsx'), 'utf8')
  expect(source.match(/<Dialog\b/g)).toHaveLength(1)
})
