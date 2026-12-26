import { Button, FormControl, Radio, RadioGroup } from '@primer/react'
import {
  IssueClosedIcon,
  IssueReopenedIcon,
  SkipIcon,
  LockIcon,
  PinIcon,
  PinSlashIcon,
  UnlockIcon,
} from '@primer/octicons-react'
import { type ReactNode, useState } from 'react'
import {
  LOCK_REASONS,
  type LockReason,
  type MarkRow,
  type MarkVerb,
  markRows,
  verbQuery,
} from '@/lib/mark-verbs'
import { issueStates, itemKey } from '@/lib/project-table-dom'
import { selection } from '@/lib/selection-store'
import { enqueueWrites, type QueueRun } from '@/lib/write-queue'
import { type PaletteProps, PaletteRow } from '@/ui/palette'

const SECTIONS: MarkRow['section'][] = ['Status', 'Visibility', 'Conversation']

/** Same six mutations, seven different queue cards — each verb narrates its own
 *  run instead of falling back to the generic "Bulk update" wording. */
const RUN_LABELS: Record<MarkVerb, QueueRun> = {
  close: { title: 'Close', verb: 'Closing' },
  notPlanned: { title: 'Close as not planned', verb: 'Closing' },
  reopen: { title: 'Reopen', verb: 'Reopening' },
  pin: { title: 'Pin', verb: 'Pinning' },
  unpin: { title: 'Unpin', verb: 'Unpinning' },
  lock: { title: 'Lock', verb: 'Locking' },
  unlock: { title: 'Unlock', verb: 'Unlocking' },
}

const CLOSE_REASON = { close: 'COMPLETED', notPlanned: 'NOT_PLANNED' } as const

/** Every row but Lock fires straight through here; Lock's own footer button
 *  calls this too, once a reason is picked. `contentId` — not `itemId` — is
 *  what the six mark mutations take (see github.ts's `ProjectItem`). */
function fire(props: PaletteProps, verb: MarkVerb, reason?: LockReason): void {
  const byKey = new Map(props.items.map((i) => [itemKey(i), i]))
  const picked = [...props.selected].flatMap((k) => byKey.get(k) ?? [])
  const started = enqueueWrites(
    picked.map((item) => ({
      query: verbQuery(verb),
      variables: {
        id: item.contentId,
        ...(verb === 'close' || verb === 'notPlanned'
          ? { reason: CLOSE_REASON[verb] }
          : reason
            ? { reason }
            : {}),
      },
      label: item.title,
    })),
    RUN_LABELS[verb],
  )
  if (!started) {
    props.setBusy(true)
    return
  }
  props.close()
  // Closing and locking take the items out of play; the rest keep the selection for the next verb.
  if (verb === 'close' || verb === 'notPlanned' || verb === 'lock') selection.clear()
}

function VerbIcon({ verb }: { verb: MarkVerb }) {
  switch (verb) {
    case 'close':
      return <IssueClosedIcon size={14} />
    case 'notPlanned':
      return <SkipIcon size={14} />
    case 'reopen':
      return <IssueReopenedIcon size={14} />
    case 'pin':
      return <PinIcon size={14} />
    case 'unpin':
      return <PinSlashIcon size={14} />
    case 'lock':
      return <LockIcon size={14} />
    case 'unlock':
      return <UnlockIcon size={14} />
  }
}

/** Mark: every row fires its own mutation immediately on click — the only
 *  flow with no Apply. Lock is the one row that doesn't fire here; it drills
 *  into the reason step below instead. */
export function markBody(props: PaletteProps): ReactNode {
  const rows = markRows(issueStates(props.selected))

  return (
    <div className="rgp-palette-list">
      {SECTIONS.map((section) => {
        const sectionRows = rows.filter((r) => r.section === section)
        if (sectionRows.length === 0) return null
        return (
          <div key={section}>
            <div className="rgp-palette-group">{section}</div>
            {sectionRows.map((row) => (
              <PaletteRow
                key={row.verb}
                id={row.verb}
                index={rows.indexOf(row)}
                active={props.active}
                setActive={props.setActive}
                icon={<VerbIcon verb={row.verb} />}
                label={row.label}
                kbd={row.kbd}
                onSelect={() =>
                  row.verb === 'lock' ? props.goTo({ kind: 'lock' }) : fire(props, row.verb)
                }
              />
            ))}
          </div>
        )
      })}
    </div>
  )
}

const LOCK_CHOICES = [{ value: '', label: 'No reason' }, ...LOCK_REASONS] as const

/** Lock: the one row that needs input before it fires — a reason, defaulted
 *  to "No reason" (what v1 always sent) so the footer button is never disabled. */
export function LockBody(props: PaletteProps): ReactNode {
  const [reason, setReason] = useState<LockReason | ''>('')

  return (
    <>
      <div className="rgp-palette-lock-heading">
        <LockIcon size={14} />
        <span>Lock {props.selected.size} conversations</span>
      </div>
      <p className="rgp-palette-lock-warning">
        Other users can't add new comments until the conversation is unlocked.
      </p>
      <div className="rgp-palette-lock-reasons">
        <RadioGroup name="lock-reason">
          <RadioGroup.Label visuallyHidden>Lock reason</RadioGroup.Label>
          {LOCK_CHOICES.map((r) => (
            <FormControl key={r.value}>
              <Radio
                value={r.value}
                checked={reason === r.value}
                onChange={() => setReason(r.value)}
              />
              <FormControl.Label>{r.label}</FormControl.Label>
            </FormControl>
          ))}
        </RadioGroup>
      </div>
      <div className="rgp-palette-foot">
        <Button size="small" variant="invisible" onClick={() => props.goTo({ kind: 'mark' })}>
          Cancel
        </Button>
        <Button
          size="small"
          variant="primary"
          onClick={() => fire(props, 'lock', reason || undefined)}
        >
          Lock conversations
        </Button>
      </div>
    </>
  )
}
