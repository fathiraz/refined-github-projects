import { Button, Flash, FormControl, TextInput } from '@primer/react'
import { TrashIcon } from '@primer/octicons-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { plural } from '@/lib/command-bar'
import {
  CONFIRM_WORD,
  DELETE_RUN,
  PREVIEW_COUNT,
  TYPED_CONFIRM_FROM,
  deleteConfirmed,
  snapshotDelete,
} from '@/lib/delete-plan'
import { snapshotStale } from '@/lib/review-snapshot'
import { selection } from '@/lib/selection-store'
import { enqueueWrites } from '@/lib/write-queue'
import { type PaletteProps, goTo } from '@/ui/palette'

/** Delete: one confirm step, no undo. What it lists and what Confirm sends are
 *  the snapshot taken when it opened, so a selection that moves underneath it
 *  can never widen or swap the delete. */
export function DeleteBody(props: PaletteProps): ReactNode {
  const [snapshot] = useState(() => snapshotDelete(props))
  const [typed, setTyped] = useState('')
  const [showAll, setShowAll] = useState(false)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const wordRef = useRef<HTMLInputElement>(null)

  const count = snapshot.tasks.length
  const typedRequired = count >= TYPED_CONFIRM_FROM
  const stale = snapshotStale(snapshot, props)
  const canConfirm = !stale && deleteConfirmed(count, typed)

  // The safe choice has focus: Cancel, or the word field when typing is required.
  useEffect(() => {
    ;(typedRequired ? wordRef : cancelRef).current?.focus()
  }, [typedRequired])

  const back = () => goTo(props, { kind: 'root' })

  function confirm() {
    if (!canConfirm) return
    if (!enqueueWrites(snapshot.tasks, DELETE_RUN)) {
      props.setBusy(true)
      return
    }
    props.close()
    selection.clear()
  }

  const titles = snapshot.tasks.map((t) => t.label)
  const shown = showAll ? titles : titles.slice(0, PREVIEW_COUNT)
  const hidden = titles.length - PREVIEW_COUNT
  const { pullRequests, unresolved } = snapshot

  return (
    <div
      className="rgp-delete"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        back()
      }}
    >
      <p className="rgp-delete-title">
        <TrashIcon size={14} />
        {count === 0 ? 'Nothing to delete' : `Delete ${plural(count, 'item')}?`}
      </p>
      {stale ? <Flash variant="warning">The selection changed. Reopen to review.</Flash> : null}
      {snapshot.projectId === undefined ? (
        <p className="rgp-delete-note">The project has not loaded yet.</p>
      ) : null}
      {count > 0 ? (
        <>
          <Flash variant="warning">
            Removes {plural(count, 'item')} from the project. The issues and pull requests are not
            deleted.
          </Flash>
          <ul className="rgp-delete-list">
            {shown.map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ul>
          {hidden > 0 ? (
            <Button size="small" variant="invisible" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Hide' : `Show ${hidden} more`}
            </Button>
          ) : null}
          {pullRequests > 0 ? (
            <p className="rgp-delete-note">
              {pullRequests} of these{' '}
              {pullRequests === 1 ? 'is a pull request' : 'are pull requests'}.
            </p>
          ) : null}
        </>
      ) : null}
      {unresolved > 0 ? (
        <p className="rgp-delete-note">
          {unresolved} selected {unresolved === 1 ? 'item is' : 'items are'} not loaded and will not
          be deleted.
        </p>
      ) : null}
      {typedRequired ? (
        <FormControl>
          <FormControl.Label>
            Type <code>{CONFIRM_WORD}</code> to confirm
          </FormControl.Label>
          <TextInput
            ref={wordRef}
            block
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.currentTarget.value)}
          />
        </FormControl>
      ) : null}
      <p className="rgp-delete-warn">This cannot be undone.</p>
      <div className="rgp-palette-foot">
        <Button ref={cancelRef} size="small" variant="invisible" onClick={back}>
          Cancel
        </Button>
        <Button size="small" variant="danger" disabled={!canConfirm} onClick={confirm}>
          {count === 0 ? 'Delete' : `Delete ${plural(count, 'item')}`}
        </Button>
      </div>
    </div>
  )
}
