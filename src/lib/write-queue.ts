import { AsyncQueuer } from '@tanstack/pacer'
import { useSyncExternalStore } from 'react'
import { executeGithubMutation, request, retryDelayMs } from '@/lib/query-client'

export interface WriteTask {
  query: string
  /** A thunk when this task's variables depend on an earlier task's result.
   *  Safe because `concurrency: 1` makes the queue strictly FIFO — by the time
   *  this is called, every task added before it has settled. */
  variables: Record<string, unknown> | (() => Record<string, unknown>)
  /** Item title — the queue card names it in the status line and on failure. */
  label: string
  /** Stash an id the next task's thunk reads. Chained runs only. */
  onData?: (data: unknown) => void
}

/** How the card describes the run. Field edits keep the old wording; rename,
 *  reorder and the mark verbs each name themselves. */
export interface QueueRun {
  title: string
  verb: string
}

/** The run a task belongs to. A cancelled run's results stop counting. */
interface QueuedTask extends WriteTask {
  gen: number
}

export interface QueueFailure {
  task: WriteTask
  message: string
}

export interface QueueState {
  title: string
  verb: string
  total: number
  done: number
  failed: number
  running: boolean
  /** Epoch ms a rate-limit wait ends. `null` unless we're sitting one out. */
  pausedUntil: number | null
  /** Label of the write currently on the wire. */
  current: string | null
  failures: QueueFailure[]
}

export type QueuePhase = 'idle' | 'running' | 'paused' | 'partial' | 'done'

const FIELD_EDIT: QueueRun = { title: 'Bulk update', verb: 'Updating' }

const IDLE: QueueState = {
  ...FIELD_EDIT,
  total: 0,
  done: 0,
  failed: 0,
  running: false,
  pausedUntil: null,
  current: null,
  failures: [],
}

let state: QueueState = IDLE
let generation = 0
const listeners = new Set<() => void>()

/** A clean run's card holds nothing the user can lose, so it clears itself.
 *  Long enough to read "reload to see your changes" and reach the button. */
const DISMISS_DONE_AFTER_MS = 5_000

let dismissTimer: ReturnType<typeof setTimeout> | null = null

function clearDismiss(): void {
  if (dismissTimer !== null) clearTimeout(dismissTimer)
  dismissTimer = null
}

function set(patch: Partial<QueueState>): void {
  state = { ...state, ...patch }
  for (const fn of listeners) fn()
}

/** Bump a settle counter and work out whether the run is still live. */
function settle(patch: Partial<QueueState>): void {
  const next = { ...state, ...patch }
  const running = next.done + next.failed < next.total
  set({
    ...patch,
    running,
    current: running ? next.current : null,
    pausedUntil: running ? next.pausedUntil : null,
  })
  // Only a clean run — `partial` waits for the user, because dismissing it
  // discards the failure list, Retry Failed and Copy Error Log.
  if (!running && next.failed === 0) {
    dismissTimer = setTimeout(cancelQueue, DISMISS_DONE_AFTER_MS)
  }
}

const queueStore = {
  snapshot: (): QueueState => state,
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}

export function useQueueState(): QueueState {
  return useSyncExternalStore(queueStore.subscribe, queueStore.snapshot, queueStore.snapshot)
}

/** Which card the user sees. `paused` outranks `running` because the wait is
 *  the thing they need to know about. A clean `done` clears itself after
 *  `DISMISS_DONE_AFTER_MS`; `partial` never auto-dismisses. */
export function queuePhase(s: QueueState): QueuePhase {
  if (s.total === 0) return 'idle'
  if (s.pausedUntil !== null) return 'paused'
  if (s.running) return 'running'
  return s.failed > 0 ? 'partial' : 'done'
}

/** Tab-separated so it pastes into a spreadsheet as two columns. */
export function errorLog(failures: readonly QueueFailure[]): string {
  return failures.map((f) => `${f.task.label}\t${f.message}`).join('\n')
}

const queuer = new AsyncQueuer<QueuedTask>(
  async (task) => {
    if (task.gen !== generation) return
    set({ current: task.label })

    const result = await executeGithubMutation(
      {
        mutationKey: ['writeTask'],
        mutationFn: (t: QueuedTask) =>
          request(t.query, typeof t.variables === 'function' ? t.variables() : t.variables),
        retryDelay: (failureCount, error) => {
          const wait = retryDelayMs(failureCount, error)
          if (task.gen === generation) set({ pausedUntil: Date.now() + wait, current: task.label })
          return wait
        },
      },
      task,
    )
    if (task.gen === generation) set({ pausedUntil: null })
    return result
  },
  {
    // AGENTS.md §1 — never parallel, never faster than 500ms.
    concurrency: 1,
    wait: 500,
    started: true,
    throwOnError: false,
    onSuccess: (result, task) => {
      if (task.gen !== generation) return
      task.onData?.(result)
      settle({ done: state.done + 1 })
    },
    onError: (error, task) => {
      if (task.gen !== generation) return
      settle({
        failed: state.failed + 1,
        failures: [...state.failures, { task, message: error.message }],
      })
    },
  },
)

/** Returns false when another run is already live. Two runs in one card would
 *  report a duplicate as "Bulk update" — mockup 2i's own ceiling frame says
 *  "Wait for one to finish before starting another", so that is what happens. */
export function enqueueWrites(tasks: WriteTask[], run: QueueRun = FIELD_EDIT): boolean {
  if (tasks.length === 0) return false
  if (state.running && (state.title !== run.title || state.verb !== run.verb)) return false
  // A dismiss still pending from the last run would fire mid-edit and take
  // this one's results with it.
  clearDismiss()
  if (!state.running) set({ ...IDLE, ...run })
  set({ total: state.total + tasks.length, running: true })
  for (const task of tasks) queuer.addItem({ ...task, gen: generation })
  return true
}

/** Cancel and dismiss are the same move: drop what's queued and clear the card.
 *  The mutation already on the wire still lands — GitHub has it — but bumping
 *  the generation stops its result counting against a run the user ended. */
export function cancelQueue(): void {
  clearDismiss()
  generation += 1
  queuer.stop()
  queuer.clear()
  queuer.start()
  set({ ...IDLE })
}

/** A failure that never reached the wire. The create-issue flow can lose the
 *  row it just created — a collapsed group, a filter that excludes it — and
 *  Q13 says drop the pending writes and say so rather than discard them
 *  silently. The empty `query` is the marker `retryFailed` reads: there is no
 *  request to re-send. */
export function reportFailure(run: QueueRun, label: string, message: string): void {
  clearDismiss()
  if (!state.running) set({ ...IDLE, ...run })
  settle({
    total: state.total + 1,
    failed: state.failed + 1,
    failures: [...state.failures, { task: { query: '', variables: {}, label }, message }],
  })
}

/** Re-send only the ids that failed, under the same run's name. */
export function retryFailed(): void {
  const { title, verb } = state
  const tasks = state.failures.filter((f) => f.task.query !== '').map((f) => f.task)
  cancelQueue()
  enqueueWrites(tasks, { title, verb })
}
