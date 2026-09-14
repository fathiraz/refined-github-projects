import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest'
import { AsyncQueuer } from '@tanstack/pacer'
import {
  executeGithubMutation,
  request,
  retryDelayMs,
  shouldRetry,
} from '@/lib/query-client'
import { UPDATE_ITEM_FIELD } from '@/lib/github'
import { cancelQueue, enqueueWrites, queuePhase, reportFailure, retryFailed, type QueueState, useQueueState } from '@/lib/write-queue'

vi.mock('@/lib/query-client', () => ({
  request: vi.fn(),
  shouldRetry: vi.fn(),
  retryDelayMs: vi.fn(),
  executeGithubMutation: vi.fn(),
}))

/** Mirror Query mutation retry around `request` so cancel-during-pause still works. */
function mockExecuteGithubMutation(): void {
  vi.mocked(executeGithubMutation).mockImplementation(async (options, variables) => {
    for (let failureCount = 0; ; failureCount++) {
      try {
        return await options.mutationFn!(variables, undefined as never)
      } catch (error) {
        if (!vi.mocked(shouldRetry)(failureCount, error as Error)) throw error
        const delay = options.retryDelay
        const wait =
          typeof delay === 'function'
            ? delay(failureCount, error as Error)
            : typeof delay === 'number'
              ? delay
              : vi.mocked(retryDelayMs)(failureCount, error as Error)
        await new Promise((r) => setTimeout(r, wait))
        // Match the old worker: after a cancel bumps generation, do not re-hit GitHub.
        // The production path relies on onSuccess/onError gen guards; the mock stops
        // the orphaned retry so paused-cancel assertions stay meaningful.
        if (queuePhase(currentState()) === 'idle') return
      }
    }
  })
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

afterEach(() => {
  cancelQueue()
  vi.resetAllMocks()
})

test('a run started after a previous one settled does not accumulate its counts', async () => {
  vi.mocked(request).mockResolvedValue(undefined as never)

  enqueueWrites([{ query: UPDATE_ITEM_FIELD, variables: { project: 'P', item: 'I1', field: 'F', value: {} }, label: 'one' }])
  await waitFor(() => queuePhase(currentState()) === 'done')
  expect(currentState()).toMatchObject({ total: 1, done: 1, failed: 0, failures: [] })

  enqueueWrites([
    { query: UPDATE_ITEM_FIELD, variables: { project: 'P', item: 'I2', field: 'F', value: {} }, label: 'two' },
    { query: UPDATE_ITEM_FIELD, variables: { project: 'P', item: 'I3', field: 'F', value: {} }, label: 'three' },
  ])
  await waitFor(() => queuePhase(currentState()) === 'done')

  // 2, not 1 (stale) + 2 (new) — a settled run must not carry its counts forward.
  expect(currentState()).toMatchObject({ total: 2, done: 2, failed: 0, failures: [] })
})

test('cancelling during a retry wait resets state immediately and the orphaned retry never resurfaces', async () => {
  let calls = 0
  vi.mocked(request).mockImplementation(async () => {
    calls++
    throw new Error('boom')
  })
  vi.mocked(shouldRetry).mockReturnValue(true)
  vi.mocked(retryDelayMs).mockReturnValue(50)

  enqueueWrites([{ query: UPDATE_ITEM_FIELD, variables: { project: 'P', item: 'I1', field: 'F', value: {} }, label: 'one' }])

  // Let the first attempt fail so the task is sitting inside its retry `sleep`.
  await waitFor(() => calls === 1)
  expect(queuePhase(currentState())).toBe('paused')

  cancelQueue()
  expect(queuePhase(currentState())).toBe('idle')

  // Give the orphaned retry's sleep time to resolve.
  await new Promise((r) => setTimeout(r, 150))

  // It must not have retried again, nor mutated state back out of idle.
  expect(calls).toBe(1)
  expect(currentState()).toMatchObject({ total: 0, done: 0, failed: 0, running: false, pausedUntil: null })

  // A fresh run right after must be untouched by the cancelled one.
  vi.mocked(request).mockResolvedValue(undefined as never)
  enqueueWrites([{ query: UPDATE_ITEM_FIELD, variables: { project: 'P', item: 'I2', field: 'F', value: {} }, label: 'two' }])
  await waitFor(() => queuePhase(currentState()) === 'done')
  expect(currentState()).toMatchObject({ total: 1, done: 1, failed: 0, failures: [] })
})

test('a clean run clears its own card once the dismiss window closes', async () => {
  vi.useFakeTimers()
  try {
    vi.mocked(request).mockResolvedValue(undefined as never)
    enqueueWrites([{ query: UPDATE_ITEM_FIELD, variables: { project: 'P', item: 'I1', field: 'F', value: {} }, label: 'one' }])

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
    enqueueWrites([{ query: UPDATE_ITEM_FIELD, variables: { project: 'P', item: 'I1', field: 'F', value: {} }, label: 'one' }])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(queuePhase(currentState())).toBe('done')

    // Second bulk edit, one second into the first run's 5s window.
    await vi.advanceTimersByTimeAsync(1_000)
    enqueueWrites([{ query: UPDATE_ITEM_FIELD, variables: { project: 'P', item: 'I2', field: 'F', value: {} }, label: 'two' }])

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
    enqueueWrites([{ query: UPDATE_ITEM_FIELD, variables: { project: 'P', item: 'I1', field: 'F', value: {} }, label: 'one' }])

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

  enqueueWrites(
    [{ query: 'mutation A { a }', variables: { id: 'X' }, label: 'one' }],
    { title: 'Rename', verb: 'Renaming' },
  )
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
  const t = { query: UPDATE_ITEM_FIELD, variables: { project: 'P', item: 'I1', field: 'F', value: {} }, label: 'one' }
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
})
