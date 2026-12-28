import { XIcon } from '@primer/octicons-react'
import { type CSSProperties, useState } from 'react'
import type { Chip } from '@/lib/command-bar'
import { NATIVE_FIELDS, chipKey } from '@/lib/field-kinds'
import type { ProjectField, ProjectItem } from '@/lib/github'
import { FieldEditor } from '@/ui/field-editor'

export interface FieldChipRowProps {
  chips: Chip[]
  setChips: (chips: Chip[]) => void
  fields: readonly ProjectField[]
  items: readonly ProjectItem[]
  /** The selection has items the project has not resolved yet. */
  pending?: boolean
}

/** The chip strip, plus — when a chip is open — its `FieldEditor` mounted
 *  directly beneath the strip, inside the same container. Not a popover, not
 *  a second panel: this is the "click a chip, it unfolds in place" mechanism
 *  the command bar, duplicate and create-issue all share. */
export function FieldChipRow(props: FieldChipRowProps) {
  const [open, setOpen] = useState<string | null>(null)
  const all = [...NATIVE_FIELDS, ...props.fields]
  const editing = props.chips.find((c) => chipKey(c) === open)
  const field = editing ? all.find((f) => f.id === editing.fieldId) : undefined

  return (
    <div className="rgp-chiprow">
      <div className="rgp-chips">
        {props.chips.map((c) => {
          const key = chipKey(c)
          return (
            <span key={key} className="rgp-chip" data-open={key === open || undefined}>
              <button
                type="button"
                className="rgp-chip-open"
                aria-expanded={key === open}
                onClick={() => setOpen(key === open ? null : key)}
              >
                {/* `c.color` is already a CSS colour — resolved by
                    `chipOfOption`. The neutral fallback lives in the
                    stylesheet, shared with `.rgp-palette-dot`. */}
                <span className="rgp-chip-dot" style={{ '--rgp-dot': c.color } as CSSProperties} />
                <span className="rgp-chip-field">{c.fieldName}</span>
                <span className="rgp-chip-value">
                  {c.mode === 'remove' ? '− ' : c.mode === 'add' ? '+ ' : ''}
                  {c.display}
                </span>
              </button>
              <button
                type="button"
                className="rgp-chip-x"
                aria-label={`Remove ${c.fieldName} ${c.display}`}
                onClick={() => {
                  props.setChips(props.chips.filter((x) => chipKey(x) !== key))
                  if (key === open) setOpen(null)
                }}
              >
                <XIcon size={12} />
              </button>
            </span>
          )
        })}
      </div>
      {editing && field ? (
        <div className="rgp-chip-unfold">
          <FieldEditor
            field={field}
            items={props.items}
            pending={props.pending}
            initial={editing}
            onCommit={(next) => {
              props.setChips(props.chips.map((x) => (chipKey(x) === open ? next : x)))
              setOpen(null)
            }}
            onCancel={() => setOpen(null)}
          />
        </div>
      ) : null}
    </div>
  )
}
