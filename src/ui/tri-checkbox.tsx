import { CheckIcon, DashIcon } from '@primer/octicons-react'
import { selection, triState, useSelection } from '@/lib/selection-store'

export function TriCheckbox({ ids, label }: { ids: string[]; label: string }) {
  const state = triState(ids, useSelection())
  const toggle = () => selection.setMany(ids, state !== 'all')
  return (
    <span
      className="rgp-cb"
      role="checkbox"
      tabIndex={0}
      aria-checked={state === 'all' ? 'true' : state === 'some' ? 'mixed' : 'false'}
      aria-label={`${state === 'all' ? 'Deselect' : 'Select'} ${label}`}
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
