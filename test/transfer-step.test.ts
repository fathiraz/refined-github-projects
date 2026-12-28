import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const enqueue = vi.hoisted(() => vi.fn())
vi.mock('@/lib/write-queue', async (original) => ({
  ...(await original<typeof import('@/lib/write-queue')>()),
  enqueueWrites: enqueue,
}))
const fetchRepos = vi.hoisted(() => vi.fn())
vi.mock('@/lib/github', async (original) => ({
  ...(await original<typeof import('@/lib/github')>()),
  fetchOwnerRepos: fetchRepos,
}))

import type { ProjectItem, TransferRepo } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { selection } from '@/lib/selection-store'
import { TRANSFER_RUN } from '@/lib/transfer-plan'
import { Palette, type PaletteProps, paletteRows } from '@/ui/palette'
import { TransferBody, resetRecentRepos } from '@/ui/transfer-step'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const item = (n: number, patch: Partial<ProjectItem> = {}): ProjectItem => ({
  itemId: `PVTI_${n}`,
  contentId: `CONTENT_${n}`,
  number: n,
  title: `Example task ${n}`,
  typename: 'Issue',
  repo: 'example-org/repo-a',
  repoId: 'R_a',
  ...patch,
})
const items = (count: number) => Array.from({ length: count }, (_, i) => item(i + 1))
const keys = (list: readonly ProjectItem[]) => new Set(list.map(itemKey))
const repo = (name: string, patch: Partial<TransferRepo> = {}): TransferRepo => ({
  id: `R_${name}`,
  nameWithOwner: `example-org/${name}`,
  isPrivate: false,
  isArchived: false,
  hasIssuesEnabled: true,
  viewerPermission: 'WRITE',
  ...patch,
})
const REPOS = [
  repo('repo-a'),
  repo('repo-b'),
  repo('repo-secret', { isPrivate: true }),
  repo('repo-old', { isArchived: true }),
  repo('repo-quiet', { hasIssuesEnabled: false }),
  repo('repo-readonly', { viewerPermission: 'READ' }),
  repo('repo-triage', { viewerPermission: 'TRIAGE' }),
]

const propsFor = (all: ProjectItem[], selected: Set<string>, over: Partial<PaletteProps> = {}) =>
  ({
    step: { kind: 'transfer' },
    setStep: vi.fn(),
    query: '',
    setQuery: vi.fn(),
    fields: [],
    items: all,
    projectId: 'PVT_1',
    selected,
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

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 5 * 60_000 } } })
  enqueue.mockReset()
  enqueue.mockReturnValue(true)
  fetchRepos.mockReset()
  fetchRepos.mockResolvedValue({ repos: REPOS, truncated: false })
  resetRecentRepos()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

const wrap = (node: ReturnType<typeof createElement>) =>
  createElement(QueryClientProvider, { client }, node)
// react-query tells its observers on a zero-delay timer, so one more tick lets a
// resolved fetch reach the screen.
const tick = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
const mount = async (node: ReturnType<typeof createElement>) => {
  await act(async () => root.render(wrap(node)))
  await tick()
}
const show = (props: PaletteProps) => mount(createElement(TransferBody, props))
const buttons = () => [...host.querySelectorAll('button')]
const button = (text: string | RegExp) =>
  buttons().find((b) =>
    typeof text === 'string' ? b.textContent === text : text.test(b.textContent ?? ''),
  )!
const row = (name: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('[role="option"]')].find((o) =>
    o.textContent?.includes(name),
  )!
/** A row's visible label: a private row's "(private)" is for screen readers only. */
const visibleLabel = (o: Element | undefined) => {
  const label = o?.querySelector('[data-component="ActionList.Item.Label"]')?.cloneNode(true) as
    Element | undefined
  label?.querySelectorAll('[data-visually-hidden]').forEach((el) => el.remove())
  return label?.textContent
}
const rowNames = () => [...host.querySelectorAll('[role="option"]')].map(visibleLabel)
const click = (el: Element) => act(async () => (el as HTMLElement).click())
const text = () => host.textContent ?? ''
const banners = () => [...host.querySelectorAll<HTMLElement>('section')]
const nameOf = (el: HTMLElement) =>
  document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent
const typeInto = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
const press = (el: Element, key: string) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
/** The row the keyboard would pick: the one marked selected. */
const highlighted = () =>
  visibleLabel(
    [...host.querySelectorAll('[role="option"]')].find(
      (o) => o.getAttribute('aria-selected') === 'true',
    ),
  )

describe('the transfer step opens on a repository list', () => {
  it('titles itself Transfer N selected items and says where they go', async () => {
    const all = items(3)
    await show(propsFor(all, keys(all)))
    expect(text()).toContain('Transfer 3 selected items to another repository.')
    expect(buttons().some((b) => b.textContent === 'Cancel')).toBe(true)
    expect(button('Transfer 3 items').getAttribute('data-variant')).toBe('primary')
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('says item, not items, for one, and counts a pull request as the item it is', async () => {
    await show(propsFor(items(1), keys(items(1))))
    expect(text()).toContain('Transfer 1 selected item to another repository.')
    expect(text()).not.toContain('1 selected items')
    act(() => root.unmount())
    root = createRoot(host)
    const mixed = [item(1), item(2, { typename: 'PullRequest' })]
    await show(propsFor(mixed, keys(mixed)))
    expect(text()).toContain('Transfer 2 selected items to another repository.')
  })

  it('lists the repositories of the account that owns the selected issues', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    expect(fetchRepos).toHaveBeenCalledWith('example-org')
    expect(rowNames()).toEqual([
      'example-org/repo-a',
      'example-org/repo-b',
      'example-org/repo-secret',
      'example-org/repo-old',
      'example-org/repo-quiet',
      'example-org/repo-readonly',
      'example-org/repo-triage',
    ])
  })

  it('lists archived, issues-disabled and low-access repositories but will not take them, and marks private ones with a lock', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    expect(row('repo-secret').querySelector('svg[aria-label="Private"]')).not.toBeNull()
    expect(row('repo-b').querySelector('svg[aria-label="Private"]')).toBeNull()
    expect(row('repo-old').getAttribute('aria-disabled')).toBe('true')
    expect(row('repo-old').textContent).toContain('Archived')
    expect(row('repo-quiet').getAttribute('aria-disabled')).toBe('true')
    expect(row('repo-quiet').textContent).toContain('Issues disabled')
    expect(row('repo-readonly').getAttribute('aria-disabled')).toBe('true')
    expect(row('repo-readonly').textContent).toContain('Needs moderate access')
    expect(row('repo-triage').getAttribute('aria-disabled')).toBe('true')
    expect(row('repo-triage').textContent).toContain('Needs moderate access')
    await click(row('repo-old'))
    expect(button(/^Transfer/).disabled).toBe(true)
    expect(text()).not.toContain('What moves with the issue')
  })

  it("a private repository's row names itself private", async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    // A browser names an option from aria-labelledby: the text of each listed element, joined.
    const name = (o: Element) =>
      (o.getAttribute('aria-labelledby') ?? '')
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' ')
    expect(name(row('repo-secret'))).toContain('example-org/repo-secret')
    expect(name(row('repo-secret')).toLowerCase()).toContain('private')
    expect(name(row('repo-b'))).toContain('example-org/repo-b')
    expect(name(row('repo-b')).toLowerCase()).not.toContain('private')
  })

  it('offers a searchable list, and says so when it fails to load, is empty or has no match', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    expect(host.querySelector('input')?.getAttribute('placeholder')).toBe('Select a repository')
    await typeInto(host.querySelector('input')!, 'secret')
    expect(rowNames()).toEqual(['example-org/repo-secret'])
    await typeInto(host.querySelector('input')!, 'zzz')
    expect(rowNames()).toEqual([])
    expect(text()).toContain('No repositories match.')
    act(() => root.unmount())
    root = createRoot(host)
    client.clear()
    fetchRepos.mockRejectedValueOnce(new Error('boom'))
    await show(propsFor(all, keys(all)))
    expect(text()).toContain('Could not load repositories.')
    // The one blocking error is the surface's Banner, announced as an alert when it appears.
    expect(banners()).toHaveLength(1)
    expect(banners()[0].getAttribute('data-variant')).toBe('critical')
    expect(nameOf(banners()[0])).toBe('Could not load repositories.')
    expect(banners()[0].closest('[role="alert"]')).not.toBeNull()
    act(() => root.unmount())
    root = createRoot(host)
    client.clear()
    fetchRepos.mockResolvedValueOnce({ repos: [], truncated: false })
    await show(propsFor(all, keys(all)))
    expect(text()).toContain('No repositories found.')
  })

  it('says when the account is larger than what was read', async () => {
    const all = items(2)
    fetchRepos.mockResolvedValue({ repos: REPOS, truncated: true })
    await show(propsFor(all, keys(all)))
    expect(text()).toContain('Showing the most recently pushed repositories only.')
  })

  it('keeps the list it already has when a refresh fails, and says nothing of it', async () => {
    const all = items(2)
    client.setQueryData(['ownerRepos', 'example-org'], { repos: REPOS, truncated: false })
    fetchRepos.mockRejectedValue(new Error('boom'))
    await show(propsFor(all, keys(all)))
    await tick()
    expect(fetchRepos).toHaveBeenCalledTimes(1)
    expect(rowNames()).toHaveLength(REPOS.length)
    expect(text()).not.toContain('Could not load repositories.')
  })

  it('reads the list again on each visit, not from the five minute cache', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    act(() => root.unmount())
    root = createRoot(host)
    await show(propsFor(all, keys(all)))
    expect(fetchRepos).toHaveBeenCalledTimes(2)
  })

  it('loads the repositories of another account when the selection moves there', async () => {
    const mine = [item(1), item(2, { repo: 'other-org/repo-x', repoId: 'R_x' })]
    await show(propsFor(mine, new Set([itemKey(mine[0])])))
    expect(fetchRepos).toHaveBeenLastCalledWith('example-org')
    await show(propsFor(mine, new Set([itemKey(mine[1])])))
    expect(fetchRepos).toHaveBeenLastCalledWith('other-org')
  })

  it('offers nothing to pick when no issue is selected, only pull requests', async () => {
    const prs = [item(1, { typename: 'PullRequest' })]
    await show(propsFor(prs, keys(prs)))
    expect(text()).toContain('Select at least one issue. GitHub only transfers issues.')
    expect(fetchRepos).not.toHaveBeenCalled()
  })

  it('warns when some selected issues belong to another account', async () => {
    const all = [item(1), item(2, { repo: 'other-org/repo-x', repoId: 'R_x' })]
    await show(propsFor(all, keys(all)))
    expect(text()).toContain('1 selected issue belongs to another account and will be skipped.')
    expect(banners()).toHaveLength(0)
    const foreignNote = [...host.querySelectorAll('.rgp-step-note')].find((n) =>
      n.textContent?.includes('belongs to another account'),
    )
    expect(foreignNote).toBeTruthy()
    // It comes from the live selection, so it can appear or change before a destination is picked.
    expect(foreignNote!.closest('[role="status"]')).toBeTruthy()
    act(() => root.unmount())
    root = createRoot(host)
    const many = [...all, item(3, { repo: 'third-org/repo-y', repoId: 'R_y' })]
    await show(propsFor(many, keys(many)))
    expect(text()).toContain('2 selected issues belong to another account and will be skipped.')
  })

  it('says the project has not loaded yet while there is nothing to resolve the selection against', async () => {
    await show(propsFor([], new Set(['example-org/repo-a#1']), { projectId: undefined }))
    expect(text()).toContain('Still loading the project…')
    expect(button(/^Transfer/).disabled).toBe(true)
    expect(fetchRepos).not.toHaveBeenCalled()
  })

  it('focuses the search box when the project loads after the step opened', async () => {
    const all = items(2)
    await show(propsFor([], keys(all)))
    expect(text()).toContain('Select at least one issue.')
    expect(document.activeElement).toBe(button('Cancel'))
    await show(propsFor(all, keys(all)))
    expect(document.activeElement).toBe(host.querySelector('input'))
  })
})

describe('choosing a destination shows what will and will not move', () => {
  it('labels Confirm with the destination, adds E of N when some are skipped, and disables it when nothing is eligible', async () => {
    const all = items(3)
    await show(propsFor(all, keys(all)))
    expect(button('Transfer 3 items').disabled).toBe(true)
    await click(row('repo-b'))
    expect(button('Transfer 3 issues to example-org/repo-b').disabled).toBe(false)
    act(() => root.unmount())
    root = createRoot(host)
    const mixed = [item(1), item(2, { typename: 'PullRequest' }), item(3, { repoId: 'R_repo-b' })]
    await show(propsFor(mixed, keys(mixed)))
    await click(row('repo-b'))
    expect(button('Transfer 1 issue to example-org/repo-b (1 of 3)').disabled).toBe(false)
    act(() => root.unmount())
    root = createRoot(host)
    const same = [item(1, { repoId: 'R_repo-b' })]
    await show(propsFor(same, keys(same)))
    await click(row('repo-b'))
    expect(button(/^Transfer/).disabled).toBe(true)
    expect(text()).toContain('Nothing is left to transfer.')
    await click(button(/^Transfer/))
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('counts a mixed selection as items before a destination, since pull requests are not transferred', async () => {
    const all = [item(1), item(2, { typename: 'PullRequest' }), item(3)]
    await show(propsFor(all, keys(all)))
    expect(button('Transfer 3 items')).toBeDefined()
    expect(host.textContent).not.toContain('Transfer 3 issues')
  })

  it('names the issues that can still move, in the plural too', async () => {
    const all = [item(1), item(2), item(3, { repoId: 'R_repo-b' })]
    await show(propsFor(all, keys(all)))
    await click(row('repo-b'))
    expect(text()).toContain('The other 2 issues can still move.')
  })

  it('warns how many items cannot be transferred and how many will, with a details list of titles and reasons', async () => {
    const all = [item(1), item(2, { typename: 'PullRequest' }), item(3, { repoId: 'R_repo-b' })]
    await show(propsFor(all, new Set([...keys(all), 'example-org/repo-z#99'])))
    await click(row('repo-b'))
    expect(text()).toContain('3 items cannot be transferred to example-org/repo-b.')
    expect(text()).toContain('The other 1 issue can still move.')
    expect(banners()).toHaveLength(0)
    expect(
      [...host.querySelectorAll('.rgp-step-note')].some((n) =>
        n.textContent?.startsWith('3 items cannot be transferred'),
      ),
    ).toBe(true)
    // It appears after the user picks a destination, so it is announced.
    const skippedNote = [...host.querySelectorAll('.rgp-step-note')].find((n) =>
      n.textContent?.startsWith('3 items cannot be transferred'),
    )
    expect(skippedNote).toBeTruthy()
    expect(skippedNote!.closest('[role="status"]')).toBeTruthy()
    expect(host.querySelectorAll('.rgp-step-list-wrap li')).toHaveLength(0)
    await click(button('Show details'))
    const lines = [...host.querySelectorAll('.rgp-step-list-wrap li')].map((li) => li.textContent)
    expect(lines).toEqual([
      'Example task 2 — Pull request (GitHub only transfers issues)',
      'Example task 3 — Already in the destination repository',
      'example-org/repo-z#99 — Could not resolve item details',
    ])
    await click(button('Hide details'))
    expect(host.querySelectorAll('.rgp-step-list-wrap li')).toHaveLength(0)
  })

  it('explains what GitHub does on transfer, from its own documentation', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    await click(row('repo-b'))
    const panel = text()
    expect(panel).toContain('What moves with the issue')
    expect(panel).toContain('Comments and assignees are kept.')
    expect(panel).toContain(
      'Labels are kept when the destination has a label with the same name; milestones when it has one with the same name and due date.',
    )
    expect(panel).toContain('GitHub transfers open issues.')
    expect(panel).toContain('The old issue URL redirects to the new one.')
    expect(panel).toContain(
      'An issue in a private repository cannot be transferred to a public one.',
    )
    // Not in GitHub's documentation, so not claimed.
    expect(panel).not.toMatch(/project/i)
    expect(panel).not.toMatch(/new (issue )?number/i)
    expect(panel).not.toMatch(/closed/i)
  })

  it('reads the rules of the repositories the issues are in from the same list', async () => {
    const all = [
      item(1, { repo: 'example-org/repo-secret', repoId: 'R_repo-secret' }),
      item(2, { repo: 'example-org/repo-readonly', repoId: 'R_repo-readonly' }),
      item(3),
    ]
    await show(propsFor(all, keys(all)))
    await click(row('repo-b'))
    expect(button('Transfer 1 issue to example-org/repo-b (1 of 3)').disabled).toBe(false)
    await click(button('Show details'))
    expect(
      [...host.querySelectorAll('.rgp-step-list-wrap li')].map((li) => li.textContent),
    ).toEqual([
      'Example task 1 — A private repository issue cannot go to a public repository',
      'Example task 2 — You need moderate access to the repository the issue is in',
    ])
  })

  it('highlights the destination that was chosen', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    expect(row('repo-b').getAttribute('aria-selected')).toBe('false')
    await click(row('repo-b'))
    expect(row('repo-b').getAttribute('aria-selected')).toBe('true')
    expect(row('repo-a').getAttribute('aria-selected')).toBe('false')
  })

  it('moves to another destination without reopening', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    await click(row('repo-b'))
    await click(row('repo-secret'))
    expect(button(/^Transfer 2 issues to/).textContent).toContain('example-org/repo-secret')
  })
})

describe('Confirm', () => {
  it('enqueues exactly the snapshot, once, as a Transfer run, then closes and clears the selection', async () => {
    const clear = vi.spyOn(selection, 'clear')
    const all = items(2)
    const props = propsFor(all, keys(all))
    await show(props)
    await click(row('repo-b'))
    await click(button('Transfer 2 issues to example-org/repo-b'))
    expect(enqueue).toHaveBeenCalledTimes(1)
    const [tasks, run] = enqueue.mock.calls[0]
    expect(run).toEqual(TRANSFER_RUN)
    expect(tasks.map((t: { variables: unknown }) => t.variables)).toEqual([
      { id: 'CONTENT_1', repo: 'R_repo-b' },
      { id: 'CONTENT_2', repo: 'R_repo-b' },
    ])
    expect(props.close).toHaveBeenCalledTimes(1)
    expect(clear).toHaveBeenCalledTimes(1)
  })

  it('sends only the eligible issues and leaves the skipped ones alone', async () => {
    const all = [item(1), item(2, { typename: 'PullRequest' })]
    await show(propsFor(all, keys(all)))
    await click(row('repo-b'))
    await click(button(/^Transfer 1 issue/))
    expect(enqueue.mock.calls[0][0].map((t: { label: string }) => t.label)).toEqual([
      'Example task 1',
    ])
  })

  it('stays open and flags the busy run when the queue refuses', async () => {
    enqueue.mockReturnValue(false)
    const clear = vi.spyOn(selection, 'clear')
    const all = items(2)
    const props = propsFor(all, keys(all))
    await show(props)
    await click(row('repo-b'))
    await click(button(/^Transfer 2 issues to/))
    expect(props.setBusy).toHaveBeenCalledWith(true)
    expect(props.close).not.toHaveBeenCalled()
    expect(clear).not.toHaveBeenCalled()
  })

  it('does not remember a destination whose transfer never started', async () => {
    enqueue.mockReturnValue(false)
    const all = items(2)
    await show(propsFor(all, keys(all)))
    await click(row('repo-secret'))
    await click(button(/^Transfer 2 issues to/))
    act(() => root.unmount())
    root = createRoot(host)
    await show(propsFor(all, keys(all)))
    expect(rowNames()[0]).toBe('example-org/repo-a')
    expect(text()).not.toContain('Recent')
  })
})

describe('a stale snapshot never transfers', () => {
  it('disables Confirm when a different issue replaces one of the same count', async () => {
    const all = items(4)
    await show(propsFor(all, new Set([itemKey(all[0]), itemKey(all[1])])))
    await click(row('repo-b'))
    expect(button(/^Transfer 2 issues to/).disabled).toBe(false)
    await show(propsFor(all, new Set([itemKey(all[0]), itemKey(all[2])])))
    expect(text()).toContain('The selection changed. Pick a destination again to review.')
    const staleNote = [...host.querySelectorAll('.rgp-step-note')].find((n) =>
      n.textContent?.startsWith('The selection changed.'),
    )
    expect(staleNote).toBeTruthy()
    expect(staleNote!.closest('[role="status"]')).toBeTruthy()
    expect(banners()).toHaveLength(0)
    expect(button(/^Transfer 2 issues to/).disabled).toBe(true)
    await click(button(/^Transfer 2 issues to/))
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('reviews the new selection once a destination is picked again', async () => {
    const all = items(4)
    await show(propsFor(all, new Set([itemKey(all[0]), itemKey(all[1])])))
    await click(row('repo-b'))
    await show(propsFor(all, new Set([itemKey(all[0]), itemKey(all[2])])))
    await click(row('repo-b'))
    expect(text()).not.toContain('The selection changed.')
    await click(button(/^Transfer 2 issues to/))
    expect(enqueue.mock.calls[0][0].map((t: { label: string }) => t.label)).toEqual([
      'Example task 1',
      'Example task 3',
    ])
  })

  it('disables Confirm when another project is open', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    await click(row('repo-b'))
    await show(propsFor(all, keys(all), { projectId: 'PVT_2' }))
    expect(button(/^Transfer 2 issues to/).disabled).toBe(true)
  })

  it('sends the list it showed even if more items load afterwards', async () => {
    const all = items(3)
    const selected = keys(all)
    await show(propsFor(all.slice(0, 2), selected))
    await click(row('repo-b'))
    await show(propsFor(all, selected))
    await click(button(/^Transfer 2 issues to/))
    expect(enqueue.mock.calls[0][0]).toHaveLength(2)
  })
})

describe('the list works from the keyboard', () => {
  it('is a combobox over options that are not Tab stops', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    const input = host.querySelector('input')!
    expect(input.getAttribute('role')).toBe('combobox')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(input.getAttribute('aria-controls')).toBe(host.querySelector('[role="listbox"]')!.id)
    expect(input.getAttribute('aria-activedescendant')).toBe(row('repo-a').id)
    for (const option of host.querySelectorAll('[role="option"]')) {
      expect(option.getAttribute('tabindex')).toBe('-1')
    }
  })

  it('moves through the rows with the arrow keys, skipping rows it cannot take, and picks with Enter', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    const input = host.querySelector('input')!
    expect(highlighted()).toBe('example-org/repo-a')
    await press(input, 'ArrowDown')
    expect(highlighted()).toBe('example-org/repo-b')
    await press(input, 'ArrowDown')
    expect(highlighted()).toBe('example-org/repo-secret')
    // The four rows after it are archived, issues-disabled or below moderate access.
    await press(input, 'ArrowDown')
    expect(highlighted()).toBe('example-org/repo-secret')
    await press(input, 'ArrowUp')
    expect(highlighted()).toBe('example-org/repo-b')
    expect(input.getAttribute('aria-activedescendant')).toBe(row('repo-b').id)
    await press(input, 'Enter')
    expect(button('Transfer 2 issues to example-org/repo-b').disabled).toBe(false)
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('starts from the first row it can take again when the search changes', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    const input = host.querySelector('input')!
    await press(input, 'ArrowDown')
    await press(input, 'ArrowDown')
    expect(highlighted()).toBe('example-org/repo-secret')
    await typeInto(input, 'repo')
    expect(highlighted()).toBe('example-org/repo-a')
  })

  it('does nothing on Enter when only rows it cannot take are left', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    const input = host.querySelector('input')!
    await typeInto(input, 'old')
    expect(rowNames()).toEqual(['example-org/repo-old'])
    expect(highlighted()).toBeUndefined()
    expect(input.getAttribute('aria-activedescendant')).toBeNull()
    await press(input, 'Enter')
    expect(text()).not.toContain('What moves with the issue')
  })
})

describe('recent destinations', () => {
  it('pins the last destinations first while the box is empty', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    await click(row('repo-secret'))
    await click(button(/^Transfer 2 issues to/))
    act(() => root.unmount())
    root = createRoot(host)
    await show(propsFor(all, keys(all)))
    expect(rowNames()[0]).toBe('example-org/repo-secret')
    expect(text()).toContain('Recent')
    await typeInto(host.querySelector('input')!, 'repo')
    expect(text()).not.toContain('Recent')
  })
})

describe('leaving the step', () => {
  it('goes back to the palette root on Cancel and on Escape', async () => {
    const all = items(2)
    const props = propsFor(all, keys(all))
    await show(props)
    await click(button('Cancel'))
    expect(props.goTo).toHaveBeenLastCalledWith({ kind: 'root' })
    ;(props.goTo as ReturnType<typeof vi.fn>).mockClear()
    // Esc is the palette's, from any focus inside the step.
    await mount(createElement(Palette, props))
    act(() => {
      host
        .querySelector('.rgp-transfer input')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(props.goTo).toHaveBeenLastCalledWith({ kind: 'root' })
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('starts with the search box focused', async () => {
    const all = items(2)
    await show(propsFor(all, keys(all)))
    expect(document.activeElement).toBe(host.querySelector('input'))
  })
})

describe('the palette routes to it', () => {
  it('lists Transfer issues as an action once something is selected, and not before', () => {
    const actions = (count: number) =>
      paletteRows([], '', [], count).flatMap((r) => (r.kind === 'action' ? [r.action] : []))
    const labels = (count: number) => actions(count).map((a) => a.label)
    expect(labels(0)).not.toContain('Transfer issues')
    expect(labels(1)).toContain('Transfer issues')
    expect(labels(5)).toContain('Transfer issues')
    expect(labels(2).indexOf('Transfer issues')).toBeLessThan(labels(2).indexOf('Remove from project'))
    expect(actions(1).find((a) => a.label === 'Transfer issues')).toMatchObject({
      kind: 'transfer',
      kbd: 'T',
    })
  })

  it('renders the transfer step under a Transfer heading', async () => {
    const all = items(2)
    await mount(createElement(Palette, propsFor(all, keys(all))))
    expect(host.querySelector('.rgp-palette-heading')?.textContent).toBe('Transfer')
    expect(host.querySelector('.rgp-palette-transfer')).not.toBeNull()
    expect(text()).toContain('Transfer 2 selected items')
  })
})
