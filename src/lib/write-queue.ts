import { AsyncQueuer } from '@tanstack/pacer'
import { useSyncExternalStore } from 'react'
import { UPDATE_ITEM_FIELD } from '@/lib/github'
import { request } from '@/lib/query-client'

export interface WriteTask {
  projectId: string
  itemId: string
  fieldId: string
  value: Record<string, unknown>
}

export interface QueueState {
  total: number
  done: number
  failed: number
  running: boolean
}

let state: QueueState = { total: 0, done: 0, failed: 0, running: false }
const listeners = new Set<() => void>()

function set(patch: Partial<QueueState>): void {
  state = { ...state, ...patch }
  for (const fn of listeners) fn()
}

const queueState = {
  snapshot: (): QueueState => state,
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}

export function useQueueState(): QueueState {
  return useSyncExternalStore(queueState.subscribe, queueState.snapshot, queueState.snapshot)
}

const queuer = new AsyncQueuer<WriteTask>(
  async (task) => {
    await request(UPDATE_ITEM_FIELD, {
      project: task.projectId,
      item: task.itemId,
      field: task.fieldId,
      value: task.value,
    })
  },
  {
    // AGENTS.md §1 — never parallel, never faster than 500ms.
    concurrency: 1,
    wait: 500,
    started: true,
    throwOnError: false,
    onSuccess: () => set({ done: state.done + 1, running: state.done + 1 < state.total }),
    onError: () =>
      set({ failed: state.failed + 1, running: state.done + state.failed < state.total }),
  },
)

export function enqueueWrites(tasks: WriteTask[]): void {
  set({ total: state.total + tasks.length, running: true })
  for (const task of tasks) queuer.addItem(task)
}
