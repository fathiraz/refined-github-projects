import { SegmentedControl } from '@primer/react'
import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon } from '@primer/octicons-react'
import type { ReactNode } from 'react'
import { type Step, optionDomId, plural } from '@/lib/command-bar'
import { UPDATE_ITEM_POSITION } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { type MoveAction, reorderOps } from '@/lib/reorder'
import { Group, OptionList, PaletteRow, type PaletteProps, runStep } from '@/ui/palette'

/** Both reorder rows and the target picker fire through here — the only
 *  difference is whether `targetItemId` is set. Fires immediately, no
 *  Apply, same as mark-step.tsx's `fire`. */
function fire(props: PaletteProps, action: MoveAction, targetItemId: string | null = null): void {
  const byItemId = new Map(props.items.map((i) => [i.itemId, i]))
  const ops = reorderOps(props.items, props.selected, action, targetItemId)
  runStep(
    props,
    ops.map((op) => ({
      query: UPDATE_ITEM_POSITION,
      variables: { project: props.projectId, item: op.itemId, after: op.afterId },
      label: byItemId.get(op.itemId)?.title ?? op.itemId,
    })),
    { title: 'Move', verb: 'Moving' },
  )
}

/** Root reorder step, mockup 2f: Top/Bottom fire straight away, Custom
 *  position drills into the target picker below. */
const ROWS = [
  {
    key: 'top',
    Icon: ArrowUpIcon,
    title: 'Top of board',
    hint: 'Place selected items at the top.',
    onClick: (props: PaletteProps) => fire(props, 'top'),
  },
  {
    key: 'bottom',
    Icon: ArrowDownIcon,
    title: 'Bottom of board',
    hint: 'Place selected items at the bottom.',
    onClick: (props: PaletteProps) => fire(props, 'bottom'),
  },
  {
    key: 'target',
    Icon: ArrowRightIcon,
    title: 'Custom position',
    hint: 'Place before / after a chosen item.',
    onClick: (props: PaletteProps) => props.goTo({ kind: 'target', action: 'before' }),
  },
]

/** Reorder: three static action rows, sharing the same row shape as the
 *  palette root. All disabled while the project query hasn't resolved yet —
 *  the mockup's loading state. */
export function reorderBody(props: PaletteProps): ReactNode {
  const { active, setActive } = props
  const disabled = props.items.length === 0
  return (
    <OptionList label="Reorder">
      {ROWS.map((row, i) => (
        <PaletteRow
          key={row.key}
          id={row.key}
          index={i}
          active={active}
          setActive={setActive}
          icon={<row.Icon size={14} />}
          label={row.title}
          hint={row.hint}
          disabled={disabled}
          onSelect={() => row.onClick(props)}
        />
      ))}
    </OptionList>
  )
}

/** Custom position: a Before/After toggle, then the candidate
 *  list — `candidates` drops the selection itself, so it's never offered as
 *  its own target. */
export function targetBody(props: PaletteProps, step: Extract<Step, { kind: 'target' }>): ReactNode {
  const { items, selected, query, active, setActive } = props
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  const candidates = items
    .filter((i) => !selected.has(itemKey(i)))
    .filter((i) => terms.every((t) => i.title.toLowerCase().includes(t)))

  return (
    <>
      <div className="rgp-target-toggle">
        <SegmentedControl
          aria-label="Position"
          size="small"
          onChange={(i) => props.setStep({ kind: 'target', action: i === 0 ? 'before' : 'after' })}
        >
          <SegmentedControl.Button selected={step.action === 'before'}>Before…</SegmentedControl.Button>
          <SegmentedControl.Button selected={step.action === 'after'}>After…</SegmentedControl.Button>
        </SegmentedControl>
      </div>
      <OptionList label="Custom position">
        <Group label="All items">
          {candidates.map((item, i) => (
            <button
              key={item.itemId}
              type="button"
              role="option"
              id={optionDomId(item.itemId)}
              aria-selected={i === active}
              className="rgp-palette-row"
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => fire(props, step.action, item.itemId)}
            >
              <span className="rgp-palette-label">{item.title}</span>
            </button>
          ))}
        </Group>
      </OptionList>
      <div className="rgp-palette-foot">
        <span className="rgp-target-scale">
          {plural(selected.size, 'item')} will move within {items.length} total
        </span>
      </div>
    </>
  )
}
