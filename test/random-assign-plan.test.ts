import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
vi.mock('@/lib/query-client', () => ({
  request: vi.fn(),
  shouldRetry: vi.fn(),
  retryDelayMs: vi.fn(),
  executeGithubMutation: vi.fn(),
  queryClient: { invalidateQueries: vi.fn() },
}))
import {
  ADD_ASSIGNEES,
  type ProjectItem,
  SET_ISSUE_ASSIGNEES,
  SET_PR_ASSIGNEES,
} from '@/lib/github'
import { executeGithubMutation } from '@/lib/query-client'
import { cancelQueue, enqueueWrites } from '@/lib/write-queue'
import { QueueToast } from '@/ui/queue-toast'
import { assignRun, assignTasks, distribute } from '@/lib/random-assign-plan'

function collectAllValues(map: Map<string, string[]>): string[] {
  return [...map.values()].flat()
}

/** Returns the given numbers in turn, then repeats them. */
const sequence = (...values: number[]) => {
  let i = 0
  return () => values[i++ % values.length]
}

describe('distribute: balanced', () => {
  const balanced = (items: string[], assignees: string[]) =>
    distribute('balanced', items, assignees)

  it('distributes 6 items evenly among 3 assignees', () => {
    const assignees = ['a1', 'a2', 'a3']
    const result = balanced(['i1', 'i2', 'i3', 'i4', 'i5', 'i6'], assignees)
    for (const assignee of assignees) expect(result.get(assignee)).toHaveLength(2)
  })

  it('distributes 7 items among 3 assignees with max difference of 1', () => {
    const assignees = ['a1', 'a2', 'a3']
    const result = balanced(['i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7'], assignees)
    const counts = assignees.map((a) => result.get(a)!.length)
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1)
  })

  it('gives all items to a single assignee', () => {
    const items = ['i1', 'i2', 'i3']
    const result = balanced(items, ['solo'])
    expect(result.get('solo')).toHaveLength(3)
    expect(collectAllValues(result).sort()).toEqual([...items].sort())
  })

  it('returns empty arrays for all assignees when items is empty', () => {
    const assignees = ['a1', 'a2', 'a3']
    const result = balanced([], assignees)
    for (const assignee of assignees) expect(result.get(assignee)).toEqual([])
  })

  it('returns an empty map when assignees is empty', () => {
    expect(balanced(['i1', 'i2'], []).size).toBe(0)
  })

  it('distributes all items without losing any', () => {
    const items = ['i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7', 'i8', 'i9', 'i10']
    const result = balanced(items, ['a1', 'a2', 'a3'])
    expect(collectAllValues(result).sort()).toEqual([...items].sort())
  })

  it('keeps counts within one for any roll of the dice', () => {
    const items = Array.from({ length: 11 }, (_, i) => `i${i}`)
    for (const roll of [0, 0.3, 0.5, 0.99]) {
      const result = distribute('balanced', items, ['a1', 'a2', 'a3'], () => roll)
      const counts = [...result.values()].map((v) => v.length)
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1)
    }
  })
})

describe('distribute: random', () => {
  const random = (items: string[], assignees: string[]) => distribute('random', items, assignees)

  it('distributes all items (total assigned equals total items)', () => {
    const items = ['i1', 'i2', 'i3', 'i4', 'i5', 'i6']
    expect(collectAllValues(random(items, ['a1', 'a2', 'a3'])).sort()).toEqual([...items].sort())
  })

  it('has an entry for each assignee in the result', () => {
    const result = random(['i1', 'i2', 'i3'], ['a1', 'a2', 'a3'])
    for (const assignee of ['a1', 'a2', 'a3']) expect(result.has(assignee)).toBe(true)
  })

  it('returns empty arrays for all assignees when items is empty', () => {
    const result = random([], ['a1', 'a2'])
    for (const assignee of ['a1', 'a2']) expect(result.get(assignee)).toEqual([])
  })

  it('returns an empty map when assignees is empty', () => {
    expect(random(['i1', 'i2'], []).size).toBe(0)
  })

  it('picks for each item on its own, so the counts can be uneven', () => {
    const lopsided = distribute('random', ['i1', 'i2', 'i3', 'i4'], ['a1', 'a2'], () => 0)
    expect(lopsided.get('a1')).toHaveLength(4)
    expect(lopsided.get('a2')).toEqual([])
  })
})

describe('distribute: round-robin', () => {
  const robin = (items: string[], assignees: string[]) =>
    distribute('round-robin', items, assignees)

  it('distributes 6 items among 3 assignees in correct round-robin order', () => {
    const result = robin(['i1', 'i2', 'i3', 'i4', 'i5', 'i6'], ['a1', 'a2', 'a3'])
    expect(result.get('a1')).toEqual(['i1', 'i4'])
    expect(result.get('a2')).toEqual(['i2', 'i5'])
    expect(result.get('a3')).toEqual(['i3', 'i6'])
  })

  it('distributes 7 items among 3 assignees: first gets 3, others get 2', () => {
    const result = robin(['i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7'], ['a1', 'a2', 'a3'])
    expect(result.get('a1')).toHaveLength(3)
    expect(result.get('a2')).toHaveLength(2)
    expect(result.get('a3')).toHaveLength(2)
  })

  it('gives all items to a single assignee', () => {
    expect(robin(['i1', 'i2', 'i3'], ['solo']).get('solo')).toEqual(['i1', 'i2', 'i3'])
  })

  it('returns empty arrays when items is empty', () => {
    const result = robin([], ['a1', 'a2'])
    for (const assignee of ['a1', 'a2']) expect(result.get(assignee)).toEqual([])
  })

  it('maintains item order within each assignee list', () => {
    const items = ['i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7', 'i8', 'i9']
    const result = robin(items, ['a1', 'a2', 'a3'])
    expect(result.get('a1')).toEqual(['i1', 'i4', 'i7'])
    expect(result.get('a2')).toEqual(['i2', 'i5', 'i8'])
    expect(result.get('a3')).toEqual(['i3', 'i6', 'i9'])
  })

  it('deals the same way every time, whatever the dice say', () => {
    const items = ['i1', 'i2', 'i3', 'i4']
    expect(distribute('round-robin', items, ['a1', 'a2'], () => 0.9)).toEqual(
      distribute('round-robin', items, ['a1', 'a2'], () => 0.1),
    )
  })
})

describe('distribute: rng', () => {
  it('defaults to Math.random and is repeatable for a given rng', () => {
    const items = ['i1', 'i2', 'i3', 'i4', 'i5']
    const first = distribute('balanced', items, ['a1', 'a2'], sequence(0.1, 0.7, 0.4))
    const again = distribute('balanced', items, ['a1', 'a2'], sequence(0.1, 0.7, 0.4))
    expect(first).toEqual(again)
    expect(collectAllValues(distribute('random', items, ['a1', 'a2'])).sort()).toEqual([...items])
  })

  it('does not change the list it was given', () => {
    const items = ['i1', 'i2', 'i3']
    distribute('balanced', items, ['a1', 'a2'])
    expect(items).toEqual(['i1', 'i2', 'i3'])
  })
})

const item = (n: number, patch: Partial<ProjectItem> = {}): ProjectItem => ({
  itemId: `PVTI_${n}`,
  contentId: `CONTENT_${n}`,
  number: n,
  title: `Example task ${n}`,
  typename: 'Issue',
  repo: 'example-org/example-repo',
  repoId: 'R_1',
  ...patch,
})

describe('assignTasks', () => {
  const plan = new Map([
    ['U_a', [item(1), item(3, { typename: 'PullRequest' })]],
    ['U_b', [item(2)]],
  ])

  it('replaces the assignees with one write per item, issues and pull requests on their own mutation', () => {
    expect(assignTasks(plan, false)).toEqual([
      {
        query: SET_ISSUE_ASSIGNEES,
        variables: { id: 'CONTENT_1', ids: ['U_a'] },
        label: 'Example task 1',
      },
      {
        query: SET_PR_ASSIGNEES,
        variables: { id: 'CONTENT_3', ids: ['U_a'] },
        label: 'Example task 3',
      },
      {
        query: SET_ISSUE_ASSIGNEES,
        variables: { id: 'CONTENT_2', ids: ['U_b'] },
        label: 'Example task 2',
      },
    ])
  })

  it('adds to the assignees an item has when keeping them, on both kinds', () => {
    const tasks = assignTasks(plan, true)
    expect(tasks.map((t) => t.query)).toEqual([ADD_ASSIGNEES, ADD_ASSIGNEES, ADD_ASSIGNEES])
    expect(tasks.map((t) => t.variables)).toEqual([
      { id: 'CONTENT_1', ids: ['U_a'] },
      { id: 'CONTENT_3', ids: ['U_a'] },
      { id: 'CONTENT_2', ids: ['U_b'] },
    ])
  })

  it('writes nothing for an assignee with no items', () => {
    expect(assignTasks(new Map([['U_a', []]]), false)).toEqual([])
  })

  it('writes an item once however many assignees the plan holds', () => {
    const tasks = assignTasks(
      distribute('balanced', [item(1), item(2), item(3)], ['U_a', 'U_b']),
      false,
    )
    expect(tasks.map((t) => t.label).sort()).toEqual([
      'Example task 1',
      'Example task 2',
      'Example task 3',
    ])
  })
})

describe('assignRun', () => {
  it('reads "Clearing and reassigning" when it replaces, and is exclusive', () => {
    expect(assignRun(false)).toEqual({
      title: 'Random assign',
      verb: 'Clearing and reassigning',
      exclusive: true,
    })
  })

  it('reads "Assigning" when it keeps the existing assignees', () => {
    expect(assignRun(true)).toEqual({ title: 'Random assign', verb: 'Assigning', exclusive: true })
  })
})

describe('the queue card for a random assign run', () => {
  let host: HTMLElement
  let root: Root
  let release: () => void
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    // A write that never answers keeps the run live, which is the state the card is read in.
    const hold = new Promise<void>((resolve) => (release = resolve))
    vi.mocked(executeGithubMutation).mockImplementation(() => hold as never)
  })

  afterEach(() => {
    release()
    act(() => {
      cancelQueue()
      root.unmount()
    })
    host.remove()
  })

  const cardAfter = async (keepExisting: boolean) => {
    const plan = distribute('balanced', [item(1), item(2), item(3)], ['U_a'])
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      expect(enqueueWrites(assignTasks(plan, keepExisting), assignRun(keepExisting))).toBe(true)
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    return {
      title: host.querySelector('.rgp-queue-title')?.textContent,
      status: host.querySelector('.rgp-queue-status')?.textContent,
    }
  }

  it('names the card "Random assign · 3 items", and the queue says "Clearing and reassigning item N of 3…"', async () => {
    const card = await cardAfter(false)
    expect(card.title).toBe('Random assign · 3 items')
    expect(card.status).toMatch(/^Clearing and reassigning item 1 of 3…/)
  })

  it('says "Assigning item N of 3…" when it keeps the existing assignees', async () => {
    const card = await cardAfter(true)
    expect(card.title).toBe('Random assign · 3 items')
    expect(card.status).toMatch(/^Assigning item 1 of 3…/)
  })
})
