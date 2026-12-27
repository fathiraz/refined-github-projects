import { CheckIcon, DashIcon } from '@primer/octicons-react'
import { selection, triState, useSelection } from '@/lib/selection-store'

/** `ids` is a getter, read on every render and again on click: the DOM it reads
 *  from keeps changing (rows load, GitHub reuses row elements), so a list captured
 *  at mount would act on rows that are no longer there. */
export function TriCheckbox({
  ids,
  label,
  itemKey,
}: {
  ids: () => string[]
  /** A getter like `ids`: a row's title can change under a box that stays mounted. */
  label: string | (() => string)
  /** The row's `owner/repo#number`, so tools never depend on the box's name. */
  itemKey?: string
}) {
  const state = triState(ids(), useSelection())
  const toggle = () => selection.toggleMany(ids())
  return (
    <span
      className="rgp-cb"
      role="checkbox"
      tabIndex={0}
      aria-checked={state === 'all' ? 'true' : state === 'some' ? 'mixed' : 'false'}
      aria-label={`Select ${typeof label === 'function' ? label() : label}`}
      data-rgp-key={itemKey}
      onMouseDown={(e) => {
        // ...nor start a drag of the row, which GitHub begins on mousedown.
        e.stopPropagation()
        e.preventDefault()
        e.currentTarget.focus() // preventDefault also stops the press from focusing the box
      }}
      onClick={(e) => {
        // Mounted inside GitHub's own clickable/expandable cell — don't let a
        // toggle also open the title's editor or collapse the group.
        e.stopPropagation()
        toggle()
      }}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault()
          e.stopPropagation()
          toggle()
        }
      }}
    >
      {state === 'all' ? <CheckIcon size={12} /> : state === 'some' ? <DashIcon size={12} /> : null}
    </span>
  )
}
