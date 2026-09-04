import { CheckIcon } from '@primer/octicons-react'
import { selection, useSelection } from '@/lib/selection-store'

export function RowCheckbox({ itemId }: { itemId: string }) {
  const selected = useSelection().has(itemId)
  return (
    <span
      className="rgp-cb"
      role="checkbox"
      tabIndex={0}
      aria-checked={selected}
      aria-label={selected ? 'Deselect item' : 'Select item'}
      onClick={(e) => {
        // Mounted inside GitHub's own clickable/expandable rowheader cell —
        // don't let a toggle also open the title's editor or side panel.
        e.stopPropagation()
        selection.toggle(itemId)
      }}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault()
          e.stopPropagation()
          selection.toggle(itemId)
        }
      }}
    >
      {selected ? <CheckIcon size={12} /> : null}
    </span>
  )
}
