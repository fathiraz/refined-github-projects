import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const request = vi.hoisted(() => vi.fn())
vi.mock('@/lib/query-client', async (original) => ({
  ...(await original<typeof import('@/lib/query-client')>()),
  request,
}))
const fetchProject = vi.hoisted(() => vi.fn())
vi.mock('@/lib/github', async (original) => ({
  ...(await original<typeof import('@/lib/github')>()),
  fetchProject,
}))

import { installShortcuts } from '@/lib/keyboard'
import { itemKey } from '@/lib/project-table-dom'
import { selection } from '@/lib/selection-store'
import { RowHovercard } from '@/ui/row-hovercard'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const REPO = 'example-org/example-repo'
const setUrl = (url: string) =>
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url)

const projectItem = (n: number, repo = REPO) => ({
  itemId: `PVTI_${n}`,
  number: n,
  contentId: `I_${n}`,
  title: `Issue ${n}`,
  typename: 'Issue' as const,
  repo,
  repoId: 'R_1',
})

const issueRow = (n: number) =>
  `<div role="row"><div role="gridcell"><span class="rgp-slot rgp-slot-gutter" data-n="${n}">box</span></div>
     <div role="rowheader"><a href="/${REPO}/issues/${n}">issue ${n}</a></div></div>`

/** What `ITEM_DETAILS` returns for one item, with only what a test cares about changed. */
const reply = (content: Record<string, unknown> = {}, fieldValues: unknown[] = []) => ({
  node: {
    id: 'PVTI_1',
    content: {
      id: 'I_1',
      number: 1,
      title: 'Plan the launch',
      body: 'never shown',
      state: 'OPEN',
      repository: { id: 'R_1', nameWithOwner: REPO },
      assignees: { nodes: [] },
      labels: { nodes: [] },
      issueType: null,
      milestone: null,
      parent: null,
      subIssuesSummary: { total: 0, completed: 0 },
      subIssues: { nodes: [] },
      blockedBy: { totalCount: 0, nodes: [] },
      blocking: { totalCount: 0, nodes: [] },
      ...content,
    },
    fieldValues: { nodes: fieldValues },
  },
})

let container: HTMLElement
let root: Root
let client: QueryClient

const slot = (n = 1) => document.querySelector<HTMLElement>(`.rgp-slot-gutter[data-n="${n}"]`)!
const card = () => document.querySelector<HTMLElement>('.rgp-hover')
const cardText = () => card()?.textContent ?? ''
const labels = () => [...card()!.querySelectorAll('.rgp-hover-label')].map((l) => l.textContent)
const rowOf = (label: string) =>
  [...card()!.querySelectorAll('.rgp-hover-row')].find(
    (r) => r.querySelector('.rgp-hover-label')?.textContent === label,
  )!

const box = (n = 1) => slot(n).querySelector<HTMLElement>('.rgp-cb')!
const flush = () => act(() => vi.advanceTimersByTimeAsync(0))
const hover = async (n = 1) => {
  await act(async () => {
    slot(n).dispatchEvent(new Event('pointerover', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(400)
  })
  await flush()
}
const leave = (n = 1) =>
  act(async () => {
    slot(n).dispatchEvent(new Event('pointerout', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(150)
  })
const pointerdown = (el: Element) =>
  act(() => {
    el.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  })

beforeEach(async () => {
  vi.useFakeTimers()
  request.mockReset()
  request.mockImplementation(async () => reply())
  fetchProject.mockReset()
  fetchProject.mockResolvedValue({
    projectId: 'P_1',
    fields: [],
    fieldsTruncated: false,
    items: [projectItem(1), projectItem(2), projectItem(3, 'example-org/other-repo')],
  })
  setUrl('https://github.com/users/example/projects/1/views/1')
  document.body.innerHTML = `<div id="host"></div><div id="table">${issueRow(1)}${issueRow(2)}</div>`
  container = document.getElementById('host')!
  // Like the real gutter, each slot is a React root of its own: React ignores a
  // pointerover whose relatedTarget it manages, which is what F1 turns on.
  await act(async () => {
    for (const n of [1, 2])
      createRoot(slot(n)).render(createElement('span', { className: 'rgp-cb' }, 'x'))
  })
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  root = createRoot(container)
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, createElement(RowHovercard)))
    await vi.advanceTimersByTimeAsync(0)
  })
})

afterEach(() => {
  act(() => root.unmount())
  client.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('opening', () => {
  it('shows the spinner while the details load', async () => {
    request.mockImplementation(() => new Promise(() => {}))
    await hover()
    expect(cardText()).toContain('Loading…')
  })

  it('heads the card with the repository, the title with its number, and an Open badge', async () => {
    await hover()
    expect(cardText()).toContain(REPO)
    expect(card()!.querySelector('.rgp-hover-title')!.textContent).toContain('Plan the launch #1')
    const badge = card()!.querySelector('[data-variant]')!
    expect([badge.textContent, badge.getAttribute('data-variant')]).toEqual(['Open', 'success'])
  })

  it('badges a closed issue Closed in the secondary colour', async () => {
    request.mockImplementation(async () => reply({ state: 'CLOSED' }))
    await hover()
    const badge = card()!.querySelector('[data-variant]')!
    expect([badge.textContent, badge.getAttribute('data-variant')]).toEqual(['Closed', 'secondary'])
  })

  it('lists the project fields with a colour dot on a single-select value', async () => {
    request.mockImplementation(async () =>
      reply({}, [
        {
          name: 'Doing',
          optionId: 'O_1',
          color: 'BLUE',
          field: { id: 'F_s', name: 'Status', dataType: 'SINGLE_SELECT' },
        },
        {
          title: 'Sprint 40',
          iterationId: 'IT_1',
          field: { id: 'F_i', name: 'Sprint', dataType: 'ITERATION' },
        },
      ]),
    )
    await hover()
    expect(labels()).toEqual(['Status', 'Sprint'])
    expect(rowOf('Status').textContent).toContain('Doing')
    expect(rowOf('Status').querySelector('.rgp-hover-dot')).not.toBeNull()
    expect(rowOf('Sprint').textContent).toContain('Sprint 40')
  })
})

describe('assignees and labels', () => {
  const assignees = Array.from({ length: 7 }, (_, i) => ({
    id: `U_${i}`,
    login: `user${i}`,
    avatarUrl: `https://example.com/${i}.png`,
  }))

  it('shows at most five 20px avatars, then every login', async () => {
    request.mockImplementation(async () => reply({ assignees: { nodes: assignees } }))
    await hover()
    const avatars = [...rowOf('Assignees').querySelectorAll('img')]
    expect(avatars.map((a) => a.getAttribute('src'))).toEqual(
      assignees.slice(0, 5).map((a) => a.avatarUrl),
    )
    expect(avatars[0].getAttribute('data-size')).toBe('20')
    // The logins follow as text, so the avatars are decorative.
    expect(avatars.map((a) => a.getAttribute('alt'))).toEqual(['', '', '', '', ''])
    expect(rowOf('Assignees').textContent).toContain(assignees.map((a) => a.login).join(', '))
  })

  it('omits the Assignees row when nobody is assigned', async () => {
    await hover()
    expect(labels()).not.toContain('Assignees')
  })

  it('shows the first six labels with their colours and drops the rest', async () => {
    const nodes = Array.from({ length: 8 }, (_, i) => ({
      id: `L_${i}`,
      name: `label-${i}`,
      color: '0075ca',
    }))
    request.mockImplementation(async () => reply({ labels: { nodes } }))
    await hover()
    const pills = [...rowOf('Labels').querySelectorAll('.rgp-hover-pill')]
    expect(pills.map((p) => p.textContent)).toEqual(nodes.slice(0, 6).map((l) => l.name))
    expect(pills[0].getAttribute('style')).toBeTruthy()
  })
})

describe('relations', () => {
  const issue = (n: number, state = 'OPEN') => ({
    id: `I_${n}`,
    number: n,
    title: `Issue ${n}`,
    state,
  })

  it('shows nothing for an item with no relations', async () => {
    await hover()
    expect(labels()).toEqual([])
  })

  it('shows the parent as plain text', async () => {
    request.mockImplementation(async () =>
      reply({
        parent: { id: 'I_9', number: 9, title: 'Epic', repository: { nameWithOwner: REPO } },
      }),
    )
    await hover()
    expect(rowOf('Parent').textContent).toContain('#9 Epic')
    expect(card()!.querySelector('a')).toBeNull()
  })

  it('shows sub-issue progress from the counts, marks closed ones, and counts the rest', async () => {
    request.mockImplementation(async () =>
      reply({
        subIssuesSummary: { total: 7, completed: 1 },
        subIssues: { nodes: [issue(2, 'CLOSED'), issue(3), issue(4), issue(5), issue(6)] },
      }),
    )
    await hover()
    const row = rowOf('Sub-issues · 1/7')
    expect(row.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('14')
    expect(row.querySelector('[role="progressbar"]')!.getAttribute('aria-label')).toBe('Sub-issues · 1/7')
    const entries = [...row.querySelectorAll('.rgp-hover-entry')]
    expect(entries.map((e) => e.textContent)).toEqual([
      '✓#2 Issue 2',
      '○#3 Issue 3',
      '○#4 Issue 4',
      '○#5 Issue 5',
      '○#6 Issue 6',
    ])
    expect(entries[0].classList.contains('rgp-hover-done')).toBe(true)
    expect(entries[1].classList.contains('rgp-hover-done')).toBe(false)
    expect(row.textContent).toContain('+2 more')
  })

  it('lists Blocked by and Blocking, with +N more past what was fetched', async () => {
    request.mockImplementation(async () =>
      reply({
        blockedBy: { totalCount: 23, nodes: [{ id: 'I_3', number: 3, title: 'Issue 3' }] },
        blocking: { totalCount: 1, nodes: [{ id: 'I_4', number: 4, title: 'Issue 4' }] },
      }),
    )
    await hover()
    expect(labels()).toEqual(['Blocked by', 'Blocking'])
    expect(rowOf('Blocked by').textContent).toContain('#3 Issue 3')
    expect(rowOf('Blocked by').textContent).toContain('+22 more')
    expect(rowOf('Blocking').textContent).toContain('#4 Issue 4')
    expect(rowOf('Blocking').textContent).not.toContain('more')
  })
})

describe('when the details cannot load', () => {
  it('says so, and the next hover fetches again', async () => {
    request.mockRejectedValueOnce(new Error('boom'))
    await hover()
    expect(cardText()).toContain('Could not load details.')
    expect(cardText()).not.toContain('Loading…')

    await leave()
    expect(card()).toBeNull()
    await hover()

    expect(request).toHaveBeenCalledTimes(2)
    expect(cardText()).toContain('Plan the launch #1')
    expect(cardText()).not.toContain('Could not load details.')
  })
})

describe('an item the project read does not have', () => {
  it('says it could not load instead of spinning, once the project items are in', async () => {
    document.getElementById('table')!.insertAdjacentHTML('beforeend', issueRow(9))
    await act(async () => {
      createRoot(slot(9)).render(createElement('span', { className: 'rgp-cb' }, 'x'))
    })
    await hover(9)
    expect(cardText()).toContain('Could not load details.')
    expect(cardText()).not.toContain('Loading…')
    expect(request).not.toHaveBeenCalled()
  })
})

describe('placing the card', () => {
  it('opens above a row near the bottom of the window when the details are already cached', async () => {
    await hover()
    await leave()
    const titleCell = document.querySelector<HTMLElement>('#table [role="rowheader"]')!
    const origRect = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.classList.contains('rgp-hover')) {
        return { top: 0, bottom: 300, left: 0, right: 320, width: 320, height: 300 } as DOMRect
      }
      if (this === titleCell) {
        return {
          top: window.innerHeight - 40,
          bottom: window.innerHeight - 20,
          left: 98,
          right: 420,
          width: 322,
          height: 20,
        } as DOMRect
      }
      return origRect.call(this)
    })
    await hover()
    expect(cardText()).toContain('Plan the launch #1')
    expect(card()!.style.transformOrigin).toBe('bottom left')
  })
})

describe('the cache', () => {
  it('says it could not load when the refetch after a minute fails, not the old details', async () => {
    await hover()
    expect(cardText()).toContain('Plan the launch #1')
    await leave()
    await act(() => vi.advanceTimersByTimeAsync(60_001))

    request.mockRejectedValueOnce(new Error('boom'))
    await hover()

    expect(cardText()).toContain('Could not load details.')
    expect(cardText()).not.toContain('Plan the launch')
  })

  it('reuses the details for a minute, then fetches again', async () => {
    await hover()
    await leave()
    await hover()
    expect(request).toHaveBeenCalledTimes(1)

    await leave()
    await act(() => vi.advanceTimersByTimeAsync(60_001))
    await hover()
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('shares one fetch between hovers while it is still in flight', async () => {
    request.mockImplementation(() => new Promise(() => {}))
    await hover()
    await leave()
    await hover()
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('never serves an error as data', async () => {
    request.mockRejectedValueOnce(new Error('boom'))
    await hover()
    expect(client.getQueryData(['itemDetails', 'PVTI_1'])).toBeUndefined()
  })
})

describe('closing', () => {
  it('keeps card A when the pointer reaches it before row B finishes opening', async () => {
    request.mockImplementation(async (_q: string, v: { itemId: string }) =>
      v.itemId === 'PVTI_2' ? reply({ number: 2, title: 'Other issue' }) : reply(),
    )
    await hover(1)
    expect(cardText()).toContain('Plan the launch #1')

    await act(async () => {
      slot(2).dispatchEvent(
        new MouseEvent('pointerover', { bubbles: true, relatedTarget: slot(1) }),
      )
      await vi.advanceTimersByTimeAsync(200)
      card()!
        .querySelector('.rgp-hover-title')!
        .dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: slot(2) }))
      await vi.advanceTimersByTimeAsync(600)
    })
    await flush()
    expect(cardText()).toContain('Plan the launch #1')
    expect(cardText()).not.toContain('Other issue')
  })

  it('stays open when the pointer goes from the checkbox straight onto the card', async () => {
    await hover()
    await act(async () => {
      box().dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: card() }))
      card()!
        .querySelector('.rgp-hover-title')!
        .dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: box() }))
      await vi.advanceTimersByTimeAsync(150)
    })
    expect(card()).not.toBeNull()
  })

  it('stays closed after a click on the checkbox until the pointer leaves the slot', async () => {
    await hover()
    await pointerdown(box())
    expect(card()).toBeNull()

    // A focus and a small move inside the same slot must not bring it back.
    await act(async () => {
      box().dispatchEvent(new Event('focusin', { bubbles: true }))
      box().dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: slot() }))
      slot().dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: box() }))
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(card()).toBeNull()

    await act(async () => {
      box().dispatchEvent(
        new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body }),
      )
      await vi.advanceTimersByTimeAsync(150)
    })
    await hover()
    expect(card()).not.toBeNull()
  })

  it('does not open for an issue the row stopped showing while the delay ran', async () => {
    await act(async () => {
      slot().dispatchEvent(new Event('pointerover', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(200)
      document.querySelector('#table a')!.setAttribute('href', `/${REPO}/issues/2`)
      await vi.advanceTimersByTimeAsync(300)
    })
    await flush()
    expect(card()).toBeNull()
    expect(request).not.toHaveBeenCalled()
  })

  it('opens after the delay, stays while the pointer is on the card, and closes on leave, blur or click', async () => {
    const at = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
    const over = (el: Element, relatedTarget: Element | null = null) =>
      act(async () => {
        el.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget }))
      })
    const out = (el: Element, relatedTarget: Element | null = null) =>
      act(async () => {
        el.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget }))
      })
    const focus = (type: 'focusin' | 'focusout') =>
      act(async () => {
        box().dispatchEvent(new Event(type, { bubbles: true }))
      })

    // Hover: nothing until the 400 ms delay has run.
    await over(slot())
    await at(399)
    expect(card()).toBeNull()
    await at(1)
    await flush()
    expect(cardText()).toContain('Plan the launch #1')

    // From the checkbox onto the card: stays open. Off the card: closes.
    await out(box(), card())
    await over(card()!.querySelector('.rgp-hover-title')!, box())
    await at(150)
    expect(card()).not.toBeNull()
    await out(card()!.querySelector('.rgp-hover-title')!, document.body)
    await at(150)
    expect(card()).toBeNull()

    // Keyboard focus opens it after the delay, and blur closes it.
    await focus('focusin')
    await at(399)
    expect(card()).toBeNull()
    await at(1)
    await flush()
    expect(card()).not.toBeNull()
    await focus('focusout')
    await at(150)
    expect(card()).toBeNull()

    // A click on the anchor closes it.
    await over(slot())
    await at(400)
    await flush()
    expect(card()).not.toBeNull()
    await pointerdown(box())
    expect(card()).toBeNull()
  })

  it('a click inside the open delay cancels the open and keeps the card shut until the pointer leaves', async () => {
    await act(async () => {
      slot().dispatchEvent(new Event('pointerover', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(200)
    })
    await pointerdown(box())
    await act(async () => {
      box().dispatchEvent(new Event('focusin', { bubbles: true }))
      slot().dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: box() }))
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(card()).toBeNull()

    await act(async () => {
      box().dispatchEvent(
        new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body }),
      )
      await vi.advanceTimersByTimeAsync(150)
    })
    await hover()
    expect(card()).not.toBeNull()
  })

  it('opens on keyboard focus after the delay and closes on blur', async () => {
    await act(async () => {
      box().dispatchEvent(new Event('focusin', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(400)
    })
    await flush()
    expect(cardText()).toContain('Plan the launch #1')

    await act(async () => {
      box().dispatchEvent(new Event('focusout', { bubbles: true }))
      await vi.advanceTimersByTimeAsync(150)
    })
    expect(card()).toBeNull()
  })

  it('closes when the pointer leaves the anchor', async () => {
    await hover()
    await leave()
    expect(card()).toBeNull()
  })

  it('stays open while the pointer crosses from the anchor onto the card, and closes when it leaves the card', async () => {
    await hover()
    await act(async () => {
      slot().dispatchEvent(new Event('pointerout', { bubbles: true }))
      card()!.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: slot() }))
      await vi.advanceTimersByTimeAsync(150)
    })
    expect(card()).not.toBeNull()

    await act(async () => {
      card()!.dispatchEvent(
        new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body }),
      )
      await vi.advanceTimersByTimeAsync(150)
    })
    expect(card()).toBeNull()
  })

  it('closes on a click on its anchor, where ticking a box must not leave it open', async () => {
    await hover()
    await pointerdown(slot())
    expect(card()).toBeNull()
  })

  it('closes on a click anywhere outside the card', async () => {
    await hover()
    await pointerdown(document.getElementById('table')!)
    expect(card()).toBeNull()
  })

  it('stays open on a click inside the card', async () => {
    await hover()
    await pointerdown(card()!.querySelector('.rgp-hover-title')!)
    expect(card()).not.toBeNull()
  })

  it('closes when GitHub reuses its row for another issue', async () => {
    await hover()
    document.querySelector('#table a')!.setAttribute('href', `/${REPO}/issues/2`)
    await flush()
    expect(card()).toBeNull()
  })

  it('closes when its row is removed', async () => {
    await hover()
    slot().closest('[role="row"]')!.remove()
    await flush()
    expect(card()).toBeNull()
  })

  it('watches the table only while the card is open', async () => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe')
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(observe).not.toHaveBeenCalled()
    await hover()
    expect(observe).toHaveBeenCalledTimes(1)
    await leave()
    expect(disconnect).toHaveBeenCalled()
  })

  it('closes on Escape without clearing the selection', async () => {
    selection.scope('users/example/1')
    const k = itemKey(projectItem(1))
    selection.setMany([k], true)
    const stop = installShortcuts({ selectAll: () => {}, clear: () => selection.clear() })
    try {
      await hover()
      expect(card()).not.toBeNull()
      await act(async () => {
        box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      })
      expect(card()).toBeNull()
      expect([...selection.snapshot()]).toEqual([k])
    } finally {
      stop()
      selection.clear()
      selection.scope(null)
    }
  })

  it('marks the card role="tooltip" with an id, and links aria-describedby on the checkbox while open', async () => {
    await hover()
    const el = card()!
    expect(el.getAttribute('role')).toBe('tooltip')
    expect(el.id).toBeTruthy()
    expect(box().getAttribute('aria-describedby')).toBe(el.id)

    await leave()
    expect(card()).toBeNull()
    expect(box().hasAttribute('aria-describedby')).toBe(false)
  })
})

describe('clear of the checkbox gutter', () => {
  it('places the card at the title cell so it stays to the right of the checkbox column', async () => {
    const titleCell = document.querySelector<HTMLElement>('#table [role="rowheader"]')!
    vi.spyOn(box(), 'getBoundingClientRect').mockReturnValue({
      left: 75,
      right: 89,
      top: 111,
      bottom: 125,
      width: 14,
      height: 14,
    } as DOMRect)
    vi.spyOn(titleCell, 'getBoundingClientRect').mockReturnValue({
      left: 98,
      right: 420,
      top: 100,
      bottom: 137,
      width: 322,
      height: 37,
    } as DOMRect)

    await hover()
    expect(Number.parseFloat(card()!.style.left)).toBeGreaterThanOrEqual(98)
  })
})
