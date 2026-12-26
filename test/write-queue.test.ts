import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest'
import { AsyncQueuer } from '@tanstack/pacer'
import {
  executeGithubMutation,
  queryClient,
  request,
  retryDelayMs,
  shouldRetry,
} from '@/lib/query-client'
import { GithubError } from '@/lib/errors'
import { UPDATE_ITEM_FIELD } from '@/lib/github'
import {
  canRetry,
  cancelQueue,
  enqueueWrites,
  isQueueLive,
  queuePhase,
  reportFailure,
  resetRateLimitHold,
  retryFailed,
  unloadGuard,
  type QueueState,
  type WriteTask,
  useQueueState,
} from '@/lib/write-queue'

vi.mock('@/lib/query-client', () => ({
  request: vi.fn(),
  shouldRetry: vi.fn(),
  retryDelayMs: vi.fn(),
  executeGithubMutation: vi.fn(),
  queryClient: { invalidateQueries: vi.fn() },
}))

/** Mirrors TanStack's retryer, in its order: the failed attempt is followed by a
 *  `retryDelay` call, and only then by the `retry` decision — so the delay
 *  callback also runs for the failure that gives up. Nothing here knows about
 *  Cancel: whether a retry that wakes after it still sends is up to `mutationFn`. */
function mockExecuteGithubMutation(): void {
  vi.mocked(executeGithubMutation).mockImplementation(async (options, variables) => {
    for (let failureCount = 0; ; failureCount++) {
      try {
        return await options.mutationFn!(variables, undefined as never)
      } catch (error) {
        const delay = options.retryDelay
        const wait =
          typeof delay === 'function'
            ? delay(failureCount, error as Error)
            : typeof delay === 'number'
              ? delay
              : vi.mocked(retryDelayMs)(failureCount, error as Error)
        if (!vi.mocked(shouldRetry)(failureCount, error as Error)) throw error
        await new Promise((r) => setTimeout(r, wait))
      }
    }
  })
}

const rateLimit = (retryAfter = 0) =>
  new GithubError({ _tag: 'GithubRateLimitError', message: 'slow down', status: 403, retryAfter })
const serverError = () =>
  new GithubError({ _tag: 'GithubServerError', message: 'down', status: 500 })
const task = (item: string, label = item): WriteTask => ({
  query: UPDATE_ITEM_FIELD,
  variables: { project: 'P', item, field: 'F', value: {} },
  label,
})
// A write left hanging would keep the queue's single slot for every later test, so every
// gate a test opens is released again in `afterEach`, whatever the test's outcome.
const openGates: { resolve: (v: never) => void }[] = []
function deferred<T = unknown>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  const gate = { promise, resolve, reject }
  openGates.push(gate as { resolve: (v: never) => void })
  return gate
}

test('queue runs tasks one at a time with a gap between them', async () => {
  const starts: number[] = []
  const q = new AsyncQueuer<number>(
    async () => {
      starts.push(Date.now())
      await new Promise((r) => setTimeout(r, 5))
    },
    { concurrency: 1, wait: 40, started: true },
  )

  q.addItem(1)
  q.addItem(2)
  await new Promise((r) => setTimeout(r, 200))

  expect(starts.length).toBe(2)
  expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(40)
})

// The module holds one singleton run's state, so every test below reads it
// through the real `useQueueState` hook (mounted just long enough to read the
// snapshot) rather than a private accessor that doesn't exist in production.
function currentState(): QueueState {
  let captured!: QueueState
  function Probe() {
    captured = useQueueState()
    return null
  }
  const container = document.createElement('div')
  const root = createRoot(container)
  act(() => {
    root.render(createElement(Probe))
  })
  act(() => {
    root.unmount()
  })
  return captured
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting for condition')
    await new Promise((r) => setTimeout(r, 5))
  }
}

beforeEach(() => {
  mockExecuteGithubMutation()
})

afterEach(async () => {
  for (const gate of openGates.splice(0)) gate.resolve(undefined as never)
  await new Promise((r) => setTimeout(r, 0)) // let a released write finish before the reset
  resetRateLimitHold() // outlives Cancel by design, so a test has to drop it itself
  cancelQueue()
  vi.resetAllMocks()
})

test('a run started after a previous one settled does not accumulate its counts', async () => {
  vi.mocked(request).mockResolvedValue(undefined as never)

  enqueueWrites([
    {
      query: UPDATE_ITEM_FIELD,
      variables: { project: 'P', item: 'I1', field: 'F', value: {} },
      label: 'one',
    },
  ])
  await waitFor(() => queuePhase(currentState()) === 'done')
  expect(currentState()).toMatchObject({ total: 1, done: 1, failed: 0, failures: [] })

  enqueueWrites([
    {
      query: UPDATE_ITEM_FIELD,
      variables: { project: 'P', item: 'I2', field: 'F', value: {} },
      label: 'two',
    },
    {
      query: UPDATE_ITEM_FIELD,
      variables: { project: 'P', item: 'I3', field: 'F', value: {} },
      label: 'three',
    },
  ])
  await waitFor(() => queuePhase(currentState()) === 'done')

  // 2, not 1 (stale) + 2 (new) — a settled run must not carry its counts forward.
  expect(currentState()).toMatchObject({ total: 2, done: 2, failed: 0, failures: [] })
})

test('cancelling during a retry wait resets state immediately and the orphaned retry never resurfaces', async () => {
  let calls = 0
  vi.mocked(request).mockImplementation(async () => {
    calls++
    throw rateLimit()
  })
  vi.mocked(shouldRetry).mockImplementation((n) => n < 2)
  vi.mocked(retryDelayMs).mockReturnValue(50)

  enqueueWrites([
    {
      query: UPDATE_ITEM_FIELD,
      variables: { project: 'P', item: 'I1', field: 'F', value: {} },
      label: 'one',
    },
  ])

  // Let the first attempt fail so the task is sitting inside its retry `sleep`.
  await waitFor(() => calls === 1)
  expect(queuePhase(currentState())).toBe('paused')

  cancelQueue()
  expect(queuePhase(currentState())).toBe('idle')

  // Give the orphaned retry's sleep time to resolve.
  await new Promise((r) => setTimeout(r, 150))

  // It must not have retried again, nor mutated state back out of idle.
  expect(calls).toBe(1)
  expect(currentState()).toMatchObject({
    total: 0,
    done: 0,
    failed: 0,
    running: false,
    pausedUntil: null,
  })

  // A fresh run right after must be untouched by the cancelled one.
  vi.mocked(request).mockResolvedValue(undefined as never)
  enqueueWrites([
    {
      query: UPDATE_ITEM_FIELD,
      variables: { project: 'P', item: 'I2', field: 'F', value: {} },
      label: 'two',
    },
  ])
  await waitFor(() => queuePhase(currentState()) === 'done')
  expect(currentState()).toMatchObject({ total: 1, done: 1, failed: 0, failures: [] })
})

test('a clean run clears its own card once the dismiss window closes', async () => {
  vi.useFakeTimers()
  try {
    vi.mocked(request).mockResolvedValue(undefined as never)
    enqueueWrites([
      {
        query: UPDATE_ITEM_FIELD,
        variables: { project: 'P', item: 'I1', field: 'F', value: {} },
        label: 'one',
      },
    ])

    // The task settles near-instantly (the mock resolves on the next
    // microtask), so the 5s dismiss window starts counting from here.
    await vi.advanceTimersByTimeAsync(100)
    expect(queuePhase(currentState())).toBe('done')

    // The user gets the whole window — long enough to read the line and
    // reach Reload, so the card must still be there just under 5s.
    await vi.advanceTimersByTimeAsync(4_400)
    expect(queuePhase(currentState())).toBe('done')

    await vi.advanceTimersByTimeAsync(600)
    expect(queuePhase(currentState())).toBe('idle')
  } finally {
    vi.useRealTimers()
  }
})

test("a run started inside the dismiss window survives the previous run's timer", async () => {
  vi.useFakeTimers()
  try {
    vi.mocked(request).mockResolvedValue(undefined as never)
    enqueueWrites([
      {
        query: UPDATE_ITEM_FIELD,
        variables: { project: 'P', item: 'I1', field: 'F', value: {} },
        label: 'one',
      },
    ])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(queuePhase(currentState())).toBe('done')

    // Second bulk edit, one second into the first run's 5s window.
    await vi.advanceTimersByTimeAsync(1_000)
    enqueueWrites([
      {
        query: UPDATE_ITEM_FIELD,
        variables: { project: 'P', item: 'I2', field: 'F', value: {} },
        label: 'two',
      },
    ])

    // The first run's dismiss would fire in here. Left pending it calls
    // `cancelQueue`, which bumps the generation and discards this run's
    // results — the card would vanish mid-edit.
    await vi.advanceTimersByTimeAsync(4_000)
    expect(queuePhase(currentState())).toBe('done')
    expect(currentState()).toMatchObject({ total: 1, done: 1, failed: 0 })
  } finally {
    vi.useRealTimers()
  }
})

test('a run with failures keeps its card so the failure list stays reachable', async () => {
  vi.useFakeTimers()
  try {
    vi.mocked(request).mockRejectedValue(new Error('403 Forbidden'))
    vi.mocked(shouldRetry).mockReturnValue(false)
    enqueueWrites([
      {
        query: UPDATE_ITEM_FIELD,
        variables: { project: 'P', item: 'I1', field: 'F', value: {} },
        label: 'one',
      },
    ])

    await vi.advanceTimersByTimeAsync(1_000)
    expect(queuePhase(currentState())).toBe('partial')

    // Dismissing this card discards `failures` — and with them Retry Failed
    // and Copy Error Log — so it waits for the user, however long that is.
    await vi.advanceTimersByTimeAsync(30_000)
    expect(queuePhase(currentState())).toBe('partial')
    expect(currentState().failures).toHaveLength(1)
  } finally {
    vi.useRealTimers()
  }
})

test('a run names itself so a rename card does not read "Bulk update"', async () => {
  vi.mocked(request).mockResolvedValue(undefined as never)

  enqueueWrites([{ query: 'mutation A { a }', variables: { id: 'X' }, label: 'one' }], {
    title: 'Rename',
    verb: 'Renaming',
  })
  await waitFor(() => queuePhase(currentState()) === 'done')

  expect(vi.mocked(request)).toHaveBeenCalledWith('mutation A { a }', { id: 'X' })
  expect(currentState()).toMatchObject({ title: 'Rename', verb: 'Renaming' })
})

test('an unnamed run falls back to the field-edit wording', async () => {
  vi.mocked(request).mockResolvedValue(undefined as never)
  enqueueWrites([{ query: 'mutation A { a }', variables: {}, label: 'one' }])
  await waitFor(() => queuePhase(currentState()) === 'done')
  expect(currentState()).toMatchObject({ title: 'Bulk update', verb: 'Updating' })
})

test('feeds an earlier task result into a later task via a thunk', async () => {
  const sent: Record<string, unknown>[] = []
  vi.mocked(request).mockImplementation(async (_q, v) => {
    sent.push(v as Record<string, unknown>)
    return { createIssue: { issue: { id: 'I_new' } } } as never
  })

  let created = ''
  enqueueWrites([
    {
      query: 'first',
      variables: { title: 'x' },
      label: 'x',
      onData: (d) => {
        created = (d as { createIssue: { issue: { id: string } } }).createIssue.issue.id
      },
    },
    { query: 'second', variables: () => ({ content: created }), label: 'x' },
  ])

  await waitFor(() => queuePhase(currentState()) === 'done')
  expect(sent[1]).toEqual({ content: 'I_new' })
})

test('refuses a second run while one is live, so the card never mislabels', () => {
  vi.mocked(request).mockResolvedValue(undefined as never)
  const t = {
    query: UPDATE_ITEM_FIELD,
    variables: { project: 'P', item: 'I1', field: 'F', value: {} },
    label: 'one',
  }
  expect(enqueueWrites([t], { title: 'Bulk update', verb: 'Updating' })).toBe(true)
  expect(enqueueWrites([t], { title: 'Duplicate', verb: 'Duplicating' })).toBe(false)
})

describe('reportFailure', () => {
  it('lands a partial card for a failure with no request behind it', () => {
    reportFailure({ title: 'New issue', verb: 'Applying fields' }, '#121', 'not in this project')
    const s = currentState()
    expect(queuePhase(s)).toBe('partial')
    expect(s.title).toBe('New issue')
    expect(s.total).toBe(1)
    expect(s.failed).toBe(1)
    expect(s.failures[0].message).toBe('not in this project')
    expect(s.failures[0].task.label).toBe('#121')
  })

  it('is skipped by Retry, which has no request to re-send', () => {
    reportFailure({ title: 'New issue', verb: 'Applying fields' }, '#121', 'not in this project')
    retryFailed()
    expect(currentState().total).toBe(0)
  })

  it("leaves another run's live card alone, and lands once that card is cleared", async () => {
    const gate = deferred()
    vi.mocked(request).mockImplementation(() => gate.promise as Promise<never>)
    enqueueWrites([task('I1')], { title: 'Rename', verb: 'Renaming' })
    await waitFor(() => vi.mocked(request).mock.calls.length === 1)

    reportFailure({ title: 'New issue', verb: 'Applying fields' }, '#121', 'fields not applied')
    expect(currentState()).toMatchObject({ title: 'Rename', total: 1, failed: 0, running: true })

    cancelQueue()
    expect(currentState()).toMatchObject({ title: 'New issue', total: 1, failed: 1 })
    expect(currentState().failures[0].message).toBe('fields not applied')
    cancelQueue()
    expect(queuePhase(currentState())).toBe('idle')
  })

  it("leaves another run's settled partial card untouched, Retry Failed included", async () => {
    vi.mocked(shouldRetry).mockReturnValue(false)
    vi.mocked(request).mockRejectedValue(serverError())
    enqueueWrites([task('I1')], { title: 'Rename', verb: 'Renaming' })
    await waitFor(() => queuePhase(currentState()) === 'partial')

    reportFailure({ title: 'New issue', verb: 'Applying fields' }, '#121', 'fields not applied')
    expect(currentState()).toMatchObject({ title: 'Rename', total: 1, failed: 1 })
    expect(canRetry(currentState())).toBe(true)

    cancelQueue()
    expect(currentState()).toMatchObject({ title: 'New issue', failed: 1 })
    cancelQueue()
  })

  it('Retry Failed keeps a held-back failure: it lands once the retried run clears', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockReturnValue(false)
      vi.mocked(request).mockRejectedValueOnce(serverError())
      enqueueWrites([task('I1')], { title: 'Rename', verb: 'Renaming' })
      await vi.advanceTimersByTimeAsync(0)
      expect(queuePhase(currentState())).toBe('partial')
      reportFailure({ title: 'New issue', verb: 'Applying fields' }, '#121', 'fields not applied')

      vi.mocked(request).mockResolvedValue(undefined as never)
      retryFailed()
      await vi.advanceTimersByTimeAsync(1_000)
      expect(currentState()).toMatchObject({ title: 'Rename', done: 1 })
      await vi.advanceTimersByTimeAsync(5_000) // the clean Rename card clears itself
      expect(currentState()).toMatchObject({ title: 'New issue', failed: 1 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('the test seam drops a held-back failure, so it cannot land in the next test', async () => {
    const gate = deferred()
    vi.mocked(request).mockImplementation(() => gate.promise as Promise<never>)
    enqueueWrites([task('I1')], { title: 'Rename', verb: 'Renaming' })
    await waitFor(() => vi.mocked(request).mock.calls.length === 1)
    reportFailure({ title: 'New issue', verb: 'Applying fields' }, '#121', 'fields not applied')

    resetRateLimitHold() // what afterEach runs, before its own cancelQueue()
    cancelQueue()
    expect(queuePhase(currentState())).toBe('idle')
    gate.resolve(undefined as never)
  })

  it('joins a card of its own run, live or settled', () => {
    const run = { title: 'New issue', verb: 'Applying fields' }
    reportFailure(run, '#1', 'a')
    reportFailure(run, '#2', 'b')
    expect(currentState().failures.map((f) => f.task.label)).toEqual(['#1', '#2'])
  })
})

describe('cancel', () => {
  it('sends nothing more, even for a retry that was waiting out a rate limit', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(request).mockRejectedValue(rateLimit(5))
      vi.mocked(shouldRetry).mockImplementation((n) => n < 2)
      vi.mocked(retryDelayMs).mockReturnValue(5_000)
      enqueueWrites([task('I1')])
      await vi.advanceTimersByTimeAsync(100)
      expect(vi.mocked(request)).toHaveBeenCalledTimes(1)

      cancelQueue()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(vi.mocked(request)).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the pacing gap: Retry Failed right after a failure still waits out the 500 ms', async () => {
    vi.useFakeTimers()
    try {
      resetRateLimitHold() // start from a queue with no gap pending from an earlier test
      vi.mocked(shouldRetry).mockReturnValue(false)
      const sent: number[] = []
      vi.mocked(request).mockImplementation(async () => {
        sent.push(Date.now())
        throw serverError()
      })
      enqueueWrites([task('I1')])
      await vi.advanceTimersByTimeAsync(0)
      expect(currentState()).toMatchObject({ failed: 1, running: false })

      retryFailed() // Cancel, then a new run, in the same tick
      await vi.advanceTimersByTimeAsync(400)
      expect(sent).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(200)
      expect(sent).toHaveLength(2)
      expect(sent[1] - sent[0]).toBeGreaterThanOrEqual(500)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a write in flight at Cancel keeps the next run waiting for its slot', async () => {
    const gate = deferred()
    let inFlight = 0
    let peak = 0
    vi.mocked(request).mockImplementation(async () => {
      inFlight++
      peak = Math.max(peak, inFlight)
      await gate.promise
      inFlight--
    })
    enqueueWrites([task('I1')])
    await waitFor(() => inFlight === 1)
    cancelQueue()
    enqueueWrites([task('I2')])
    await new Promise((r) => setTimeout(r, 50))
    expect(vi.mocked(request)).toHaveBeenCalledTimes(1)
    gate.resolve(undefined)
    await waitFor(() => vi.mocked(request).mock.calls.length === 2)
    expect(peak).toBe(1)
  })
})

describe('rate limits', () => {
  it('a third rate limit in a row still holds the next write for its Retry-After', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockImplementation((n) => n < 2)
      vi.mocked(retryDelayMs).mockImplementation((_n, e) => (e as GithubError).retryAfter * 1000)
      const sent: { item: string; at: number }[] = []
      vi.mocked(request).mockImplementation(async (_q, v) => {
        const item = (v as { item: string }).item
        sent.push({ item, at: Date.now() })
        if (item === 'I1') throw rateLimit(10)
      })
      enqueueWrites([task('I1'), task('I2')])

      // I1 fails three times, 10 s apart. Five seconds after the third failure its
      // window is still open: 500 ms of pacing alone would already have sent I2.
      await vi.advanceTimersByTimeAsync(25_000)
      expect(sent.map((s) => s.item)).toEqual(['I1', 'I1', 'I1'])
      await vi.advanceTimersByTimeAsync(10_000)
      expect(sent.map((s) => s.item)).toEqual(['I1', 'I1', 'I1', 'I2'])
      expect(sent[3].at - sent[2].at).toBe(10_000)
    } finally {
      vi.useRealTimers()
    }
  })

  it('the hold survives Cancel: a new run waits out the same window', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockReturnValue(false)
      vi.mocked(retryDelayMs).mockImplementation((_n, e) => (e as GithubError).retryAfter * 1000)
      const began = Date.now()
      const sent: number[] = []
      vi.mocked(request).mockImplementationOnce(async () => {
        throw rateLimit(30)
      })
      vi.mocked(request).mockImplementation(async () => {
        sent.push(Date.now())
      })
      enqueueWrites([task('I1')])
      await vi.advanceTimersByTimeAsync(1_000)
      expect(currentState()).toMatchObject({ failed: 1, running: false })
      cancelQueue()

      enqueueWrites([task('I2')])
      await vi.advanceTimersByTimeAsync(27_000) // 28 s in: inside the window
      expect(sent).toEqual([])
      expect(queuePhase(currentState())).toBe('paused') // the new run says why it waits
      expect(currentState().pausedUntil).toBeGreaterThan(Date.now())
      await vi.advanceTimersByTimeAsync(5_000) // 33 s in: past it
      expect(sent).toHaveLength(1)
      expect(sent[0] - began).toBeGreaterThanOrEqual(30_000)
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the countdown while a hold is open, then clears it', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockReturnValue(false)
      vi.mocked(retryDelayMs).mockReturnValue(20_000)
      vi.mocked(request).mockImplementationOnce(async () => {
        throw rateLimit(20)
      })
      vi.mocked(request).mockResolvedValue(undefined as never)
      enqueueWrites([task('I1'), task('I2')])

      await vi.advanceTimersByTimeAsync(10_000)
      const held = currentState()
      expect(queuePhase(held)).toBe('paused')
      expect(held.pausedUntil).toBeGreaterThan(Date.now())
      expect(vi.mocked(request)).toHaveBeenCalledTimes(1) // I2 is waiting, not sent

      await vi.advanceTimersByTimeAsync(15_000)
      expect(vi.mocked(request)).toHaveBeenCalledTimes(2)
      expect(currentState()).toMatchObject({
        done: 1,
        failed: 1,
        running: false,
        pausedUntil: null,
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('the card leaves the paused phase once the retry goes out', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockImplementation((n) => n < 2)
      vi.mocked(retryDelayMs).mockReturnValue(5_000)
      const retry = deferred()
      vi.mocked(request).mockImplementationOnce(async () => {
        throw rateLimit(5)
      })
      vi.mocked(request).mockImplementation(() => retry.promise as Promise<never>)
      enqueueWrites([task('I1'), task('I2')])

      await vi.advanceTimersByTimeAsync(1_000)
      expect(queuePhase(currentState())).toBe('paused')
      await vi.advanceTimersByTimeAsync(5_000) // the wait is over and the retry is on the wire
      expect(vi.mocked(request)).toHaveBeenCalledTimes(2)
      expect(currentState().pausedUntil).toBeNull()
      expect(queuePhase(currentState())).toBe('running')
      retry.resolve(undefined)
      await vi.advanceTimersByTimeAsync(1_000)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a failure that is not a rate limit never shows the paused phase', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockReturnValue(false)
      vi.mocked(retryDelayMs).mockReturnValue(10_000) // a long window, were it wrongly honoured
      const second = deferred()
      vi.mocked(request).mockImplementationOnce(async () => {
        throw serverError()
      })
      vi.mocked(request).mockImplementation(() => second.promise as Promise<never>)
      enqueueWrites([task('I1'), task('I2')])

      await vi.advanceTimersByTimeAsync(1_200) // I1 failed, I2 is on the wire
      expect(vi.mocked(request)).toHaveBeenCalledTimes(2)
      expect(currentState()).toMatchObject({ failed: 1, current: 'I2', pausedUntil: null })
      expect(queuePhase(currentState())).toBe('running')
      second.resolve(undefined)
      await vi.advanceTimersByTimeAsync(100)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the queue run', () => {
  it('sends writes one at a time, at least 500 ms apart', async () => {
    vi.useFakeTimers()
    try {
      const starts: number[] = []
      let inFlight = 0
      let overlap = 0
      vi.mocked(request).mockImplementation(async () => {
        starts.push(Date.now())
        overlap = Math.max(overlap, ++inFlight)
        await new Promise((r) => setTimeout(r, 100))
        inFlight--
      })
      enqueueWrites([task('I1'), task('I2'), task('I3')])
      await vi.advanceTimersByTimeAsync(5_000)

      expect(starts).toHaveLength(3)
      expect(overlap).toBe(1)
      expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(500)
      expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(500)
    } finally {
      vi.useRealTimers()
    }
  })

  it('counts each write as it settles, failures included', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockReturnValue(false)
      vi.mocked(retryDelayMs).mockReturnValue(0)
      const gates = [deferred(), deferred(), deferred()]
      let n = 0
      vi.mocked(request).mockImplementation(() => gates[n++].promise as Promise<never>)
      enqueueWrites([task('I1'), task('I2'), task('I3')])

      await vi.advanceTimersByTimeAsync(10)
      expect(currentState()).toMatchObject({ total: 3, done: 0, failed: 0, running: true })
      gates[0].resolve(undefined)
      await vi.advanceTimersByTimeAsync(600)
      expect(currentState()).toMatchObject({ done: 1, failed: 0 })
      gates[1].reject(serverError())
      await vi.advanceTimersByTimeAsync(600)
      expect(currentState()).toMatchObject({ done: 1, failed: 1 })
      gates[2].resolve(undefined)
      await vi.advanceTimersByTimeAsync(600)
      expect(currentState()).toMatchObject({ done: 2, failed: 1, total: 3, running: false })
    } finally {
      vi.useRealTimers()
    }
  })

  it('records a failed write and still runs the rest', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockReturnValue(false)
      vi.mocked(retryDelayMs).mockReturnValue(0)
      vi.mocked(request).mockImplementation(async (_q, v) => {
        if ((v as { item: string }).item === 'I1') throw serverError()
      })
      enqueueWrites([task('I1', 'first'), task('I2'), task('I3')])
      await vi.advanceTimersByTimeAsync(5_000)

      expect(vi.mocked(request)).toHaveBeenCalledTimes(3)
      const s = currentState()
      expect(s).toMatchObject({ total: 3, done: 2, failed: 1 })
      expect(s.failures.map((f) => [f.task.label, f.message])).toEqual([['first', 'down']])
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('an exclusive run', () => {
  const exclusive = { title: 'Transfer', verb: 'Transferring', exclusive: true }

  it('is refused while a run of its own name is live, and accepted once that run has ended', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockReturnValue(false)
      vi.mocked(request).mockResolvedValue(undefined as never)
      expect(enqueueWrites([task('I1')], exclusive)).toBe(true)
      expect(enqueueWrites([task('I1')], exclusive)).toBe(false)
      expect(currentState()).toMatchObject({ title: 'Transfer', total: 1 })
      await vi.advanceTimersByTimeAsync(2_000)
      expect(currentState()).toMatchObject({ running: false, done: 1, total: 1 })
      expect(enqueueWrites([task('I2')], exclusive)).toBe(true)
      expect(vi.mocked(request)).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not change how two plain runs of one name behave: they still join', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockReturnValue(false)
      vi.mocked(request).mockResolvedValue(undefined as never)
      expect(enqueueWrites([task('I1')])).toBe(true)
      expect(enqueueWrites([task('I2')])).toBe(true)
      expect(currentState()).toMatchObject({ title: 'Bulk update', total: 2 })
      await vi.advanceTimersByTimeAsync(3_000)
      expect(vi.mocked(request)).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('is not blocked by Retry Failed, which ends the run it re-sends', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockReturnValue(false)
      vi.mocked(retryDelayMs).mockReturnValue(0)
      vi.mocked(request)
        .mockRejectedValueOnce(serverError())
        .mockResolvedValue(undefined as never)
      enqueueWrites([task('I1')], exclusive)
      await vi.advanceTimersByTimeAsync(2_000)
      expect(currentState()).toMatchObject({ running: false, failed: 1 })
      retryFailed()
      await vi.advanceTimersByTimeAsync(2_000)
      expect(vi.mocked(request)).toHaveBeenCalledTimes(2)
      expect(currentState()).toMatchObject({ running: false, done: 1, failed: 0 })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('retry failed', () => {
  it('re-sends only the writes that failed on the wire', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(shouldRetry).mockReturnValue(false)
      vi.mocked(retryDelayMs).mockReturnValue(0)
      const gate = deferred()
      const sent: string[] = []
      let i2Calls = 0
      vi.mocked(request).mockImplementation(async (_q, v) => {
        const item = (v as { item: string }).item
        sent.push(item)
        if (item === 'I2' && ++i2Calls === 1) {
          await gate.promise
          throw serverError()
        }
      })
      enqueueWrites([task('I1'), task('I2')])
      await vi.advanceTimersByTimeAsync(1_200) // I2 is on the wire
      reportFailure({ title: 'Bulk update', verb: 'Updating' }, '#9', 'not in this project')
      gate.resolve(undefined)
      await vi.advanceTimersByTimeAsync(700)
      expect(currentState().failures.map((f) => f.task.label)).toEqual(['#9', 'I2'])
      expect(canRetry(currentState())).toBe(true)

      sent.length = 0
      retryFailed()
      await vi.advanceTimersByTimeAsync(1_000) // inside the clean-run dismiss window
      expect(sent).toEqual(['I2'])
      expect(currentState()).toMatchObject({ total: 1, done: 1, failed: 0 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('is offered only when a failure has a request behind it', () => {
    reportFailure({ title: 'New issue', verb: 'Applying fields' }, '#121', 'not in this project')
    expect(canRetry(currentState())).toBe(false)
  })
})

describe('after a run', () => {
  it('a run that ends invalidates the project query once', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(request).mockResolvedValue(undefined as never)
      enqueueWrites([task('I1'), task('I2')])
      await vi.advanceTimersByTimeAsync(3_000)
      expect(vi.mocked(queryClient.invalidateQueries)).toHaveBeenCalledTimes(1)
      expect(vi.mocked(queryClient.invalidateQueries)).toHaveBeenCalledWith({
        queryKey: ['fields'],
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('a failure with no request behind it changes nothing, so it invalidates nothing', () => {
    reportFailure({ title: 'New issue', verb: 'Applying fields' }, '#121', 'not in this project')
    expect(vi.mocked(queryClient.invalidateQueries)).not.toHaveBeenCalled()
  })

  it('cancelling a live run invalidates, and so does the write that lands after it', async () => {
    vi.useFakeTimers()
    try {
      const onTheWire = deferred()
      vi.mocked(request).mockImplementation(() => onTheWire.promise as Promise<never>)
      enqueueWrites([task('I1')])
      await vi.advanceTimersByTimeAsync(100)

      cancelQueue()
      expect(vi.mocked(queryClient.invalidateQueries)).toHaveBeenCalledTimes(1)
      onTheWire.resolve(undefined)
      await vi.advanceTimersByTimeAsync(100)
      expect(vi.mocked(queryClient.invalidateQueries)).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('dismissing a finished card does not invalidate again', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(request).mockResolvedValue(undefined as never)
      enqueueWrites([task('I1')])
      await vi.advanceTimersByTimeAsync(1_000)
      expect(vi.mocked(queryClient.invalidateQueries)).toHaveBeenCalledTimes(1)
      cancelQueue()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(vi.mocked(queryClient.invalidateQueries)).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('leaving the page', () => {
  const event = () =>
    ({ preventDefault: vi.fn(), returnValue: undefined as unknown }) as unknown as BeforeUnloadEvent

  it('is live from the first queued write until the run settles or is cancelled', async () => {
    vi.useFakeTimers()
    try {
      const first = deferred()
      vi.mocked(request).mockImplementation(() => first.promise as Promise<never>)
      expect(isQueueLive()).toBe(false)
      enqueueWrites([task('I1')])
      expect(isQueueLive()).toBe(true)
      await vi.advanceTimersByTimeAsync(100)
      first.resolve(undefined)
      await vi.advanceTimersByTimeAsync(100)
      expect(isQueueLive()).toBe(false)

      const second = deferred()
      vi.mocked(request).mockImplementation(() => second.promise as Promise<never>)
      enqueueWrites([task('I2')])
      expect(isQueueLive()).toBe(true)
      cancelQueue()
      expect(isQueueLive()).toBe(false)
      second.resolve(undefined) // leave the single queue slot free for the next test
      await vi.advanceTimersByTimeAsync(1_000)
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks the browser to confirm while a run is live, and not after it settles', async () => {
    vi.useFakeTimers()
    try {
      const gate = deferred()
      vi.mocked(request).mockImplementation(() => gate.promise as Promise<never>)
      enqueueWrites([task('I1')])
      const live = event()
      unloadGuard(live)
      expect(live.preventDefault).toHaveBeenCalled()
      expect(live.returnValue).toBe('')

      gate.resolve(undefined)
      await vi.advanceTimersByTimeAsync(1_000)
      const settled = event()
      unloadGuard(settled)
      expect(settled.preventDefault).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('is armed on the page: a real beforeunload is cancelled while a run is live', async () => {
    vi.useFakeTimers()
    try {
      const gate = deferred()
      vi.mocked(request).mockImplementation(() => gate.promise as Promise<never>)
      const idle = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(idle)
      expect(idle.defaultPrevented).toBe(false)

      enqueueWrites([task('I1')])
      const live = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(live)
      expect(live.defaultPrevented).toBe(true)

      gate.resolve(undefined)
      await vi.advanceTimersByTimeAsync(1_000)
    } finally {
      vi.useRealTimers()
    }
  })

  it('stays out of the way when nothing is queued', () => {
    const e = event()
    unloadGuard(e)
    expect(e.preventDefault).not.toHaveBeenCalled()
  })
})
