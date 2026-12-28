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
const request = vi.hoisted(() => vi.fn())
vi.mock('@/lib/query-client', async (original) => ({
  ...(await original<typeof import('@/lib/query-client')>()),
  request,
}))
// The bar reads the token status; these tests are about the edits, so a token is saved.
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
  // Deliberately out of A to Z order, and with types the picker must not offer.
  fields: [
    {
      id: 'F_status',
      name: 'Status',
      dataType: 'SINGLE_SELECT',
      options: [{ id: 'O_todo', name: 'Todo' }],
    },
    {
      id: 'F_sprint',
      name: 'Sprint',
      dataType: 'ITERATION',
      options: [{ id: 'IT_15', name: 'Sprint 15', startDate: '2026-12-21', duration: 14 }],
    },
    { id: 'F_zeta', name: 'Zeta', dataType: 'TEXT', options: [] },
    { id: 'F_est', name: 'Estimate', dataType: 'NUMBER', options: [] },
    { id: 'F_due', name: 'Due', dataType: 'DATE', options: [] },
    { id: 'F_title', name: 'Title', dataType: 'TITLE', options: [] },
    { id: 'F_ms', name: 'Milestone', dataType: 'MILESTONE', options: [] },
    { id: 'F_rev', name: 'Reviewers', dataType: 'REVIEWERS', options: [] },
    { id: 'F_pr', name: 'Linked pull requests', dataType: 'LINKED_PULL_REQUESTS', options: [] },
    { id: 'F_repo', name: 'Repository', dataType: 'REPOSITORY', options: [] },
  ],
  items: [] as unknown[],
}))
vi.mock('@/lib/use-project-fields', () => ({ useProjectFields: () => project }))

import {
  ADD_ASSIGNEES,
  ADD_BLOCKED_BY,
  ADD_COMMENT,
  ADD_LABELS,
  ADD_SUB_ISSUE,
  REMOVE_BLOCKED_BY,
  REPO_ASSIGNEES,
  REPO_ISSUE_TYPES,
  REPO_LABELS,
  SEARCH_ISSUES,
  UPDATE_ISSUE_BODY,
  UPDATE_ISSUE_TYPE,
  UPDATE_ITEM_FIELD,
  UPDATE_ISSUE_TITLE,
  UPDATE_ITEM_POSITION,
  UPDATE_PR_BODY,
  UPDATE_PR_TITLE,
  fetchProject,
} from '@/lib/github'
import { palette } from '@/lib/palette-store'
import { itemKey } from '@/lib/project-table-dom'
import { queryClient } from '@/lib/query-client'
import { selection } from '@/lib/selection-store'
import { fetchRepoOptions } from '@/ui/field-editor'
import { BUSY_MESSAGE, paletteRows } from '@/ui/palette'
import { RowHovercard } from '@/ui/row-hovercard'
import { SelectionBar } from '@/ui/selection-bar'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const REPO = 'example-org/example-repo'
const item = (n: number, typename = 'Issue', repo = REPO, repoId = 'R_1') => ({
  itemId: `PVTI_${repoId}_${n}`,
  contentId: `C_${repoId}_${n}`,
  number: n,
  title: `Example task ${n}`,
  typename,
  repo,
  repoId,
})
const ISSUE_1 = item(1)
const ISSUE_2 = item(2)
const PR_3 = item(3, 'PullRequest')

let host: HTMLElement
let root: Root

const select = (...items: { repo: string; number: number }[]) => {
  selection.clear()
  selection.setMany(items.map(itemKey), true)
}

beforeEach(async () => {
  palette.set(null)
  enqueue.mockReset()
  enqueue.mockReturnValue(true)
  request.mockReset()
  project.items = [ISSUE_1, ISSUE_2, PR_3]
  selection.scope(null)
  select(ISSUE_1, ISSUE_2)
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

const bar = () => host.querySelector<HTMLInputElement>('.rgp-bar-input')!
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))))
const setValue = (el: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  act(() => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
const press = (key: string) =>
  act(() => {
    bar().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
const click = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
const buttons = (text: string) =>
  [...host.querySelectorAll('button')].filter((b) => b.textContent?.startsWith(text))
const options = () => [...host.querySelectorAll<HTMLElement>('[role="option"]')]
/** A picker's spinner or empty line: the element right under its search box. */
const pickerNote = () => host.querySelector('.rgp-target-search')!.nextElementSibling!
const optionText = () => options().map((o) => o.textContent)
const optionOf = (text: string) => options().find((o) => o.textContent?.includes(text))!
const palettes = () => host.querySelector('.rgp-palette')?.textContent ?? ''

/** Types the field's name into the bar and opens it, as a person would. */
async function openField(name: string) {
  await setValue(bar(), name)
  await press('Enter')
  await settle()
}
/** Opens a repository-scoped or issue-search picker and picks the option that matches. */
async function pick(field: string, option: string, search?: string, mode?: string) {
  await openField(field)
  if (mode) await click(buttons(mode)[0])
  if (search) {
    await setValue(host.querySelector<HTMLInputElement>('.rgp-target-search input')!, search)
    await settle()
  }
  await click(optionOf(option))
}
const apply = () => click(buttons('Apply to')[0])
const written = () => enqueue.mock.calls[0][0] as { query: string; variables: unknown }[]

describe('labels, assignees and issue types', () => {
  it('lists the repository labels in their colours and adds the picked one to every selected issue', async () => {
    request.mockImplementation(async (q: string) => ({
      repository: {
        labels: {
          nodes:
            q === REPO_LABELS
              ? [
                  { id: 'L_bug', name: 'bug', color: 'd73a4a' },
                  { id: 'L_ok', name: 'ready', color: '0e8a16' },
                ]
              : [],
        },
      },
    }))
    await openField('Labels')
    expect(optionText()).toEqual(['bug', 'ready'])
    expect(request.mock.calls[0][1]).toMatchObject({ owner: 'example-org', name: 'example-repo' })
    // Primer's label token takes the colour as its red, green and blue channels.
    const channels = (el: Element) =>
      ['r', 'g', 'b'].map((c) =>
        el.querySelector<HTMLElement>('[class*="IssueLabel"]')!.style.getPropertyValue(`--label-${c}`),
      )
    expect(channels(optionOf('bug'))).toEqual(['215', '58', '74'])
    expect(channels(optionOf('ready'))).not.toEqual(channels(optionOf('bug')))
    await click(optionOf('bug'))
    await apply()
    expect(written()).toEqual([
      { query: ADD_LABELS, variables: { id: 'C_R_1_1', ids: ['L_bug'] }, label: 'Example task 1' },
      { query: ADD_LABELS, variables: { id: 'C_R_1_2', ids: ['L_bug'] }, label: 'Example task 2' },
    ])
  })

  it('lists the repository assignable users by login and adds the picked one to every selected issue', async () => {
    request.mockImplementation(async () => ({
      repository: {
        assignableUsers: {
          nodes: [
            {
              id: 'U_1',
              login: 'example-user-1',
              name: 'Example One',
              avatarUrl: 'https://avatars.example.com/u/1',
            },
          ],
        },
      },
    }))
    await openField('Assignees')
    expect(optionText()).toEqual(['example-user-1'])
    await click(optionOf('example-user-1'))
    expect(host.querySelector('.rgp-chip-value')!.textContent).toContain('example-user-1')
    await apply()
    expect(written().map((w) => [w.query, w.variables])).toEqual([
      [ADD_ASSIGNEES, { id: 'C_R_1_1', ids: ['U_1'] }],
      [ADD_ASSIGNEES, { id: 'C_R_1_2', ids: ['U_1'] }],
    ])
  })

  it('draws each assignable user with an avatar beside the login', async () => {
    request.mockImplementation(async () => ({
      repository: {
        assignableUsers: {
          nodes: [
            {
              id: 'U_1',
              login: 'example-user-1',
              name: 'Example One',
              avatarUrl: 'https://avatars.example.com/u/1',
            },
            {
              id: 'U_2',
              login: 'example-user-2',
              name: null,
              avatarUrl: 'https://avatars.example.com/u/2',
            },
          ],
        },
      },
    }))
    await openField('Assignees')
    expect(
      options().map((o) => [o.querySelector('img')?.getAttribute('src'), o.textContent]),
    ).toEqual([
      ['https://avatars.example.com/u/1', 'example-user-1'],
      ['https://avatars.example.com/u/2', 'example-user-2'],
    ])
  })

  it('reads an assignable user with both the display name and the login, for the pickers that share it', async () => {
    request.mockImplementation(async () => ({
      repository: {
        assignableUsers: {
          nodes: [
            {
              id: 'U_1',
              login: 'example-user-1',
              name: 'Example One',
              avatarUrl: 'https://avatars.example.com/u/1',
            },
            {
              id: 'U_2',
              login: 'example-user-2',
              name: null,
              avatarUrl: 'https://avatars.example.com/u/2',
            },
          ],
        },
      },
    }))
    expect(await fetchRepoOptions('RGP_ASSIGNEES', 'example-org', 'example-repo', '')).toEqual([
      {
        id: 'U_1',
        name: 'Example One',
        login: 'example-user-1',
        avatarUrl: 'https://avatars.example.com/u/1',
      },
      {
        id: 'U_2',
        name: 'example-user-2',
        login: 'example-user-2',
        avatarUrl: 'https://avatars.example.com/u/2',
      },
    ])
    expect(REPO_ASSIGNEES).toMatch(/login\s+name\s+avatarUrl/)
  })

  it('shows the display name, not the login, in the Random assign list', async () => {
    request.mockImplementation(async () => ({
      repository: {
        assignableUsers: {
          nodes: [
            {
              id: 'U_1',
              login: 'example-user-1',
              name: 'Example One',
              avatarUrl: 'https://avatars.example.com/u/1',
            },
          ],
        },
      },
    }))
    await act(async () => palette.set({ kind: 'assign' }))
    await settle()
    expect([...host.querySelectorAll('.rgp-assign-name')].map((n) => n.textContent)).toEqual([
      'Example One',
    ])
  })

  it('offers only the enabled issue types and sets the pick on the issues, skipping pull requests', async () => {
    select(ISSUE_1, ISSUE_2, PR_3)
    request.mockImplementation(async (q: string) => {
      expect(q).toBe(REPO_ISSUE_TYPES)
      return {
        repository: {
          issueTypes: {
            nodes: [
              { id: 'T_bug', name: 'Bug', color: 'RED', isEnabled: true },
              { id: 'T_old', name: 'Retired', color: 'GRAY', isEnabled: false },
            ],
          },
        },
      }
    })
    await openField('Issue type')
    expect(optionText()).toEqual(['Bug'])
    await click(optionOf('Bug'))
    await apply()
    expect(written().map((w) => [w.query, w.variables])).toEqual([
      [UPDATE_ISSUE_TYPE, { id: 'C_R_1_1', type: 'T_bug' }],
      [UPDATE_ISSUE_TYPE, { id: 'C_R_1_2', type: 'T_bug' }],
    ])
  })

  it('lists the issue types A to Z and reads the most GitHub allows an organization', async () => {
    request.mockImplementation(async () => ({
      repository: {
        issueTypes: {
          nodes: ['Task', 'Bug', 'Feature'].map((name, i) => ({
            id: `T_${i}`,
            name,
            color: 'GRAY',
            isEnabled: true,
          })),
        },
      },
    }))
    await openField('Issue type')
    expect(optionText()).toEqual(['Bug', 'Feature', 'Task'])
    expect(REPO_ISSUE_TYPES).toContain('issueTypes(first: 25)')
  })

  it('searches assignees, labels and issue types with a labelled box, a spinner while loading and a No matches line', async () => {
    for (const [field, query] of [
      ['Assignees', REPO_ASSIGNEES],
      ['Labels', REPO_LABELS],
      ['Issue type', REPO_ISSUE_TYPES],
    ] as const) {
      let finish: (v: unknown) => void = () => {}
      request.mockImplementation(() => new Promise((r) => (finish = r)))
      await openField(field)
      const search = host.querySelector<HTMLInputElement>('.rgp-target-search input')!
      expect(search.getAttribute('aria-label')).toBe(`Search ${field}`)
      // The spinner and the No matches line sit under the search box, outside the listbox.
      expect(host.querySelector('[role="listbox"]')).toBeNull()
      expect(pickerNote().querySelector('span')).not.toBeNull()
      expect(pickerNote().textContent).not.toContain('No matches')
      await act(async () =>
        finish({
          repository: {
            assignableUsers: { nodes: [] },
            labels: { nodes: [] },
            issueTypes: { nodes: [] },
          },
        }),
      )
      await settle()
      expect(request.mock.calls.at(-1)![0]).toBe(query)
      expect(host.querySelector('[role="listbox"]')).toBeNull()
      expect(pickerNote().textContent).toContain('No matches')
      expect(options()).toHaveLength(0)
      await click(host.querySelector('.rgp-palette-back')!)
    }
  })

  it('stages several assignees, labels and related issues in one apply', async () => {
    request.mockImplementation(async (q: string) => {
      if (q === REPO_ASSIGNEES)
        return {
          repository: {
            assignableUsers: {
              nodes: [
                { id: 'U_1', login: 'example-user-1', avatarUrl: 'x' },
                { id: 'U_2', login: 'example-user-2', avatarUrl: 'x' },
              ],
            },
          },
        }
      if (q === REPO_LABELS)
        return {
          repository: {
            labels: {
              nodes: [
                { id: 'L_1', name: 'bug', color: 'd73a4a' },
                { id: 'L_2', name: 'ready', color: '0e8a16' },
              ],
            },
          },
        }
      expect(q).toBe(SEARCH_ISSUES)
      return {
        search: {
          nodes: [
            { id: 'N_9', number: 9, title: 'Blocker nine', repository: { nameWithOwner: REPO } },
            { id: 'N_10', number: 10, title: 'Blocker ten', repository: { nameWithOwner: REPO } },
          ],
        },
      }
    })
    select(ISSUE_1)
    await pick('Assignees', 'example-user-1')
    await pick('Assignees', 'example-user-2')
    await pick('Labels', 'bug')
    await pick('Labels', 'ready')
    await pick('Blocked by', 'Blocker nine', 'Blocker')
    await pick('Blocked by', 'Blocker ten', 'Blocker')
    expect(host.querySelectorAll('.rgp-chip')).toHaveLength(6)
    await apply()
    expect(written().map((w) => [w.query, w.variables])).toEqual([
      [ADD_ASSIGNEES, { id: 'C_R_1_1', ids: ['U_1'] }],
      [ADD_ASSIGNEES, { id: 'C_R_1_1', ids: ['U_2'] }],
      [ADD_LABELS, { id: 'C_R_1_1', ids: ['L_1'] }],
      [ADD_LABELS, { id: 'C_R_1_1', ids: ['L_2'] }],
      [ADD_BLOCKED_BY, { id: 'C_R_1_1', blocker: 'N_9' }],
      [ADD_BLOCKED_BY, { id: 'C_R_1_1', blocker: 'N_10' }],
    ])
  })

  it('refuses to apply a staged label once the selection spans a second repository', async () => {
    const OTHER = item(4, 'Issue', 'example-org/other-repo', 'R_2')
    project.items = [ISSUE_1, ISSUE_2, PR_3, OTHER]
    request.mockResolvedValue({
      repository: { labels: { nodes: [{ id: 'L_1', name: 'bug', color: 'd73a4a' }] } },
    })
    select(ISSUE_1)
    await pick('Labels', 'bug')
    await act(() => selection.setMany([itemKey(OTHER)], true))
    await apply()
    expect(enqueue).not.toHaveBeenCalled()
    expect(host.textContent).toContain(
      'To change Labels, select items from one repository. These come from 2 repositories.',
    )
    expect(host.querySelector('section')).toBeNull()
  })
})

describe('body and comment', () => {
  it('replaces the description on every selected issue and pull request with the matching mutation', async () => {
    select(ISSUE_1, PR_3)
    await openField('Description')
    await setValue(host.querySelector('textarea')!, 'Example body text')
    await click(buttons('Add')[0])
    await apply()
    expect(written().map((w) => [w.query, w.variables])).toEqual([
      [UPDATE_ISSUE_BODY, { id: 'C_R_1_1', body: 'Example body text' }],
      [UPDATE_PR_BODY, { id: 'C_R_1_3', body: 'Example body text' }],
    ])
  })

  it('posts the same comment on every selected item, pull requests included', async () => {
    select(ISSUE_1, PR_3)
    await openField('Comment')
    await setValue(host.querySelector('textarea')!, 'Example comment')
    await click(buttons('Add')[0])
    await apply()
    expect(written().map((w) => [w.query, w.variables])).toEqual([
      [ADD_COMMENT, { id: 'C_R_1_1', body: 'Example comment' }],
      [ADD_COMMENT, { id: 'C_R_1_3', body: 'Example comment' }],
    ])
  })
})

describe('the field list', () => {
  it('shows each iteration with its start date and its length in days', async () => {
    request.mockResolvedValueOnce({
      user: {
        projectV2: {
          id: 'PVT_1',
          fields: {
            nodes: [
              {
                id: 'F_sprint',
                name: 'Sprint',
                dataType: 'ITERATION',
                configuration: {
                  iterations: [
                    { id: 'IT_15', title: 'Sprint 15', startDate: '2026-12-21', duration: 14 },
                  ],
                },
              },
            ],
          },
          items: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
        },
      },
    })
    const read = await fetchProject('example-user', 1, false)
    expect(read.fields[0].options).toEqual([
      { id: 'IT_15', name: 'Sprint 15', startDate: '2026-12-21', duration: 14 },
    ])
    await openField('Sprint')
    expect(optionOf('Sprint 15').textContent).toContain('Starts 2026-12-21 · 14 days')
  })

  it('lists each section A to Z, and offers only fields that can take a value', async () => {
    await setValue(bar(), '')
    await act(async () => bar().dispatchEvent(new FocusEvent('focusin', { bubbles: true })))
    const sections: Record<string, string[]> = {}
    let at = ''
    for (const el of host.querySelectorAll(
      '.rgp-palette-group, [role="option"] [data-component="ActionList.Item.Label"]',
    )) {
      if (el.classList.contains('rgp-palette-group')) sections[(at = el.textContent!)] = []
      else sections[at].push(el.textContent!)
    }
    expect(sections['Issue fields']).toEqual([
      'Assignees',
      'Comment',
      'Description',
      'Issue type',
      'Labels',
      'Title',
    ])
    expect(sections['Project fields']).toEqual(['Due', 'Estimate', 'Sprint', 'Status', 'Zeta'])
    expect(sections.Relationships).toEqual(['Blocked by', 'Blocking', 'Parent'])
  })

  it('keeps Recent newest first and sorts the other sections A to Z', () => {
    const fields = project.fields as never[]
    const rows = paletteRows(fields, '', [], 1, ['F_zeta', 'rgp:assignees', 'F_due'])
    const bySection = (name: string) =>
      rows.flatMap((r) => (r.kind === 'field' && r.section === name ? [r.field.name] : []))
    expect(bySection('Recent')).toEqual(['Zeta', 'Assignees', 'Due'])
    expect(bySection('Project fields')).toEqual(['Estimate', 'Sprint', 'Status'])
    expect(bySection('Issue fields')).toEqual([
      'Comment',
      'Description',
      'Issue type',
      'Labels',
      'Title',
    ])
  })

  it('says so when no field matches the query, and only then', async () => {
    await setValue(bar(), 'zzzz')
    expect(palettes()).toContain('No fields match "zzzz".')
    await setValue(bar(), 'Lab')
    expect(palettes()).not.toContain('No fields match')
  })

  it('shows the Recent hint only while nothing is typed, never beside No fields match', async () => {
    await setValue(bar(), 'zzzz')
    expect(palettes()).toContain('No fields match')
    expect(palettes()).not.toContain('Fields you edit appear under Recent')
    await setValue(bar(), '')
    expect(palettes()).toContain('Fields you edit appear under Recent')
  })

  it('opens the field list from the bar for the selected items', async () => {
    await act(async () => bar().dispatchEvent(new FocusEvent('focusin', { bubbles: true })))
    expect(host.querySelector('.rgp-palette-root')).not.toBeNull()
    expect(optionText().join('|')).toContain('Labels')
    expect(host.querySelector('.rgp-bar-count')!.textContent).toBe('2 selected')
  })
})

describe('a staged chip', () => {
  async function stage() {
    await setValue(bar(), 'Status')
    await press('Enter')
    await press('Enter')
  }
  const chips = () => [...host.querySelectorAll('.rgp-chip')]

  it('has a remove button named for its field and value, and it removes that chip', async () => {
    await stage()
    expect(chips()).toHaveLength(1)
    const field = host.querySelector('.rgp-chip-field')!.textContent
    const value = host.querySelector('.rgp-chip-value')!.textContent!.trim()
    const remove = host.querySelector<HTMLElement>(`button[aria-label="Remove ${field} ${value}"]`)
    expect(remove).not.toBeNull()
    expect(remove!.tagName).toBe('BUTTON')
    await click(remove!)
    expect(chips()).toHaveLength(0)
  })

  it('opens its editor in place from the chip body, and says so with aria-expanded', async () => {
    await stage()
    const body = host.querySelector<HTMLElement>('.rgp-chip-open')!
    expect(body.getAttribute('aria-expanded')).toBe('false')
    await click(body)
    expect(body.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelector('.rgp-chip-unfold')).not.toBeNull()
    await click(body)
    expect(host.querySelector('.rgp-chip-unfold')).toBeNull()
  })
})

describe('Apply that cannot start', () => {
  it('tells the user a run is already live instead of doing nothing, and keeps the staged edit', async () => {
    await setValue(bar(), 'Status')
    await press('Enter')
    await press('Enter')
    enqueue.mockReturnValue(false)
    await apply()
    expect(host.querySelector('.rgp-busy')!.textContent).toBe(BUSY_MESSAGE)
    expect(host.querySelector('.rgp-busy')!.closest('[role="status"]')).not.toBeNull()
    // A note, not a landmark: the surface's one Banner is kept for an error that blocks.
    expect(host.querySelector('section')).toBeNull()
    expect(host.querySelectorAll('.rgp-chip')).toHaveLength(1)
  })
})

describe('Apply with nothing to write', () => {
  it('says there is nothing to change, keeps the chip and never reaches the queue', async () => {
    select(PR_3)
    request.mockImplementation(async () => ({
      repository: {
        issueTypes: { nodes: [{ id: 'T_bug', name: 'Bug', color: 'RED', isEnabled: true }] },
      },
    }))
    await pick('Issue type', 'Bug')
    await apply()
    expect(enqueue).not.toHaveBeenCalled()
    expect(host.textContent).toContain('This change only works on issues. Select at least one issue.')
    expect(host.textContent).not.toContain(BUSY_MESSAGE)
    expect(host.querySelectorAll('.rgp-chip')).toHaveLength(1)
  })
})

describe('Apply with nothing to write on a selection that is not pull requests only', () => {
  it('says neutrally that there is nothing to change, not that the change only works on issues', async () => {
    const DRAFT = item(4, 'DraftIssue')
    project.items = [PR_3, DRAFT]
    select(PR_3, DRAFT)
    request.mockImplementation(async () => ({
      repository: {
        issueTypes: { nodes: [{ id: 'T_bug', name: 'Bug', color: 'RED', isEnabled: true }] },
      },
    }))
    await pick('Issue type', 'Bug')
    await apply()
    expect(enqueue).not.toHaveBeenCalled()
    expect(host.textContent).toContain('Nothing to change on the selected items.')
    expect(host.textContent).not.toContain('Select at least one issue.')
  })
})

describe('the Nothing to change warning', () => {
  const NOTHING = 'This change only works on issues. Select at least one issue.'
  async function trigger() {
    select(PR_3)
    request.mockImplementation(async () => ({
      repository: {
        issueTypes: { nodes: [{ id: 'T_bug', name: 'Bug', color: 'RED', isEnabled: true }] },
      },
    }))
    await pick('Issue type', 'Bug')
    await apply()
    expect(host.textContent).toContain(NOTHING)
  }

  it('goes when the staged chip is removed', async () => {
    await trigger()
    await click(host.querySelector('.rgp-chip-x')!)
    expect(host.textContent).not.toContain(NOTHING)
  })

  it('goes when the selection changes', async () => {
    await trigger()
    await act(async () => select(PR_3, ISSUE_1))
    expect(host.textContent).not.toContain(NOTHING)
  })
})

const NINE = { id: 'N_9', number: 9, title: 'Blocker nine', repository: { nameWithOwner: REPO } }
const TEN = { id: 'N_10', number: 10, title: 'Blocker ten', repository: { nameWithOwner: REPO } }
const searchReturns = (...nodes: unknown[]) =>
  request.mockImplementation(async () => ({ search: { nodes } }))

describe('relationships', () => {
  it('sets one parent on every selected issue, replacing any existing parent', async () => {
    searchReturns(NINE)
    await pick('Parent', 'Blocker nine', 'Blocker')
    await apply()
    expect(written().map((w) => [w.query, w.variables])).toEqual([
      [ADD_SUB_ISSUE, { parent: 'N_9', child: 'C_R_1_1' }],
      [ADD_SUB_ISSUE, { parent: 'N_9', child: 'C_R_1_2' }],
    ])
    expect(ADD_SUB_ISSUE).toContain('replaceParent: true')
  })

  it('removes the chosen blocked-by and blocking links from every selected issue', async () => {
    searchReturns(NINE, TEN)
    await pick('Blocked by', 'Blocker nine', 'Blocker', 'Remove')
    await pick('Blocking', 'Blocker ten', 'Blocker', 'Remove')
    await apply()
    expect(written().map((w) => [w.query, w.variables])).toEqual([
      [REMOVE_BLOCKED_BY, { id: 'C_R_1_1', blocker: 'N_9' }],
      [REMOVE_BLOCKED_BY, { id: 'N_10', blocker: 'C_R_1_1' }],
      [REMOVE_BLOCKED_BY, { id: 'C_R_1_2', blocker: 'N_9' }],
      [REMOVE_BLOCKED_BY, { id: 'N_10', blocker: 'C_R_1_2' }],
    ])
  })

  it('finds the related issue by part of its title, and shows its number and repository', async () => {
    searchReturns(NINE)
    await openField('Blocked by')
    await setValue(host.querySelector<HTMLInputElement>('.rgp-target-search input')!, 'Blocker')
    await settle()
    expect(request).toHaveBeenCalledWith(SEARCH_ISSUES, {
      q: `repo:${REPO} Blocker is:issue in:title`,
    })
    expect(optionText()).toEqual([`#9 Blocker nine${REPO}`])
  })

  it("searches the owner's issues when the selection spans that owner's repositories", async () => {
    const OTHER = item(4, 'Issue', 'example-org/other-repo', 'R_2')
    project.items = [ISSUE_1, OTHER]
    select(ISSUE_1, OTHER)
    searchReturns(NINE)
    await openField('Parent')
    await setValue(host.querySelector<HTMLInputElement>('.rgp-target-search input')!, 'Blocker')
    await settle()
    expect(request).toHaveBeenCalledWith(SEARCH_ISSUES, {
      q: 'user:example-org Blocker is:issue in:title',
    })
  })

  it('shows no spinner while the search box is still empty', async () => {
    await openField('Blocked by')
    expect(host.querySelector('[role="listbox"]')).toBeNull()
    expect(pickerNote().querySelector('span')).toBeNull()
    expect(request).not.toHaveBeenCalled()
    expect(pickerNote().textContent).toBe('Type to search issues')
  })

  it('says no issue matched only once a search has run', async () => {
    searchReturns()
    await openField('Blocked by')
    await setValue(host.querySelector<HTMLInputElement>('.rgp-target-search input')!, 'zzz')
    await settle()
    expect(host.querySelector('[role="listbox"]')).toBeNull()
    expect(pickerNote().textContent).toBe('No matching issues')
  })

  it('refuses the relationship picker when the selection spans owners', async () => {
    const OTHER = item(4, 'Issue', 'another-org/other-repo', 'R_3')
    project.items = [ISSUE_1, OTHER]
    select(ISSUE_1, OTHER)
    await openField('Blocked by')
    expect(host.querySelector('.rgp-target-search')).toBeNull()
    expect(host.textContent).toContain('These come from 2 owners.')
    expect(request).not.toHaveBeenCalled()
  })

  it('never offers an issue in the selection as its own parent, blocker or blocked item, and skips one ticked after its chip was staged', async () => {
    // Staged first: the target is unselected when each chip is staged, then ticked before Apply.
    searchReturns({ ...NINE, id: ISSUE_2.contentId })
    select(ISSUE_1)
    for (const field of ['Parent', 'Blocked by', 'Blocking'])
      await pick(field, 'Blocker nine', 'Blocker')
    select(ISSUE_1, ISSUE_2)
    await settle()
    expect(host.textContent).not.toContain('will be skipped')
    await apply()
    expect(written().map((w) => [w.query, w.variables])).toEqual([
      [ADD_SUB_ISSUE, { parent: 'C_R_1_2', child: 'C_R_1_1' }],
      [ADD_BLOCKED_BY, { id: 'C_R_1_1', blocker: 'C_R_1_2' }],
      [ADD_BLOCKED_BY, { id: 'C_R_1_2', blocker: 'C_R_1_1' }],
    ])
    // The picker: with both issues selected, neither is listed, for any of the three fields.
    searchReturns(
      { ...NINE, id: ISSUE_1.contentId, title: 'Selected one' },
      { ...TEN, id: ISSUE_2.contentId, title: 'Selected two' },
      NINE,
    )
    select(ISSUE_1, ISSUE_2)
    await settle()
    for (const field of ['Parent', 'Blocked by', 'Blocking']) {
      await openField(field)
      await setValue(host.querySelector<HTMLInputElement>('.rgp-target-search input')!, 'Blocker n')
      await settle()
      expect(optionText()).toEqual([`#9 Blocker nine${REPO}`])
      await click(optionOf('Blocker nine'))
    }
  })

  it('warns how many selected pull requests will be skipped before Apply, and only then', async () => {
    const pr4 = item(4, 'PullRequest')
    const pr5 = item(5, 'PullRequest')
    project.items = [ISSUE_1, ISSUE_2, PR_3, pr4, pr5]
    const rerender = () =>
      act(async () =>
        root.render(
          createElement(QueryClientProvider, { client: queryClient }, createElement(SelectionBar)),
        ),
      )
    select(ISSUE_1, PR_3, pr4)
    await rerender()
    searchReturns(NINE)
    expect(host.textContent).not.toContain('will be skipped')
    await pick('Parent', 'Blocker nine', 'Blocker')
    // pr5 is not selected, so it is not counted.
    expect(host.textContent).toContain('2 pull requests will be skipped')
    expect(host.querySelector('section')).toBeNull()
    await apply()
    expect(written().map((w) => w.variables)).toEqual([{ parent: 'N_9', child: 'C_R_1_1' }])
    select(ISSUE_1, PR_3)
    await rerender()
    await pick('Parent', 'Blocker nine', 'Blocker')
    expect(host.textContent).toContain('1 pull request will be skipped')
  })

  it('does not warn when the selection holds issues only', async () => {
    searchReturns(NINE)
    await pick('Parent', 'Blocker nine', 'Blocker')
    expect(host.textContent).not.toContain('will be skipped')
  })
})

describe('rename', () => {
  const open = async (...items: ReturnType<typeof item>[]) => {
    select(...items)
    await act(async () => palette.set({ kind: 'rename' }))
  }
  const inputs = () => [...host.querySelectorAll<HTMLInputElement>('.rgp-rename-body input')]
  const modes = () => [...host.querySelectorAll<HTMLElement>('[aria-label="How to rename"] button')]
  const tab = (name: string) => click(modes().find((t) => t.textContent === name)!)
  const preview = () => [...host.querySelectorAll('.rgp-rename-new')].map((n) => n.textContent)

  it('queues one title write per changed row, by content type, as one run named Rename', async () => {
    const other = { ...item(7), title: 'Unrelated seven' }
    project.items = [ISSUE_1, PR_3, other]
    await open(ISSUE_1, PR_3, other)
    await setValue(inputs()[0], 'Example')
    await setValue(inputs()[1], 'Sample')
    await click(buttons('Rename')[0])
    expect(enqueue.mock.calls[0]).toEqual([
      [
        {
          query: UPDATE_ISSUE_TITLE,
          variables: { id: 'C_R_1_1', title: 'Sample task 1' },
          label: 'Example task 1',
        },
        {
          query: UPDATE_PR_TITLE,
          variables: { id: 'C_R_1_3', title: 'Sample task 3' },
          label: 'Example task 3',
        },
      ],
      { title: 'Rename', verb: 'Renaming' },
    ])
  })

  it('picks its mode from a control named How to rename, with five buttons and the chosen one pressed', async () => {
    await open(ISSUE_1, ISSUE_2)
    expect(host.querySelector('[role="tablist"], [role="tab"]')).toBeNull()
    expect(modes().map((b) => b.textContent)).toEqual([
      'Replace',
      'Add to start',
      'Add to end',
      'Pattern',
      'Number',
    ])
    expect(modes().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
      'false',
      'false',
    ])
    await tab('Add to end')
    expect(modes().map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'true',
      'false',
      'false',
    ])
  })

  it('keeps the preview when the mode changes, and applies the new mode’s rule', async () => {
    await open(ISSUE_1, ISSUE_2)
    await setValue(inputs()[0], 'Example')
    await setValue(inputs()[1], 'Sample')
    expect(preview()).toEqual(['Sample task 1', 'Sample task 2'])
    await tab('Add to start')
    expect(host.querySelector('.rgp-rename-preview')).not.toBeNull()
    expect(preview()).toEqual(['Example task 1', 'Example task 2'])
    await setValue(inputs()[0], 'P: ')
    expect(preview()).toEqual(['P: Example task 1', 'P: Example task 2'])
  })

  it('reads the find text as a regular expression, so $1 reuses a capture group', async () => {
    await open(ISSUE_1, ISSUE_2)
    await setValue(inputs()[0], 'task (\\d+)')
    await setValue(inputs()[1], 'T-$1')
    expect(preview()).toEqual(['Example task 1', 'Example task 2'])
    await click(host.querySelector('.rgp-rename-checks input')!)
    expect(preview()).toEqual(['Example T-1', 'Example T-2'])
  })

  it('expands the tokens {n}, {title}, {number} and {date} for each row', async () => {
    await open(ISSUE_1, ISSUE_2)
    await tab('Pattern')
    await setValue(inputs()[0], '[{n}] {title} #{number} {date}')
    expect(preview()).toEqual([
      expect.stringMatching(/^\[1\] Example task 1 #1 \d{4}-\d{2}-\d{2}$/),
      expect.stringMatching(/^\[2\] Example task 2 #2 \d{4}-\d{2}-\d{2}$/),
    ])
  })

  it('inserts each of the four token buttons at the caret, not at the end', async () => {
    // Numbers that differ from the row positions, so {n} and {number} read differently.
    const first = item(41)
    const second = item(42)
    project.items = [first, second]
    await open(first, second)
    await tab('Pattern')
    const template = () => inputs()[0]
    const frame = () => act(async () => void (await new Promise((r) => requestAnimationFrame(r))))
    await setValue(template(), 'ab')
    template().setSelectionRange(1, 1)
    expect([...host.querySelectorAll('.rgp-rename-token')].map((b) => b.textContent)).toEqual([
      '{n}',
      '{title}',
      '{number}',
      '{date}',
    ])
    let expected = 'a'
    for (const token of ['{n}', '{title}', '{number}', '{date}']) {
      await click(buttons(token)[0])
      expected += token
      expect(template().value).toBe(`${expected}b`)
      expect(document.activeElement).toBe(template())
      await frame()
    }
    expect(preview()).toEqual([
      expect.stringMatching(/^a1Example task 4141\d{4}-\d{2}-\d{2}b$/),
      expect.stringMatching(/^a2Example task 4242\d{4}-\d{2}-\d{2}b$/),
    ])
  })
})

describe('reorder', () => {
  it('searches every item outside the selection and says how many will move within how many', async () => {
    select(ISSUE_1)
    await act(async () => palette.set({ kind: 'target', action: 'before' }))
    expect(optionText()).toEqual(['Example task 2', 'Example task 3'])
    expect(host.textContent).toContain('1 item will move within 3 total')
    await setValue(host.querySelector<HTMLInputElement>('.rgp-bar-input')!, 'task 3')
    expect(optionText()).toEqual(['Example task 3'])
    await click(optionOf('Example task 3'))
    expect(written()).toEqual([
      {
        query: UPDATE_ITEM_POSITION,
        variables: { project: 'PVT_1', item: 'PVTI_R_1_1', after: 'PVTI_R_1_2' },
        label: 'Example task 1',
      },
    ])
  })
})

describe('two repositories that share an issue number', () => {
  it('Rename, Mark, the field palette and the hovercard act on the ticked repository item only', async () => {
    const mine = item(12, 'Issue', 'example-org/repo-b', 'R_B')
    const theirs = item(12, 'Issue', 'example-org/repo-a', 'R_A')
    project.items = [theirs, mine]
    select(mine)
    // Re-render so the bar reads the new items.
    await act(async () =>
      root.render(
        createElement(QueryClientProvider, { client: queryClient }, createElement(SelectionBar)),
      ),
    )
    const sent = () =>
      enqueue.mock.calls.at(-1)![0] as { query: string; variables: Record<string, unknown> }[]

    // The field palette.
    await pick('Status', 'Todo')
    await apply()
    expect(sent().map((w) => [w.query, w.variables.item])).toEqual([
      [UPDATE_ITEM_FIELD, mine.itemId],
    ])

    // Mark.
    select(mine)
    await act(async () => palette.set({ kind: 'mark' }))
    await click(options().find((o) => o.textContent?.includes('Pin issues'))!)
    expect(sent().map((w) => w.variables.id)).toEqual([mine.contentId])

    // Rename.
    select(mine)
    await act(async () => palette.set({ kind: 'rename' }))
    await click(host.querySelectorAll<HTMLElement>('[aria-label="How to rename"] button')[1])
    await setValue(host.querySelector<HTMLInputElement>('.rgp-rename-body input')!, 'Example: ')
    await click(buttons('Rename')[0])
    expect(sent().map((w) => [w.query, w.variables.id])).toEqual([
      [UPDATE_ISSUE_TITLE, mine.contentId],
    ])

    // The hovercard: the row links to repo-b, so it reads repo-b's item.
    vi.useFakeTimers()
    try {
      request.mockReset()
      request.mockResolvedValue({ node: null })
      const table = document.createElement('div')
      table.innerHTML = `<div role="row"><div role="gridcell"><span class="rgp-slot rgp-slot-gutter">x</span></div>
        <div role="rowheader"><a href="/example-org/repo-b/issues/12">issue</a></div></div>`
      document.body.append(table)
      const hoverHost = document.createElement('div')
      document.body.append(hoverHost)
      const hoverRoot = createRoot(hoverHost)
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      await act(async () => {
        hoverRoot.render(
          createElement(QueryClientProvider, { client }, createElement(RowHovercard)),
        )
        await vi.advanceTimersByTimeAsync(0)
      })
      await act(async () => {
        table.querySelector('.rgp-slot')!.dispatchEvent(new Event('pointerover', { bubbles: true }))
        await vi.advanceTimersByTimeAsync(400)
      })
      expect(request.mock.calls.map((c) => c[1])).toEqual([{ itemId: mine.itemId }])
      act(() => hoverRoot.unmount())
      table.remove()
      hoverHost.remove()
    } finally {
      vi.useRealTimers()
    }
  })
})
