import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/query-client', () => ({ request: vi.fn() }))

import {
  type Iteration,
  type SprintItem,
  type SprintValue,
  UPDATE_ITEM_FIELD,
  fetchSprintData,
} from '@/lib/github'
import { request } from '@/lib/query-client'
import {
  SPRINT_RUN,
  activeIteration,
  advancedHint,
  daysLeft,
  fmt,
  fmtRange,
  futureIterations,
  hasAdvancedSettings,
  isActive,
  isDone,
  iterationEndDate,
  nearestUpcoming,
  pickSettings,
  planEndSprint,
  sprintProgress,
  todayUtc,
  utcDate,
  v1SettingsKey,
} from '@/lib/sprint-plan'
import type { ExcludeCondition, SprintSettings } from '@/lib/storage'

const iter = (over: Partial<Iteration> & { startDate: string; duration: number }): Iteration => ({
  id: over.id ?? 'iter-1',
  title: over.title ?? 'Sprint',
  ...over,
})

describe('utcDate and todayUtc', () => {
  it('reads a YYYY-MM-DD string as UTC midnight', () => {
    expect(utcDate('2026-04-01').toISOString()).toBe('2026-04-01T00:00:00.000Z')
  })

  it('takes the date from the UTC clock, not the local one', () => {
    expect(todayUtc(new Date('2026-09-01T23:59:59Z'))).toBe('2026-09-01')
    expect(todayUtc(new Date('2026-09-02T00:00:00Z'))).toBe('2026-09-02')
  })
})

describe('iterationEndDate', () => {
  it('adds 7 days to start date', () => {
    expect(iterationEndDate(iter({ startDate: '2026-04-01', duration: 7 }))).toBe('2026-04-08')
  })

  it('adds 14 days to start date', () => {
    expect(iterationEndDate(iter({ startDate: '2026-04-01', duration: 14 }))).toBe('2026-04-15')
  })

  it('handles month boundary correctly', () => {
    expect(iterationEndDate(iter({ startDate: '2026-01-28', duration: 7 }))).toBe('2026-02-04')
  })
})

// `iterationEndDate` is exclusive (`start + duration`): `isActive`, `futureIterations` and
// `daysLeft` all depend on that, while GitHub shows the inclusive last day. Asserting against
// `fmt` keeps these locale-independent: what is under test is which date is rendered.
describe('fmtRange', () => {
  it('renders the inclusive last day, not the exclusive end', () => {
    const sprint = iter({ startDate: '2026-08-19', duration: 14 })
    expect(iterationEndDate(sprint)).toBe('2026-09-02')
    expect(fmtRange(sprint.startDate, iterationEndDate(sprint))).toBe(
      `${fmt('2026-08-19')} – ${fmt('2026-09-01')}`,
    )
  })

  it('steps back across a month boundary', () => {
    expect(fmtRange('2026-01-28', '2026-02-04')).toBe(`${fmt('2026-01-28')} – ${fmt('2026-02-03')}`)
  })

  it('steps back across a year boundary', () => {
    expect(fmtRange('2025-12-22', '2026-01-05')).toBe(`${fmt('2025-12-22')} – ${fmt('2026-01-04')}`)
  })

  it('steps back across a leap day', () => {
    expect(fmtRange('2028-02-16', '2028-03-01')).toBe(`${fmt('2028-02-16')} – ${fmt('2028-02-29')}`)
  })
})

describe('daysLeft', () => {
  it('counts from today to the exclusive end', () => {
    expect(daysLeft('2026-09-02', '2026-08-22')).toBe(11)
  })

  it('returns 1 on the sprint final day', () => {
    expect(daysLeft('2026-09-02', '2026-09-01')).toBe(1)
  })

  it('returns 0 once the exclusive end arrives', () => {
    expect(daysLeft('2026-09-02', '2026-09-02')).toBe(0)
  })

  it('never goes below 0 after the end', () => {
    expect(daysLeft('2026-09-02', '2026-09-20')).toBe(0)
  })
})

describe('isActive', () => {
  const sprint = iter({ startDate: '2026-04-01', duration: 14 })

  it('returns true when today is the start date', () => {
    expect(isActive(sprint, '2026-04-01')).toBe(true)
  })

  it('returns true when today is in the middle of the sprint', () => {
    expect(isActive(sprint, '2026-04-07')).toBe(true)
  })

  it('returns false when today is the end date (exclusive end)', () => {
    expect(isActive(sprint, '2026-04-15')).toBe(false)
  })

  it('returns false when today is before the start date', () => {
    expect(isActive(sprint, '2026-03-31')).toBe(false)
  })
})

describe('activeIteration', () => {
  const open = [iter({ id: 'next', startDate: '2026-12-21', duration: 14 })]
  const completed = [iter({ id: 'old', startDate: '2026-11-09', duration: 14 })]

  it('finds the iteration whose window holds today', () => {
    expect(activeIteration(open, completed, '2026-12-25')?.id).toBe('next')
  })

  it('looks in the completed list too, as main did', () => {
    expect(activeIteration([], completed, '2026-11-20')?.id).toBe('old')
  })

  it('never calls a completed iteration active once its exclusive end has come', () => {
    // 2026-11-09 + 14 days = 2026-11-23: on that day the sprint is over.
    expect(activeIteration([], completed, '2026-11-22')?.id).toBe('old')
    expect(activeIteration([], completed, '2026-11-23')).toBeNull()
    expect(activeIteration([], completed, '2026-12-25')).toBeNull()
  })

  it('is null when every iteration is in the past or the future', () => {
    expect(
      activeIteration([iter({ startDate: '2027-02-01', duration: 7 })], completed, '2026-12-25'),
    ).toBeNull()
  })
})

describe('nearestUpcoming', () => {
  it('picks the earliest future iteration when multiple exist', () => {
    const iters = [
      iter({ id: 'a', startDate: '2026-05-01', duration: 7 }),
      iter({ id: 'b', startDate: '2026-04-15', duration: 7 }),
      iter({ id: 'c', startDate: '2026-06-01', duration: 7 }),
    ]
    expect(nearestUpcoming(iters, '2026-04-10')?.id).toBe('b')
  })

  it('returns null when no future iterations exist', () => {
    const iters = [
      iter({ id: 'a', startDate: '2026-03-01', duration: 7 }),
      iter({ id: 'b', startDate: '2026-02-01', duration: 7 }),
    ]
    expect(nearestUpcoming(iters, '2026-04-10')).toBeNull()
  })

  it('filters out past iterations and picks the nearest future one', () => {
    const iters = [
      iter({ id: 'past', startDate: '2026-03-01', duration: 7 }),
      iter({ id: 'future-far', startDate: '2026-06-01', duration: 7 }),
      iter({ id: 'future-near', startDate: '2026-04-20', duration: 7 }),
    ]
    expect(nearestUpcoming(iters, '2026-04-10')?.id).toBe('future-near')
  })
})

describe('futureIterations', () => {
  it('lists the iterations starting on or after the date, earliest first', () => {
    const iters = [
      iter({ id: 'c', startDate: '2026-05-13', duration: 14 }),
      iter({ id: 'a', startDate: '2026-04-15', duration: 14 }),
      iter({ id: 'old', startDate: '2026-04-01', duration: 14 }),
      iter({ id: 'b', startDate: '2026-04-29', duration: 14 }),
    ]
    expect(futureIterations(iters, '2026-04-15').map((i) => i.id)).toEqual(['a', 'b', 'c'])
  })

  it('is empty when no iteration starts on or after the given date', () => {
    const iters = [
      iter({ id: 'a', startDate: '2026-03-01', duration: 14 }),
      iter({ id: 'b', startDate: '2026-03-15', duration: 14 }),
    ]
    expect(futureIterations(iters, '2026-04-15')).toEqual([])
  })

  it('is empty for no iterations', () => {
    expect(futureIterations([], '2026-04-15')).toEqual([])
  })
})

// The advanced section's helpers, ported with main's own cases.
const base = (over: Partial<SprintSettings> = {}): SprintSettings => ({
  sprintFieldId: 'F_sprint',
  sprintFieldName: 'Sprint',
  doneFieldId: 'F_status',
  doneFieldName: 'Status',
  doneFieldType: 'SINGLE_SELECT',
  doneOptionId: 'O_done',
  doneOptionName: 'Done',
  ...over,
})
const rule = (over: Partial<ExcludeCondition> = {}): ExcludeCondition => ({
  fieldId: 'F_pri',
  fieldName: 'Priority',
  fieldType: 'SINGLE_SELECT',
  optionId: 'O_low',
  optionName: 'Low',
  ...over,
})

describe('hasAdvancedSettings', () => {
  it('returns false for null', () => {
    expect(hasAdvancedSettings(null)).toBe(false)
  })

  it('returns false when only required fields are set', () => {
    expect(hasAdvancedSettings(base())).toBe(false)
  })

  it('returns true when a not-started option is set', () => {
    expect(hasAdvancedSettings(base({ notStartedOptionId: 'O_todo' }))).toBe(true)
  })

  it('returns true when exclusion conditions exist', () => {
    expect(hasAdvancedSettings(base({ excludeConditions: [rule()] }))).toBe(true)
  })

  it('returns true when a points field is set', () => {
    expect(hasAdvancedSettings(base({ pointsFieldId: 'F_pts' }))).toBe(true)
  })

  it('returns false for an empty exclusion array', () => {
    expect(hasAdvancedSettings(base({ excludeConditions: [] }))).toBe(false)
  })
})

describe('advancedHint', () => {
  it('returns null when nothing is configured', () => {
    expect(advancedHint({ excludeCount: 0 })).toBeNull()
  })

  it('formats a single not-started option', () => {
    expect(advancedHint({ notStartedOptionName: 'Todo', excludeCount: 0 })).toBe(
      'Not started: Todo',
    )
  })

  it('singularizes one exclusion', () => {
    expect(advancedHint({ excludeCount: 1 })).toBe('1 exclusion')
  })

  it('pluralizes multiple exclusions', () => {
    expect(advancedHint({ excludeCount: 3 })).toBe('3 exclusions')
  })

  it('joins all configured parts with a middot', () => {
    expect(
      advancedHint({ notStartedOptionName: 'Todo', excludeCount: 2, pointsFieldName: 'Estimate' }),
    ).toBe('Not started: Todo · 2 exclusions · Estimate')
  })
})

// ---------------------------------------------------------------------------
// Items. `F_sprint` is the iteration field, `F_status` the done field.
// ---------------------------------------------------------------------------

const item = (
  id: string,
  values: Record<string, SprintValue>,
  title = `Task ${id}`,
): SprintItem => ({
  id,
  title,
  values,
})
const inSprint = (iterationId: string) => ({ F_sprint: { iterationId } })
const status = (optionId: string) => ({ F_status: { optionId } })
const ACTIVE = 'ITER_15'

describe('isDone', () => {
  it('counts the done option of a single-select field as done', () => {
    expect(isDone(item('a', status('O_done')), base())).toBe(true)
  })

  it('counts any other option as open', () => {
    expect(isDone(item('a', status('O_doing')), base())).toBe(false)
  })

  it('counts an item with no value for the done field as open', () => {
    expect(isDone(item('a', inSprint(ACTIVE)), base())).toBe(false)
  })

  it('counts a value of the wrong kind as open', () => {
    expect(isDone(item('a', { F_status: { text: 'Done' } }), base())).toBe(false)
  })

  it('matches the exact done text of a text field', () => {
    const text = base({ doneFieldType: 'TEXT', doneOptionId: '', doneOptionName: 'Shipped' })
    expect(isDone(item('a', { F_status: { text: 'Shipped' } }), text)).toBe(true)
    expect(isDone(item('b', { F_status: { text: 'shipped' } }), text)).toBe(false)
    expect(isDone(item('c', { F_status: { text: 'Shipped!' } }), text)).toBe(false)
  })

  it('counts an option value on a text-configured field as open', () => {
    const text = base({ doneFieldType: 'TEXT', doneOptionId: '', doneOptionName: 'Shipped' })
    expect(isDone(item('a', status('O_done')), text)).toBe(false)
  })

  it('with a not-started option, counts every status except that one as done', () => {
    const s = base({ notStartedOptionId: 'O_todo' })
    expect(isDone(item('a', status('O_todo')), s)).toBe(false)
    expect(isDone(item('b', status('O_doing')), s)).toBe(true)
    expect(isDone(item('c', status('O_done')), s)).toBe(true)
  })

  it('with a not-started option, still counts an item with no status as open', () => {
    expect(isDone(item('a', inSprint(ACTIVE)), base({ notStartedOptionId: 'O_todo' }))).toBe(false)
  })
})

describe('sprintProgress', () => {
  const s = base({ pointsFieldId: 'F_pts', pointsFieldName: 'Estimate' })
  const items = [
    item('a', { ...inSprint(ACTIVE), ...status('O_done'), F_pts: { number: 3 } }),
    item('b', { ...inSprint(ACTIVE), ...status('O_doing'), F_pts: { number: 5 } }),
    item('c', { ...inSprint(ACTIVE), ...status('O_done') }),
    item('d', { ...inSprint('ITER_14'), ...status('O_done'), F_pts: { number: 99 } }),
    item('e', { ...status('O_done') }),
  ]

  it('counts the items of the active iteration, done over total', () => {
    expect(sprintProgress(items, s, ACTIVE)).toMatchObject({ totalIssues: 3, doneIssues: 2 })
  })

  it('adds up points, and an item without a points value counts for 0', () => {
    expect(sprintProgress(items, s, ACTIVE)).toMatchObject({
      hasPointsField: true,
      pointsFieldName: 'Estimate',
      totalPoints: 8,
      donePoints: 3,
    })
  })

  it('has no points when no points field is chosen', () => {
    expect(sprintProgress(items, base(), ACTIVE)).toMatchObject({
      hasPointsField: false,
      totalPoints: 0,
      donePoints: 0,
    })
  })

  it('counts an item once even when the read returned it twice', () => {
    const twice = [items[0], items[0]]
    expect(sprintProgress(twice, s, ACTIVE).totalIssues).toBe(1)
  })

  it('reads the sprint from the configured field, not from any iteration value', () => {
    const other = [item('x', { F_other: { iterationId: ACTIVE }, ...status('O_done') })]
    expect(sprintProgress(other, s, ACTIVE).totalIssues).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// planEndSprint
// ---------------------------------------------------------------------------

const NOW = new Date('2026-12-25T10:00:00Z')
const SPRINT_15 = iter({ id: ACTIVE, title: 'Sprint 15', startDate: '2026-12-21', duration: 14 })
const SPRINT_16 = iter({ id: 'ITER_16', title: 'Sprint 16', startDate: '2027-01-04', duration: 14 })
const SPRINT_17 = iter({ id: 'ITER_17', title: 'Sprint 17', startDate: '2027-01-18', duration: 14 })
const SPRINT_14 = iter({ id: 'ITER_14', title: 'Sprint 14', startDate: '2026-11-09', duration: 14 })

const plan = (
  items: SprintItem[],
  over: Partial<Parameters<typeof planEndSprint>[0]> = {},
): ReturnType<typeof planEndSprint> =>
  planEndSprint({
    projectId: 'PVT_1',
    items,
    iterations: [SPRINT_15, SPRINT_16, SPRINT_17],
    completedIterations: [SPRINT_14],
    settings: base(),
    now: NOW,
    ...over,
  })

/** The writes of a plan that has them; fails the test on an error result. */
const writesOf = (result: ReturnType<typeof planEndSprint>) => {
  if ('error' in result) throw new Error(`expected a plan, got ${result.error}`)
  return result.writes
}
const movedIds = (result: ReturnType<typeof planEndSprint>) =>
  writesOf(result).map((w) => (w.variables as { item: string }).item)

describe('planEndSprint: what it moves', () => {
  it('moves each open item of the active sprint to the next one, and leaves done items', () => {
    const result = plan([
      item('open', { ...inSprint(ACTIVE), ...status('O_doing') }, 'Fix the build'),
      item('done', { ...inSprint(ACTIVE), ...status('O_done') }),
    ])
    expect(result).toMatchObject({ active: { id: ACTIVE }, next: { id: 'ITER_16' } })
    expect(writesOf(result)).toEqual([
      {
        query: UPDATE_ITEM_FIELD,
        variables: {
          project: 'PVT_1',
          item: 'open',
          field: 'F_sprint',
          value: { iterationId: 'ITER_16' },
        },
        label: 'Fix the build',
      },
    ])
  })

  it('keeps board order', () => {
    const items = ['c', 'a', 'b'].map((id) => item(id, inSprint(ACTIVE)))
    expect(movedIds(plan(items))).toEqual(['c', 'a', 'b'])
  })

  it('moves an item that has no done value at all', () => {
    expect(movedIds(plan([item('bare', inSprint(ACTIVE))]))).toEqual(['bare'])
  })

  it('moves draft issues as main does; the read hands them over like any other item', () => {
    const draft = item('draft', { ...inSprint(ACTIVE), ...status('O_doing') }, 'Spike: caching')
    expect(writesOf(plan([draft]))[0]).toMatchObject({ label: 'Spike: caching' })
  })

  it('queues nothing when every item is done, and says so with an empty list', () => {
    const result = plan([item('a', { ...inSprint(ACTIVE), ...status('O_done') })])
    expect(result).toMatchObject({ active: { id: ACTIVE }, writes: [] })
  })

  it('queues nothing for a sprint with no items', () => {
    expect(writesOf(plan([]))).toEqual([])
  })

  it('moves only the items still in the not-started status when one is configured', () => {
    const s = base({ notStartedOptionId: 'O_todo' })
    const items = [
      item('todo', { ...inSprint(ACTIVE), ...status('O_todo') }),
      item('doing', { ...inSprint(ACTIVE), ...status('O_doing') }),
      item('done', { ...inSprint(ACTIVE), ...status('O_done') }),
    ]
    expect(movedIds(plan(items, { settings: s }))).toEqual(['todo'])
  })

  it('moves an item whose text done field differs from the done text', () => {
    const s = base({ doneFieldType: 'TEXT', doneOptionId: '', doneOptionName: 'Shipped' })
    const items = [
      item('s', { ...inSprint(ACTIVE), F_status: { text: 'Shipped' } }),
      item('w', { ...inSprint(ACTIVE), F_status: { text: 'WIP' } }),
    ]
    expect(movedIds(plan(items, { settings: s }))).toEqual(['w'])
  })
})

describe('done and open', () => {
  const s = base()
  const items = [
    item('done', { ...inSprint(ACTIVE), ...status('O_done') }),
    item('doing', { ...inSprint(ACTIVE), ...status('O_doing') }),
    item('bare', inSprint(ACTIVE)),
    item('wrong-kind', { ...inSprint(ACTIVE), F_status: { text: 'Done' } }),
  ]

  it('classifies done and open the same way in the progress counts and in End Sprint', () => {
    const counts = sprintProgress(items, s, ACTIVE)
    const moved = movedIds(plan(items, { settings: s }))
    // Only the item holding the done option is done: no value and a value of the wrong kind are open.
    expect(counts).toMatchObject({ totalIssues: 4, doneIssues: 1 })
    expect(moved).toEqual(['doing', 'bare', 'wrong-kind'])
    expect(counts.totalIssues - counts.doneIssues).toBe(moved.length)
  })

  it('does the same for a text done field, by its exact text', () => {
    const text = base({ doneFieldType: 'TEXT', doneOptionId: '', doneOptionName: 'Shipped' })
    const rows = [
      item('shipped', { ...inSprint(ACTIVE), F_status: { text: 'Shipped' } }),
      item('other', { ...inSprint(ACTIVE), F_status: { text: 'WIP' } }),
      item('option', { ...inSprint(ACTIVE), ...status('O_done') }),
    ]
    const counts = sprintProgress(rows, text, ACTIVE)
    const moved = movedIds(plan(rows, { settings: text }))
    expect(counts).toMatchObject({ totalIssues: 3, doneIssues: 1 })
    expect(moved).toEqual(['other', 'option'])
  })
})

describe('planEndSprint: exclusion rules', () => {
  const doing = status('O_doing')

  it('leaves an open item matching a single-select rule in the ended sprint', () => {
    const s = base({ excludeConditions: [rule()] })
    const items = [
      item('skip', { ...inSprint(ACTIVE), ...doing, F_pri: { optionId: 'O_low' } }),
      item('move', { ...inSprint(ACTIVE), ...doing, F_pri: { optionId: 'O_high' } }),
    ]
    expect(movedIds(plan(items, { settings: s }))).toEqual(['move'])
  })

  it('leaves an open item matching the exact text of a text rule', () => {
    const s = base({
      excludeConditions: [rule({ fieldType: 'TEXT', optionId: '', optionName: 'blocked' })],
    })
    const items = [
      item('skip', { ...inSprint(ACTIVE), ...doing, F_pri: { text: 'blocked' } }),
      item('move', { ...inSprint(ACTIVE), ...doing, F_pri: { text: 'Blocked' } }),
    ]
    expect(movedIds(plan(items, { settings: s }))).toEqual(['move'])
  })

  it('moves an item that has no value for the rule field', () => {
    const s = base({ excludeConditions: [rule()] })
    expect(movedIds(plan([item('a', { ...inSprint(ACTIVE), ...doing })], { settings: s }))).toEqual(
      ['a'],
    )
  })

  it('does not match a value of the wrong kind against a rule', () => {
    const s = base({ excludeConditions: [rule()] })
    const wrongKind = item('a', { ...inSprint(ACTIVE), ...doing, F_pri: { text: 'Low' } })
    expect(movedIds(plan([wrongKind], { settings: s }))).toEqual(['a'])
  })

  it('leaves an item that matches any one of several rules', () => {
    const s = base({
      excludeConditions: [
        rule(),
        rule({ fieldId: 'F_team', optionId: 'O_ops', optionName: 'Ops' }),
      ],
    })
    const items = [
      item('one', { ...inSprint(ACTIVE), ...doing, F_team: { optionId: 'O_ops' } }),
      item('two', { ...inSprint(ACTIVE), ...doing, F_pri: { optionId: 'O_low' } }),
      item('none', { ...inSprint(ACTIVE), ...doing }),
    ]
    expect(movedIds(plan(items, { settings: s }))).toEqual(['none'])
  })

  it("moves an item with no done value even when a rule matches (main's quirk, kept on purpose)", () => {
    const s = base({ excludeConditions: [rule()] })
    const noStatus = item('quirk', { ...inSprint(ACTIVE), F_pri: { optionId: 'O_low' } })
    expect(movedIds(plan([noStatus], { settings: s }))).toEqual(['quirk'])
  })

  it('moves an item with a done value of the wrong kind even when a rule matches', () => {
    const s = base({ excludeConditions: [rule()] })
    const wrongKind = item('quirk', {
      ...inSprint(ACTIVE),
      F_status: { text: 'Done' },
      F_pri: { optionId: 'O_low' },
    })
    expect(movedIds(plan([wrongKind], { settings: s }))).toEqual(['quirk'])
  })

  it('leaves a done item where it is whatever the rules say', () => {
    const s = base({ excludeConditions: [rule()] })
    const done = item('done', { ...inSprint(ACTIVE), ...status('O_done') })
    expect(writesOf(plan([done], { settings: s }))).toEqual([])
  })
})

describe('planEndSprint: only the active sprint is touched', () => {
  it('never plans a write for the 19 open items of a completed sprint', () => {
    const stuck = Array.from({ length: 19 }, (_, i) =>
      item(`old-${i}`, { ...inSprint('ITER_14'), ...status('O_doing') }),
    )
    const live = [
      item('live-1', { ...inSprint(ACTIVE), ...status('O_doing') }),
      item('live-2', { ...inSprint(ACTIVE) }),
    ]
    expect(movedIds(plan([...stuck, ...live]))).toEqual(['live-1', 'live-2'])
  })

  it('plans nothing when no iteration is active, even with open items in a completed one', () => {
    const stuck = [item('old', { ...inSprint('ITER_14'), ...status('O_doing') })]
    const result = plan(stuck, { iterations: [SPRINT_16], completedIterations: [SPRINT_14] })
    expect(result).toEqual({ error: 'no-active-sprint' })
  })

  it('is not active on its own end date, so the sprint that ended today moves nothing', () => {
    const endsToday = iter({ id: 'ENDS', startDate: '2026-12-11', duration: 14 })
    expect(iterationEndDate(endsToday)).toBe('2026-12-25')
    const result = plan([item('a', inSprint('ENDS'))], {
      iterations: [endsToday, SPRINT_16],
      completedIterations: [],
    })
    expect(result).toEqual({ error: 'no-active-sprint' })
  })

  it('is active on its last day', () => {
    const lastDay = iter({ id: 'LAST', startDate: '2026-12-12', duration: 14 })
    expect(iterationEndDate(lastDay)).toBe('2026-12-26')
    const result = plan([item('a', inSprint('LAST'))], {
      iterations: [lastDay, SPRINT_16],
      completedIterations: [],
    })
    expect(result).toMatchObject({ active: { id: 'LAST' } })
  })

  it('ignores a sprint value held by another iteration field', () => {
    const elsewhere = item('a', { F_other: { iterationId: ACTIVE } })
    expect(writesOf(plan([elsewhere]))).toEqual([])
  })

  it('reads the day from the UTC clock', () => {
    const result = plan([], { now: new Date('2027-01-03T23:30:00Z') })
    expect(result).toMatchObject({ active: { id: ACTIVE } })
    expect(plan([], { now: new Date('2027-01-04T00:00:00Z') })).toMatchObject({
      active: { id: 'ITER_16' },
    })
  })
})

describe('planEndSprint: the target', () => {
  it('defaults to the earliest iteration that starts on or after the active sprint ends', () => {
    expect(plan([])).toMatchObject({ next: { id: 'ITER_16' } })
  })

  it('moves to the iteration chosen from the later ones', () => {
    const items = [item('a', inSprint(ACTIVE))]
    const result = plan(items, { targetId: 'ITER_17' })
    expect(result).toMatchObject({ next: { id: 'ITER_17' } })
    expect(writesOf(result)[0].variables).toMatchObject({ value: { iterationId: 'ITER_17' } })
  })

  it('refuses a target that is not a later iteration', () => {
    const items = [item('a', inSprint(ACTIVE))]
    expect(plan(items, { targetId: ACTIVE })).toEqual({ error: 'no-next-iteration' })
    expect(plan(items, { targetId: 'ITER_14' })).toEqual({ error: 'no-next-iteration' })
    expect(plan(items, { targetId: 'NOPE' })).toEqual({ error: 'no-next-iteration' })
  })

  it('has no next iteration when none starts after the active one ends', () => {
    expect(plan([item('a', inSprint(ACTIVE))], { iterations: [SPRINT_15] })).toEqual({
      error: 'no-next-iteration',
    })
  })

  it('does not target a completed iteration', () => {
    const result = plan([], { iterations: [SPRINT_15], completedIterations: [SPRINT_14] })
    expect(result).toEqual({ error: 'no-next-iteration' })
  })
})

describe('the End Sprint run', () => {
  it('is named like main: a card called End Sprint, moving item i of N, and never two at once', () => {
    expect(SPRINT_RUN).toEqual({ title: 'End Sprint', verb: 'Moving', exclusive: true })
  })
})

// ---------------------------------------------------------------------------
// Upgrade from v1.5.0
// ---------------------------------------------------------------------------

describe('v1SettingsKey', () => {
  it("builds main's owner-less key", () => {
    expect(v1SettingsKey({ number: 7, isOrg: true })).toBe('org-project-7')
    expect(v1SettingsKey({ number: 1, isOrg: false })).toBe('user-project-1')
  })
})

describe('pickSettings', () => {
  const mine = base({ sprintFieldId: 'F_mine' })
  const legacy = base({ sprintFieldId: 'F_legacy', doneFieldName: 'Legacy' })
  const fieldIds = new Set(['F_legacy', 'F_other'])
  const pick = (over: Partial<Parameters<typeof pickSettings>[0]> = {}) =>
    pickSettings({
      projectId: 'PVT_1',
      current: {},
      legacy: { 'org-project-1': legacy },
      legacyKey: 'org-project-1',
      iterationFieldIds: fieldIds,
      ...over,
    })

  it("uses main's entry when the project has none and its field is one of this project's", () => {
    expect(pick()).toEqual(legacy)
  })

  it("ignores main's entry when its field id is not in this project", () => {
    expect(pick({ iterationFieldIds: new Set(['F_other']) })).toBeNull()
  })

  it("lets the project's own entry win over main's", () => {
    expect(pick({ current: { PVT_1: mine } })).toEqual(mine)
  })

  it("keeps another project's entry out", () => {
    expect(pick({ current: { PVT_2: mine }, legacy: {} })).toBeNull()
  })

  it('is null when neither version has an entry', () => {
    expect(pick({ legacy: {} })).toBeNull()
  })

  it("never reads another key of main's table", () => {
    expect(pick({ legacyKey: 'user-project-1' })).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// The read
// ---------------------------------------------------------------------------

const fieldRef = (id: string) => ({ field: { id } })
const iterField = (id: string, open: Iteration[], done: Iteration[]) => ({
  id,
  configuration: { iterations: open, completedIterations: done },
})
const node = (id: string, content: unknown, fieldValues: unknown[], extra = {}) => ({
  id,
  content,
  fieldValues: { pageInfo: { hasNextPage: false }, nodes: fieldValues },
  ...extra,
})
const page = (cursor: string | null, nodes: unknown[], fields?: unknown[], moreFields = false) => ({
  node: {
    fields: {
      pageInfo: { hasNextPage: moreFields },
      nodes: fields ?? [{}, iterField('F_sprint', [SPRINT_15, SPRINT_16], [SPRINT_14])],
    },
    items: { pageInfo: { hasNextPage: cursor !== null, endCursor: cursor }, nodes },
  },
})
const issue = (title: string) => ({ __typename: 'Issue', title })
const inActive = {
  __typename: 'ProjectV2ItemFieldIterationValue',
  iterationId: ACTIVE,
  ...fieldRef('F_sprint'),
}
const doing = {
  __typename: 'ProjectV2ItemFieldSingleSelectValue',
  optionId: 'O_doing',
  ...fieldRef('F_status'),
}

describe('fetchSprintData', () => {
  beforeEach(() => vi.mocked(request).mockReset())

  it('reads every page in turn and keeps board order', async () => {
    vi.mocked(request)
      .mockResolvedValueOnce(page('c1', [node('I1', issue('one'), [inActive])]) as never)
      .mockResolvedValueOnce(page(null, [node('I2', issue('two'), [inActive])]) as never)

    const data = await fetchSprintData('PVT_1', 'F_sprint')

    expect(vi.mocked(request)).toHaveBeenCalledTimes(2)
    expect(vi.mocked(request).mock.calls[0][1]).toEqual({ project: 'PVT_1', cursor: null })
    expect(vi.mocked(request).mock.calls[1][1]).toEqual({ project: 'PVT_1', cursor: 'c1' })
    expect(data.items.map((i) => i.id)).toEqual(['I1', 'I2'])
  })

  it("returns the sprint field's open and completed iterations with their dates", async () => {
    vi.mocked(request).mockResolvedValueOnce(page(null, []) as never)
    const data = await fetchSprintData('PVT_1', 'F_sprint')
    expect(data.iterations).toEqual([SPRINT_15, SPRINT_16])
    expect(data.completedIterations).toEqual([SPRINT_14])
  })

  it('keeps an item once when a shifting page returns it twice', async () => {
    vi.mocked(request)
      .mockResolvedValueOnce(page('c1', [node('I1', issue('one'), [inActive])]) as never)
      .mockResolvedValueOnce(
        page(null, [node('I1', issue('one'), [inActive]), node('I2', issue('two'), [])]) as never,
      )
    const data = await fetchSprintData('PVT_1', 'F_sprint')
    expect(data.items.map((i) => i.id)).toEqual(['I1', 'I2'])
  })

  it('keeps a draft issue, with its title, and plans a move for it', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      page(null, [
        node('D1', { __typename: 'DraftIssue', title: 'Spike: caching' }, [inActive, doing]),
        node('I1', { __typename: 'PullRequest', title: 'Fix the build' }, [inActive, doing]),
      ]) as never,
    )
    const data = await fetchSprintData('PVT_1', 'F_sprint')
    expect(data.items.map((i) => i.title)).toEqual(['Spike: caching', 'Fix the build'])

    const result = planEndSprint({
      projectId: 'PVT_1',
      items: data.items,
      iterations: data.iterations,
      completedIterations: data.completedIterations,
      settings: base(),
      now: NOW,
    })
    expect(writesOf(result).map((w) => w.label)).toEqual(['Spike: caching', 'Fix the build'])
  })

  it('drops an item the viewer cannot read: it has no title and is never written', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      page(null, [node('R1', null, [inActive]), node('I1', issue('one'), [inActive])]) as never,
    )
    const data = await fetchSprintData('PVT_1', 'F_sprint')
    expect(data.items.map((i) => i.id)).toEqual(['I1'])
  })

  it('turns each field value into the kind the planner reads, keyed by field id', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      page(null, [
        node('I1', issue('one'), [
          inActive,
          doing,
          { __typename: 'ProjectV2ItemFieldTextValue', text: 'blocked', ...fieldRef('F_note') },
          { __typename: 'ProjectV2ItemFieldNumberValue', number: 5, ...fieldRef('F_pts') },
          { __typename: 'ProjectV2ItemFieldDateValue', date: '2026-12-31', ...fieldRef('F_due') },
          {},
        ]),
      ]) as never,
    )
    const data = await fetchSprintData('PVT_1', 'F_sprint')
    expect(data.items[0]).toEqual({
      id: 'I1',
      title: 'one',
      values: {
        F_sprint: { iterationId: ACTIVE },
        F_status: { optionId: 'O_doing' },
        F_note: { text: 'blocked' },
        F_pts: { number: 5 },
      },
    })
  })

  it('refuses a read that cut an item off, rather than misjudge it', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      page(null, [
        node('I1', issue('one'), [inActive], {
          fieldValues: { pageInfo: { hasNextPage: true }, nodes: [] },
        }),
      ]) as never,
    )
    await expect(fetchSprintData('PVT_1', 'F_sprint')).rejects.toThrow(/I1.*field values/)
  })

  it('fails when the sprint field is gone from the project', async () => {
    vi.mocked(request).mockResolvedValueOnce(page(null, [], [{}]) as never)
    await expect(fetchSprintData('PVT_1', 'F_sprint')).rejects.toThrow(/sprint field/i)
  })

  it('says the project has more fields than one page, not that the sprint field is gone', async () => {
    vi.mocked(request).mockResolvedValueOnce(page(null, [], [{}], true) as never)
    await expect(fetchSprintData('PVT_1', 'F_sprint')).rejects.toThrow(/more fields than/i)
  })

  it('still reads when the sprint field is on the page and more fields exist', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      page(null, [], [iterField('F_sprint', [SPRINT_15], [])], true) as never,
    )
    await expect(fetchSprintData('PVT_1', 'F_sprint')).resolves.toMatchObject({
      iterations: [SPRINT_15],
    })
  })

  it('reads a null field value as no value, so an item with none stays open', async () => {
    vi.mocked(request).mockResolvedValueOnce(
      page(null, [
        node('I1', issue('one'), [
          {
            __typename: 'ProjectV2ItemFieldIterationValue',
            iterationId: null,
            ...fieldRef('F_sprint'),
          },
          {
            __typename: 'ProjectV2ItemFieldSingleSelectValue',
            optionId: null,
            ...fieldRef('F_status'),
          },
          { __typename: 'ProjectV2ItemFieldTextValue', text: null, ...fieldRef('F_note') },
          { __typename: 'ProjectV2ItemFieldNumberValue', number: null, ...fieldRef('F_pts') },
        ]),
      ]) as never,
    )
    const data = await fetchSprintData('PVT_1', 'F_sprint')
    expect(data.items[0].values).toEqual({})
    // With a Not started option, a null status must not read as "any status but Not started".
    expect(isDone(data.items[0], base({ notStartedOptionId: 'O_todo' }))).toBe(false)
  })

  it('fails when the project cannot be read', async () => {
    vi.mocked(request).mockResolvedValueOnce({ node: null } as never)
    await expect(fetchSprintData('PVT_1', 'F_sprint')).rejects.toThrow(/project/i)
  })
})
