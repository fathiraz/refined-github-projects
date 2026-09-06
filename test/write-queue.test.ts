import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, test, vi } from 'vitest'
import { AsyncQueuer } from '@tanstack/pacer'
import { request, retryDelayMs, shouldRetry } from '@/lib/query-client'
import { cancelQueue, enqueueWrites, queuePhase, type QueueState, useQueueState } from '@/lib/write-queue'

vi.mock('@/lib/query-client', () => ({
  request: vi.fn(),
  shouldRetry: vi.fn(),
  retryDelayMs: vi.fn(),
}))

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

afterEach(() => {
  cancelQueue()
  vi.resetAllMocks()
})

test('a run started after a previous one settled does not accumulate its counts', async () => {
  vi.mocked(request).mockResolvedValue(undefined as never)

  enqueueWrites([{ projectId: 'P', itemId: 'I1', fieldId: 'F', value: {}, label: 'one' }])
  await waitFor(() => queuePhase(currentState()) === 'done')
  expect(currentState()).toMatchObject({ total: 1, done: 1, failed: 0, failures: [] })

  enqueueWrites([
    { projectId: 'P', itemId: 'I2', fieldId: 'F', value: {}, label: 'two' },
    { projectId: 'P', itemId: 'I3', fieldId: 'F', value: {}, label: 'three' },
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

  enqueueWrites([{ projectId: 'P', itemId: 'I1', fieldId: 'F', value: {}, label: 'one' }])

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
  enqueueWrites([{ projectId: 'P', itemId: 'I2', fieldId: 'F', value: {}, label: 'two' }])
  await waitFor(() => queuePhase(currentState()) === 'done')
  expect(currentState()).toMatchObject({ total: 1, done: 1, failed: 0, failures: [] })
})
