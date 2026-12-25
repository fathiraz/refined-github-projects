import { plural } from '@/lib/command-bar'
import { type Iteration, type SprintItem, type SprintValue, UPDATE_ITEM_FIELD } from '@/lib/github'
import type { SprintSettings } from '@/lib/storage'
import type { QueueRun, WriteTask } from '@/lib/write-queue'

/** The card reads "End Sprint · N items" and "Moving item i of N…". Exclusive: moving the same
 *  items twice is not a retry. */
export const SPRINT_RUN: QueueRun = { title: 'End Sprint', verb: 'Moving', exclusive: true }

/** A `YYYY-MM-DD` date as a Date fixed at UTC midnight. */
export function utcDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`)
}

/** The day, on the UTC clock, as `YYYY-MM-DD`. Sprint dates have no time zone. */
export function todayUtc(now: Date): string {
  return now.toISOString().slice(0, 10)
}

/** Exclusive: the first day the iteration is over. */
export function iterationEndDate(iter: Iteration): string {
  const d = utcDate(iter.startDate)
  d.setUTCDate(d.getUTCDate() + iter.duration)
  return d.toISOString().slice(0, 10)
}

export function isActive(iter: Iteration, today: string): boolean {
  return iter.startDate <= today && today < iterationEndDate(iter)
}

/** Open or completed, as main did. A completed iteration is only ever active if today still falls
 *  in its window, so one that ended is never picked and its leftovers are never moved. */
export function activeIteration(
  iterations: readonly Iteration[],
  completedIterations: readonly Iteration[],
  today: string,
): Iteration | null {
  return [...iterations, ...completedIterations].find((i) => isActive(i, today)) ?? null
}

/** The iterations matching `pick`, earliest start first. ISO dates sort as text. */
function byStart(iters: readonly Iteration[], pick: (iter: Iteration) => boolean): Iteration[] {
  return iters.filter(pick).sort((a, b) => a.startDate.localeCompare(b.startDate))
}

export function nearestUpcoming(iters: readonly Iteration[], today: string): Iteration | null {
  return byStart(iters, (i) => i.startDate > today)[0] ?? null
}

/** The iterations that start on or after `activeEnd`, earliest first: where open items may go. */
export function futureIterations(iters: readonly Iteration[], activeEnd: string): Iteration[] {
  return byStart(iters, (i) => i.startDate >= activeEnd)
}

export function fmt(iso: string): string {
  return utcDate(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

/** A sprint's dates the way GitHub prints them. The end date is exclusive everywhere else, so the
 *  last day shown is the one before it. */
export function fmtRange(startDate: string, exclusiveEndDate: string): string {
  const lastDay = utcDate(exclusiveEndDate)
  lastDay.setUTCDate(lastDay.getUTCDate() - 1)
  return `${fmt(startDate)} – ${fmt(lastDay.toISOString().slice(0, 10))}`
}

export function daysLeft(endDate: string, today: string): number {
  const ms = utcDate(endDate).getTime() - utcDate(today).getTime()
  return Math.max(0, Math.ceil(ms / 86_400_000))
}

// --- settings ---------------------------------------------------------------------------------

/** Whether saved settings already use an advanced option. */
export function hasAdvancedSettings(settings: SprintSettings | null): boolean {
  if (!settings) return false
  return Boolean(
    settings.notStartedOptionId ||
    (settings.excludeConditions?.length ?? 0) > 0 ||
    settings.pointsFieldId,
  )
}

/** The summary beside the collapsed Advanced section. Null when nothing advanced is set. */
export function advancedHint(args: {
  notStartedOptionName?: string
  excludeCount: number
  pointsFieldName?: string
}): string | null {
  const parts: string[] = []
  if (args.notStartedOptionName) parts.push(`Not started: ${args.notStartedOptionName}`)
  if (args.excludeCount > 0) parts.push(plural(args.excludeCount, 'exclusion'))
  if (args.pointsFieldName) parts.push(args.pointsFieldName)
  return parts.length > 0 ? parts.join(' · ') : null
}

/** v1's key into its settings table. It has no owner, so it is the same for every owner's
 *  project of that number. */
export function v1SettingsKey(ctx: { number: number; isOrg: boolean }): string {
  return `${ctx.isOrg ? 'org' : 'user'}-project-${ctx.number}`
}

/** This project's settings: its own entry, else v1's. Because v1's key has no owner, its entry is
 *  taken only when its sprint field is one of this project's iteration fields; another owner's
 *  project of the same number fails that and reads as not set up. */
export function pickSettings(args: {
  projectId: string
  current: Readonly<Record<string, SprintSettings>>
  legacy: Readonly<Record<string, SprintSettings>>
  legacyKey: string
  iterationFieldIds: ReadonlySet<string>
}): SprintSettings | null {
  const own = args.current[args.projectId]
  if (own) return own
  const old = args.legacy[args.legacyKey]
  return old && args.iterationFieldIds.has(old.sprintFieldId) ? old : null
}

// --- classification ---------------------------------------------------------------------------

/** The kind the done field is configured for, or undefined when the item has no value or one of
 *  another kind. The other kind is how a field that was changed from select to text reads. */
function comparable(item: SprintItem, settings: SprintSettings): SprintValue | undefined {
  const v = item.values[settings.doneFieldId]
  if (!v) return undefined
  if (settings.doneFieldType === 'SINGLE_SELECT') return 'optionId' in v ? v : undefined
  return 'text' in v ? v : undefined
}

/** Done: the done option or text. With a Not started option, every status but that one. An item
 *  with no value, or one of the wrong kind, is open. The same rule for the progress bars and End
 *  Sprint. */
export function isDone(item: SprintItem, settings: SprintSettings): boolean {
  const v = comparable(item, settings)
  if (!v) return false
  if ('optionId' in v) {
    return settings.notStartedOptionId
      ? v.optionId !== settings.notStartedOptionId
      : v.optionId === settings.doneOptionId
  }
  return 'text' in v && v.text === settings.doneOptionName
}

function isExcluded(item: SprintItem, settings: SprintSettings): boolean {
  return (settings.excludeConditions ?? []).some((c) => {
    const v = item.values[c.fieldId]
    if (!v) return false
    if (c.fieldType === 'SINGLE_SELECT') return 'optionId' in v && v.optionId === c.optionId
    return 'text' in v && v.text === c.optionName
  })
}

/** The items of one iteration, once each, in the order they were read. */
function inIteration(items: readonly SprintItem[], fieldId: string, iterationId: string) {
  const seen = new Set<string>()
  return items.filter((item) => {
    const v = item.values[fieldId]
    if (!v || !('iterationId' in v) || v.iterationId !== iterationId || seen.has(item.id)) {
      return false
    }
    seen.add(item.id)
    return true
  })
}

export interface SprintProgress {
  totalIssues: number
  doneIssues: number
  hasPointsField: boolean
  pointsFieldName: string
  totalPoints: number
  donePoints: number
}

/** Done over total for one iteration, and for points when a points field is chosen. */
export function sprintProgress(
  items: readonly SprintItem[],
  settings: SprintSettings,
  iterationId: string,
): SprintProgress {
  const hasPointsField = Boolean(settings.pointsFieldId)
  const result: SprintProgress = {
    totalIssues: 0,
    doneIssues: 0,
    hasPointsField,
    pointsFieldName: settings.pointsFieldName ?? '',
    totalPoints: 0,
    donePoints: 0,
  }
  for (const item of inIteration(items, settings.sprintFieldId, iterationId)) {
    const v = hasPointsField ? item.values[settings.pointsFieldId!] : undefined
    const points = v && 'number' in v ? v.number : 0
    const done = isDone(item, settings)
    result.totalIssues++
    result.totalPoints += points
    if (done) {
      result.doneIssues++
      result.donePoints += points
    }
  }
  return result
}

// --- End Sprint -------------------------------------------------------------------------------

export type EndSprintPlan =
  | { error: 'no-active-sprint' | 'no-next-iteration' }
  | { active: Iteration; next: Iteration; writes: WriteTask[] }

/** Moves every open item of the active sprint to the next iteration. `writes: []` means all of
 *  them are done. Only items whose sprint value is the active iteration are written, so a
 *  completed sprint's leftovers are never touched. Drafts move like any item. An item with no done
 *  value, or one of the wrong kind, moves even when an exclusion rule matches; main did, and that
 *  is kept on purpose. `targetId` picks among the later iterations; it defaults to the earliest. */
export function planEndSprint(input: {
  projectId: string
  items: readonly SprintItem[]
  iterations: readonly Iteration[]
  completedIterations: readonly Iteration[]
  settings: SprintSettings
  now: Date
  targetId?: string
}): EndSprintPlan {
  const { settings } = input
  const active = activeIteration(input.iterations, input.completedIterations, todayUtc(input.now))
  if (!active) return { error: 'no-active-sprint' }

  const later = futureIterations(input.iterations, iterationEndDate(active))
  const next = input.targetId ? later.find((i) => i.id === input.targetId) : later[0]
  if (!next) return { error: 'no-next-iteration' }

  const writes = inIteration(input.items, settings.sprintFieldId, active.id)
    .filter(
      (item) =>
        !(comparable(item, settings) && (isDone(item, settings) || isExcluded(item, settings))),
    )
    .map((item) => ({
      query: UPDATE_ITEM_FIELD,
      variables: {
        project: input.projectId,
        item: item.id,
        field: settings.sprintFieldId,
        value: { iterationId: next.id },
      },
      label: item.title,
    }))
  return { active, next, writes }
}
