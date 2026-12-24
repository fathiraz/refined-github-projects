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

import type { ProjectItem } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { executeGithubMutation } from '@/lib/query-client'
import { TRANSFER_RUN, planTransfer } from '@/lib/transfer-plan'
import { cancelQueue, enqueueWrites } from '@/lib/write-queue'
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

describe('the queue card for a transfer run', () => {
  it('reads Transfer and Transferring while the run is live, and offers Cancel', async () => {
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
    expect(host.querySelector('.rgp-queue-x')?.getAttribute('aria-label')).toBe('Cancel')
  })
})
