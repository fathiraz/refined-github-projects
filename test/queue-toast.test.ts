import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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

import { applyFieldsToNewIssue, snapshotRows } from '@/lib/create-issue-dom'
import { GithubError } from '@/lib/errors'
import type { ProjectItem } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { executeGithubMutation, request, retryDelayMs } from '@/lib/query-client'
import { TRANSFER_RUN, planTransfer } from '@/lib/transfer-plan'
import { type WriteTask, cancelQueue, enqueueWrites, resetRateLimitHold } from '@/lib/write-queue'
import { QueueToast } from '@/ui/queue-toast'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const item = (n: number): ProjectItem => ({
  itemId: `PVTI_${n}`,
  contentId: `CONTENT_${n}`,
  number: n,
  title: `Example task ${n}`,
  typename: 'Issue',
  repo: 'example-org/repo-a',
  repoId: 'R_a',
})

let host: HTMLElement
let root: Root
let release: () => void
let hold: Promise<void>

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  // A write that never answers keeps the run live, which is the state the card is read in.
  hold = new Promise<void>((resolve) => (release = resolve))
  vi.mocked(executeGithubMutation).mockImplementation(() => hold as never)
})

afterEach(() => {
  release()
  act(() => {
    cancelQueue()
    root.unmount()
  })
  host.remove()
  vi.useRealTimers()
  resetRateLimitHold()
  document.querySelectorAll('[role="row"]').forEach((r) => r.remove())
})

describe('the queue card for a transfer run', () => {
  it('reads Transfer and Transferring while the run is live, and offers Stop', async () => {
    const all = [item(1), item(2), item(3)]
    const { tasks } = planTransfer(all.map(itemKey), all, {
      id: 'R_b',
      nameWithOwner: 'example-org/repo-b',
      isPrivate: false,
    })
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      expect(enqueueWrites(tasks, TRANSFER_RUN)).toBe(true)
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(host.querySelector('.rgp-queue-title')?.textContent).toBe('Transfer · 3 items')
    expect(host.querySelector('.rgp-queue-status')?.textContent).toMatch(
      /^Transferring item 1 of 3…/,
    )
    expect(button('Stop')).toBeDefined()
    expect(host.querySelector('.rgp-queue-x')).toBeNull()
  })
})

const task = (n: number): WriteTask => ({
  query: 'mutation Example { example }',
  variables: {},
  label: `Example task ${n}`,
})
const CLOSE = { title: 'Close', verb: 'Closing' }
const card = () => host.querySelector('.rgp-queue')!
const text = (selector: string) => host.querySelector(selector)?.textContent
const click = (el: Element | undefined) => act(async () => (el as HTMLElement).click())
const button = (label: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(label))
/** Lets the pacer's 500 ms gap, and any timer the card runs, go by. */
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
/** Starts a run whose first write lands and whose later ones stay on the wire. */
async function runWithFirstDone(count: number) {
  vi.useFakeTimers()
  let call = 0
  vi.mocked(executeGithubMutation).mockImplementation(((): unknown =>
    ++call === 1 ? Promise.resolve() : hold) as never)
  await act(async () => root.render(createElement(QueueToast)))
  await act(async () => {
    enqueueWrites(
      Array.from({ length: count }, (_, i) => task(i + 1)),
      CLOSE,
    )
  })
  await wait(600)
}

const statuses = () => [...host.querySelectorAll('[role="status"]')]
const sentence = () => statuses()[0]?.textContent
const bar = () => host.querySelector('[role="progressbar"]')

describe('the queue card while a run is live', () => {
  it('is announced politely, as a status region', async () => {
    await runWithFirstDone(2)
    // The card itself is not a live region; one short sentence inside it is.
    expect(card().getAttribute('role')).toBeNull()
    expect(card().getAttribute('aria-live')).toBeNull()
    expect(card().querySelectorAll('[aria-live]')).toHaveLength(0)
    expect(statuses()).toHaveLength(1)
    expect(card().contains(statuses()[0])).toBe(true)
    expect(sentence()).toBe('Closing 2 items.')
  })

  it('shows the settled count and a percentage bar beside it', async () => {
    await runWithFirstDone(2)
    expect(text('.rgp-queue-count')).toBe('1/2')
    expect(text('.rgp-queue-pct')).toBe('50%')
    expect(bar()?.getAttribute('aria-valuenow')).toBe('50')
    expect(bar()?.getAttribute('aria-label')).toBe('1 of 2 done')
  })

  it('draws a decorative spinner while live and none once settled', async () => {
    await runWithFirstDone(2)
    const spinner = card().querySelector('svg[class*="Spinner"]')
    expect(spinner?.getAttribute('aria-hidden')).toBe('true')
    expect(card().querySelector('.rgp-queue-spinner')).toBeNull()
    // A class of ours lets the reduced-motion block switch Primer's unguarded spin off.
    expect(spinner?.classList.contains('rgp-queue-busy')).toBe(true)
    expect(card().textContent).not.toContain('Loading')
  })

  it('names the Stop button while live, and Stop ends the run', async () => {
    await runWithFirstDone(3)
    expect(button('Stop')).toBeDefined()
    expect(host.querySelector('[aria-label="Close"]')).toBeNull()
    await click(button('Stop'))
    expect(host.querySelector('.rgp-queue')).toBeNull()
  })

  it('keeps the status sentence on the phase: item progress and ticks leave it alone', async () => {
    vi.useFakeTimers()
    const settle: Array<() => void> = []
    vi.mocked(executeGithubMutation).mockImplementation((() =>
      new Promise<void>((resolve) => settle.push(resolve))) as never)
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1), task(2), task(3)], CLOSE)
    })
    await wait(600)
    expect(sentence()).toBe('Closing 3 items.')
    for (const n of [1, 2]) {
      await act(async () => settle[n - 1]())
      await wait(600)
      // Item n has settled and the narration moved on; the sentence did not.
      expect(text('.rgp-queue-count')).toBe(`${n}/3`)
      expect(text('.rgp-queue-status')).toContain(`item ${n + 1} of 3`)
      expect(sentence()).toBe('Closing 3 items.')
    }
    await wait(5000)
    expect(sentence()).toBe('Closing 3 items.')
    await act(async () => settle[2]())
    await wait(600)
    expect(sentence()).toBe('Done. 3 of 3 updated. Reload to see the changes.')
  })

  it('keeps the same status element from idle through the run, so it is mounted before its text first changes', async () => {
    await act(async () => root.render(createElement(QueueToast)))
    const idle = statuses()
    expect(idle).toHaveLength(1)
    expect(idle[0].textContent).toBe('')
    expect(host.querySelector('.rgp-queue')).toBeNull()
    await runWithFirstDone(2)
    expect(statuses()[0]).toBe(idle[0])
  })

  it('narrates the item it is on, by name: "Closing item 2 of 3"', async () => {
    await runWithFirstDone(3)
    expect(text('.rgp-queue-status')).toBe('Closing item 2 of 3… (Example task 2)')
  })

  it('counts down a rate-limit wait, second by second', async () => {
    vi.useFakeTimers()
    vi.mocked(retryDelayMs).mockReturnValue(30_000)
    vi.mocked(executeGithubMutation).mockImplementation(((options: {
      retryDelay: (failureCount: number, error: Error) => number
    }) => {
      options.retryDelay(
        0,
        new GithubError({ _tag: 'GithubRateLimitError', message: 'slow down', status: 403 }),
      )
      return hold
    }) as never)
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1)], CLOSE)
    })
    await wait(0)

    expect(card().className).toContain('rgp-queue-paused')
    expect(text('.rgp-queue-callout')).toBe('GitHub asked us to slow down. Trying again in 30 seconds.')
    expect(sentence()).toBe('Paused. Trying again soon.')
    expect(button('Stop')).toBeDefined()
    expect(host.querySelector('[aria-label="Close"]')).toBeNull()
    expect(statuses()[0].contains(host.querySelector('.rgp-queue-callout'))).toBe(false)
    await wait(1000)
    expect(text('.rgp-queue-callout')).toBe('GitHub asked us to slow down. Trying again in 29 seconds.')
    expect(sentence()).toBe('Paused. Trying again soon.')
  })
})

describe('the queue card once a run has settled', () => {
  it('tells the user to reload to see the changes, and offers a Reload button', async () => {
    vi.mocked(executeGithubMutation).mockResolvedValue(undefined as never)
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1)], CLOSE)
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(card().className).toContain('rgp-queue-done')
    expect(text('.rgp-queue-status')).toContain('Done. Reload to see the changes.')
    expect(button('Reload')).toBeDefined()
    expect(sentence()).toBe('Done. 1 of 1 updated. Reload to see the changes.')
    expect(statuses()).toHaveLength(1)
    expect(bar()?.getAttribute('aria-valuenow')).toBe('100')
    expect(bar()?.getAttribute('aria-label')).toBe('1 of 1 done')
    expect(card().querySelector('[class*="Spinner"]')).toBeNull()
  })

  it('names the X Close once the run is not live, and Close clears the card', async () => {
    vi.mocked(executeGithubMutation).mockResolvedValue(undefined as never)
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1)], CLOSE)
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(button('Stop')).toBeUndefined()
    const close = host.querySelector<HTMLElement>('button[aria-label="Close"]')
    expect(close).not.toBeNull()
    await click(close!)
    expect(host.querySelector('.rgp-queue')).toBeNull()
  })

  it('says how many are done and how many failed when the run ends partly failed', async () => {
    vi.useFakeTimers()
    let call = 0
    vi.mocked(executeGithubMutation).mockImplementation(((): unknown =>
      ++call === 1 ? Promise.resolve() : Promise.reject(new Error('boom'))) as never)
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1), task(2), task(3)], CLOSE)
    })
    await wait(1600)
    expect(card().className).toContain('rgp-queue-partial')
    expect(sentence()).toBe('1 of 3 done, 2 failed.')
    expect(statuses()).toHaveLength(1)
    expect(button('Stop')).toBeUndefined()
    expect(host.querySelector('button[aria-label="Close"]')).not.toBeNull()
  })

  it('labels the bar with what is done and what failed, not what merely settled', async () => {
    vi.useFakeTimers()
    let call = 0
    vi.mocked(executeGithubMutation).mockImplementation(((): unknown =>
      ++call === 3 ? Promise.reject(new Error('boom')) : Promise.resolve()) as never)
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1), task(2), task(3)], CLOSE)
    })
    await wait(1600)
    expect(card().className).toContain('rgp-queue-partial')
    expect(bar()?.getAttribute('aria-valuenow')).toBe('100')
    expect(bar()?.getAttribute('aria-label')).toBe('2 of 3 done, 1 failed')
  })

  it('adds the failure to the bar label while the run is still going', async () => {
    vi.useFakeTimers()
    let call = 0
    vi.mocked(executeGithubMutation).mockImplementation(((): unknown =>
      ++call === 1
        ? Promise.resolve()
        : call === 2
          ? Promise.reject(new Error('boom'))
          : hold) as never)
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1), task(2), task(3)], CLOSE)
    })
    await wait(1200)
    expect(card().className).toContain('rgp-queue-running')
    expect(bar()?.getAttribute('aria-valuenow')).toBe('67')
    expect(bar()?.getAttribute('aria-label')).toBe('1 of 3 done, 1 failed')
  })

  it('copies just the titles of the failed items, one per line', async () => {
    vi.useFakeTimers()
    const writeText = vi.fn()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    vi.mocked(executeGithubMutation).mockRejectedValue(new Error('boom'))
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1), task(2)], CLOSE)
    })
    await wait(600)

    expect(card().className).toContain('rgp-queue-partial')
    await click(button('Show 2 failed items'))
    await click(button('Copy failed items'))
    expect(writeText).toHaveBeenCalledWith('Example task 1\nExample task 2')
  })
})

describe('the failed-items toggle on the queue card', () => {
  it('says item after the count, Show and Hide alike', async () => {
    vi.useFakeTimers()
    vi.mocked(executeGithubMutation).mockRejectedValue(new Error('boom'))
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1)], CLOSE)
    })
    await wait(600)

    await click(button('Show 1 failed item'))
    expect(button('Hide 1 failed item')).toBeDefined()
  })
})

describe('the queue card when staged fields cannot be applied to a new issue', () => {
  const CHIP = {
    fieldId: 'F_estimate',
    fieldName: 'Estimate',
    dataType: 'NUMBER',
    optionId: null,
    display: '4',
  }
  const newRow = () =>
    document.body.insertAdjacentHTML(
      'beforeend',
      '<div role="row"><div role="gridcell"><a href="/example-org/example-repo/issues/7">i7</a></div></div>',
    )
  const inProject = (nodes: unknown[]) => ({ repository: { issue: { projectItems: { nodes } } } })
  const failures = () =>
    [...host.querySelectorAll('.rgp-queue-failures li span')].map((s) => s.textContent)
  /** Starts the apply with the card on screen, then lets its row poll (at most 10 s) run out. */
  async function applyNewIssue(before: () => void | Promise<void> = () => {}) {
    vi.useFakeTimers()
    snapshotRows()
    await act(async () => root.render(createElement(QueueToast)))
    await before()
    await act(async () => {
      void applyFieldsToNewIssue([CHIP], 'PVT_1')
    })
    await wait(10_500)
  }

  it('says so when the new issue never shows up in the view', async () => {
    await applyNewIssue()
    await click(button('failed'))
    expect(failures()).toEqual([
      'New issue',
      "The new issue didn't appear in this view — fields not applied.",
    ])
  })

  it('says so when the new issue is not in this project', async () => {
    vi.mocked(request).mockResolvedValue(inProject([]))
    await applyNewIssue(newRow)
    await click(button('failed'))
    expect(failures()).toEqual([
      '#7',
      "#7 created, but it isn't in this project — fields not applied.",
    ])
  })

  it('says so when the issue cannot be looked up', async () => {
    vi.mocked(request).mockRejectedValue(new Error('Something went wrong'))
    await applyNewIssue(newRow)
    await click(button('failed'))
    expect(failures()).toEqual(['#7', 'Something went wrong'])
  })

  it("says so when another run is still going and the fields cannot be queued, once that run's card clears", async () => {
    vi.mocked(request).mockResolvedValue(inProject([{ id: 'PVTI_7', project: { id: 'PVT_1' } }]))
    vi.mocked(executeGithubMutation).mockImplementation((() => hold) as never)
    await applyNewIssue(() => {
      enqueueWrites([task(9)], CLOSE)
      newRow()
    })
    // The Close card is not relabelled while it runs.
    expect(text('.rgp-queue-title')).toBe('Close · 1 item')
    release()
    await wait(600)
    expect(card().className).toContain('rgp-queue-done')
    await wait(5_000) // the clean Close card clears itself, and the held-back failure lands

    expect(text('.rgp-queue-title')).toBe('New issue · 1 item')
    await click(button('failed'))
    expect(failures()).toEqual(['#7', 'Another run is still in progress — fields not applied.'])
  })
})

/** The phase-tint selectors the stylesheet really ships for one phase: every selector of a
 *  rule that sets the attention or success colour and is scoped to `.rgp-queue-<phase> `. */
function phaseTintSelectors(phase: string): string[] {
  const css = readFileSync(resolve(process.cwd(), 'src/entries/content/style.css'), 'utf8').replace(
    /\/\*[\s\S]*?\*\//g,
    '',
  )
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /color:\s*var\(--fgColor-(attention|success)\)/.test(body))
    .flatMap(([, sel]) => sel.split(','))
    .map((s) => s.trim())
    .filter((s) => s.startsWith(`.rgp-queue-${phase} `) && s.includes('.rgp-queue-head'))
}

/** The stub's IconButton draws no icon, so put in the markup the real one has: an svg inside a button in the head. */
function buttonIcon(): Element {
  const button = document.createElement('button')
  button.innerHTML = '<svg></svg>'
  card().querySelector('.rgp-queue-head')!.append(button)
  return button.querySelector('svg')!
}

const tinted = (phase: string, el: Element) => phaseTintSelectors(phase).some((s) => el.matches(s))

describe('the phase tint, matched against the rendered card', () => {
  it('tints the paused spinner, and never a button icon', async () => {
    vi.useFakeTimers()
    vi.mocked(retryDelayMs).mockReturnValue(30_000)
    vi.mocked(executeGithubMutation).mockImplementation(((options: {
      retryDelay: (failureCount: number, error: Error) => number
    }) => {
      options.retryDelay(
        0,
        new GithubError({ _tag: 'GithubRateLimitError', message: 'slow down', status: 403 }),
      )
      return hold
    }) as never)
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1)], CLOSE)
    })
    await wait(0)

    expect(card().className).toContain('rgp-queue-paused')
    const spinner = card().querySelector('svg[class*="Spinner"]')!
    expect(spinner.parentElement?.classList.contains('rgp-queue-head')).toBe(false) // Primer boxes it
    expect(tinted('paused', spinner)).toBe(true)
    expect(tinted('paused', buttonIcon())).toBe(false)
  })

  it('tints the partial status icon, not a button icon', async () => {
    vi.useFakeTimers()
    vi.mocked(executeGithubMutation).mockRejectedValue(new Error('boom'))
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1)], CLOSE)
    })
    await wait(600)

    expect(card().className).toContain('rgp-queue-partial')
    const status = card().querySelector('.rgp-queue-head > svg')!
    expect(tinted('partial', status)).toBe(true)
    expect(tinted('partial', buttonIcon())).toBe(false)
  })

  it('tints the done status icon, not a button icon', async () => {
    vi.mocked(executeGithubMutation).mockResolvedValue(undefined as never)
    await act(async () => root.render(createElement(QueueToast)))
    await act(async () => {
      enqueueWrites([task(1)], CLOSE)
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    expect(card().className).toContain('rgp-queue-done')
    const status = card().querySelector('.rgp-queue-head > svg')!
    expect(tinted('done', status)).toBe(true)
    expect(tinted('done', buttonIcon())).toBe(false)
  })
})
