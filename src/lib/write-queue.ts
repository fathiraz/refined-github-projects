import { AsyncQueuer } from '@tanstack/pacer'
import { useSyncExternalStore } from 'react'
import { plural } from '@/lib/command-bar'
import { isRateLimit } from '@/lib/errors'
import { executeGithubMutation, queryClient, request, retryDelayMs } from '@/lib/query-client'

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
  /** Moving or removing the same items twice is not a retry. While an exclusive
   *  run is live a second start is refused, where two field edits would join. */
  exclusive?: boolean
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

/** Epoch ms before which no write may go out: the end of the latest rate-limit
 *  window GitHub gave us. It describes the server, not a run, so Cancel leaves
 *  it alone — a new run started right after Cancel still has to wait it out. */
let blockedUntil = 0

/** Test seam: the window, the pacing gap and any held-back failure outlive Cancel by design,
 *  so a suite drops them itself. `stop()` clears pacer's pending wait timer; production never
 *  calls it. */
export function resetRateLimitHold(): void {
  blockedUntil = 0
  waiting.length = 0
  queuer.stop()
  queuer.start()
}

/** Writes that reached the wire, as opposed to ones Cancel stopped before they
 *  were sent. Only the first can have changed anything on GitHub. */
const sent = new WeakSet<QueuedTask>()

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

/** The project the palette and the selection bar read (`use-project-fields`,
 *  the hovercard) is stale once a write lands: mark it so it is read again. */
function refetchProject(): void {
  void queryClient.invalidateQueries({ queryKey: ['fields'] })
}

/** Bump a settle counter and work out whether the run is still live.
 *  `wrote` is false for a failure that never had a request behind it. */
function settle(patch: Partial<QueueState>, wrote = true): void {
  const next = { ...state, ...patch }
  const running = next.done + next.failed < next.total
  set({
    ...patch,
    running,
    current: running ? next.current : null,
    pausedUntil: running ? next.pausedUntil : null,
  })
  if (running) return
  if (wrote) refetchProject()
  // Only a clean run — `partial` waits for the user, because dismissing it
  // discards the failure list, Retry Failed and Copy Error Log.
  if (next.failed === 0) dismissTimer = setTimeout(cancelQueue, DISMISS_DONE_AFTER_MS)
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

/** The card's heading: what the run is, and how many items it covers. */
export function queueTitle(s: QueueState): string {
  return `${s.title} · ${plural(s.total, 'item')}`
}

/** A failure has a request behind it unless `reportFailure` recorded it. */
const hasRequest = (f: QueueFailure): boolean => f.task.query !== ''

/** Retry Failed only has something to send when a failure has a request behind it. */
export function canRetry(s: QueueState): boolean {
  return s.failures.some(hasRequest)
}

/** True from the first queued write until the run settles or is cancelled. */
export function isQueueLive(): boolean {
  return state.running
}

/** `beforeunload` handler: leaving mid-run strands the writes still queued, so the browser is
 *  asked to confirm. It shows its own wording; an empty `returnValue` is what makes older ones ask. */
export function unloadGuard(e: BeforeUnloadEvent): void {
  if (!isQueueLive()) return
  e.preventDefault()
  e.returnValue = ''
}

// Armed here rather than in an entry point, so no page that has a queue can forget it. Only the
// content script imports this module; the guard stays inert until a run is live.
if (typeof window !== 'undefined') window.addEventListener('beforeunload', unloadGuard)

/** Sit out a rate-limit window an earlier write opened. `blockedUntil` is read again on every
 *  wake, because Cancel may have ended this run while the worker slept. */
async function waitOutRateLimit(task: QueuedTask): Promise<void> {
  while (task.gen === generation && Date.now() < blockedUntil) {
    set({ pausedUntil: blockedUntil, current: task.label })
    await new Promise((resolve) => setTimeout(resolve, blockedUntil - Date.now()))
  }
}

/** A write Cancel abandoned has now landed or failed. The refetch Cancel started may have read
 *  the project before that, so read again. A write Cancel stopped before sending changed nothing. */
function abandoned(task: QueuedTask): void {
  if (sent.has(task)) refetchProject()
}

const queuer = new AsyncQueuer<QueuedTask>(
  async (task) => {
    if (task.gen !== generation) return
    await waitOutRateLimit(task)
    if (task.gen !== generation) return
    set({ current: task.label })

    return executeGithubMutation(
      {
        mutationKey: ['writeTask'],
        mutationFn: (t: QueuedTask) => {
          // TanStack calls this again after each retry wait. Cancel may have ended the run
          // meanwhile, and a Cancelled run must never send another write.
          if (t.gen !== generation) return Promise.resolve(undefined)
          sent.add(t)
          if (state.pausedUntil !== null) set({ pausedUntil: null }) // the wait is over
          return request(t.query, typeof t.variables === 'function' ? t.variables() : t.variables)
        },
        // TanStack asks for the delay before it decides whether to retry, so this runs for the
        // attempt that gives up too: a third 403 still leaves GitHub's window open for the next write.
        retryDelay: (failureCount, error) => {
          const wait = retryDelayMs(failureCount, error)
          if (isRateLimit(error)) {
            blockedUntil = Math.max(blockedUntil, Date.now() + wait)
            if (task.gen === generation) set({ pausedUntil: blockedUntil, current: task.label })
          }
          return wait
        },
      },
      task,
    )
  },
  {
    // AGENTS.md §1 — never parallel, never faster than 500ms.
    concurrency: 1,
    wait: 500,
    started: true,
    throwOnError: false,
    onSuccess: (result, task) => {
      if (task.gen !== generation) {
        abandoned(task)
        return
      }
      task.onData?.(result)
      settle({ done: state.done + 1 })
    },
    onError: (error, task) => {
      if (task.gen !== generation) {
        abandoned(task)
        return
      }
      settle({
        failed: state.failed + 1,
        failures: [...state.failures, { task, message: error.message }],
      })
    },
  },
)

/** Returns false when another run is already live. Two runs in one card would
 *  report a duplicate as "Bulk update" — mockup 2i's own ceiling frame says
 *  "Wait for one to finish before starting another", so that is what happens.
 *  An exclusive run is refused even by a live run of its own name. */
export function enqueueWrites(tasks: WriteTask[], run: QueueRun = FIELD_EDIT): boolean {
  if (tasks.length === 0) return false
  if (state.running && (run.exclusive || state.title !== run.title || state.verb !== run.verb)) {
    return false
  }
  // A dismiss still pending from the last run would fire mid-edit and take
  // this one's results with it.
  clearDismiss()
  if (!state.running) set({ ...IDLE, title: run.title, verb: run.verb })
  set({ total: state.total + tasks.length, running: true })
  for (const task of tasks) queuer.addItem({ ...task, gen: generation })
  return true
}

/** Cancel and dismiss are the same move: drop what's queued and clear the card.
 *  The mutation already on the wire still lands — GitHub has it — but bumping
 *  the generation stops its result counting against a run the user ended, and
 *  stops it being sent again if it was waiting out a rate limit. */
export function cancelQueue(): void {
  reset()
  // The card is free: a failure another run's card held back can land now.
  for (const w of waiting.splice(0)) reportFailure(w.run, w.label, w.message)
}

function reset(): void {
  const live = state.running
  clearDismiss()
  generation += 1
  // `clear()` alone: `stop()` would also drop pacer's pending 500 ms wait, and a run started
  // in the same tick (Retry Failed) would then go out with no gap.
  queuer.clear()
  set({ ...IDLE })
  // Dismissing a settled card changes nothing; stopping a live run leaves the project stale.
  if (live) refetchProject()
}

/** Failures `reportFailure` held back while another run's card was on screen. */
const waiting: { run: QueueRun; label: string; message: string }[] = []

/** A failure that never reached the wire. The create-issue flow can lose the
 *  row it just created — a collapsed group, a filter that excludes it — and
 *  Q13 says drop the pending writes and say so rather than discard them
 *  silently. The empty `query` is the marker `retryFailed` reads: there is no
 *  request to re-send. */
export function reportFailure(run: QueueRun, label: string, message: string): void {
  // A live run, or a partial card still holding Retry Failed and its error log, is not ours to
  // relabel or replace: another run's card makes the failure wait until that card is cleared.
  const occupied = state.running || state.failed > 0
  if (occupied && state.title !== run.title) {
    waiting.push({ run, label, message })
    return
  }
  clearDismiss()
  if (!occupied) set({ ...IDLE, ...run })
  settle(
    {
      total: state.total + 1,
      failed: state.failed + 1,
      failures: [...state.failures, { task: { query: '', variables: {}, label }, message }],
    },
    false,
  )
}

/** Re-send only the ids that failed on the wire, under the same run's name. */
export function retryFailed(): void {
  const { title, verb } = state
  const tasks = state.failures.filter(hasRequest).map((f) => f.task)
  reset() // not cancelQueue: a held-back failure would take the card this retry needs
  enqueueWrites(tasks, { title, verb })
}
