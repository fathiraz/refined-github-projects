import {
  ADD_ASSIGNEES,
  type ProjectItem,
  SET_ISSUE_ASSIGNEES,
  SET_PR_ASSIGNEES,
} from '@/lib/github'
import type { QueueRun, WriteTask } from '@/lib/write-queue'

export type Strategy = 'balanced' | 'random' | 'round-robin'

/** Fisher-Yates over a copy. */
function shuffle<T>(list: readonly T[], rng: () => number): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const pick = <T>(list: readonly T[], rng: () => number): T => list[Math.floor(rng() * list.length)]

/** Deals `items` out to `assigneeIds`. Every assignee is a key, even with nothing
 *  to do, so the preview can say "0 items". Balanced keeps the counts within one
 *  and breaks ties at random; random picks for each item on its own, so the
 *  counts can be uneven; round-robin deals in order, the same way every time.
 *  `rng` is injectable so a test can pin the dice. */
export function distribute<T>(
  strategy: Strategy,
  items: readonly T[],
  assigneeIds: readonly string[],
  rng: () => number = Math.random,
): Map<string, T[]> {
  const plan = new Map<string, T[]>(assigneeIds.map((id) => [id, []]))
  if (assigneeIds.length === 0) return plan

  if (strategy === 'round-robin') {
    items.forEach((item, i) => plan.get(assigneeIds[i % assigneeIds.length])!.push(item))
  } else if (strategy === 'random') {
    for (const item of items) plan.get(pick(assigneeIds, rng))!.push(item)
  } else {
    for (const item of shuffle(items, rng)) {
      const fewest = Math.min(...[...plan.values()].map((v) => v.length))
      const ties = assigneeIds.filter((id) => plan.get(id)!.length === fewest)
      plan.get(pick(ties, rng))!.push(item)
    }
  }
  return plan
}

/** The card reads "Random assign · N items". Replacing clears each item's people
 *  first, so it says so; keeping them only adds. Exclusive: sending the same
 *  items twice would assign them twice. */
export const assignRun = (keepExisting: boolean): QueueRun => ({
  title: 'Random assign',
  verb: keepExisting ? 'Assigning' : 'Clearing and reassigning',
  exclusive: true,
})

/** One write per item. Replace sets the whole assignee list in one mutation, on
 *  the issue's or the pull request's own; keep adds to whatever is there. */
export function assignTasks(plan: Map<string, ProjectItem[]>, keepExisting: boolean): WriteTask[] {
  return [...plan].flatMap(([assigneeId, items]) =>
    items.map((item) => ({
      query: keepExisting
        ? ADD_ASSIGNEES
        : item.typename === 'PullRequest'
          ? SET_PR_ASSIGNEES
          : SET_ISSUE_ASSIGNEES,
      variables: { id: item.contentId, ids: [assigneeId] },
      label: item.title,
    })),
  )
}
