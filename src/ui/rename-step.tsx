import { Button, Checkbox, Flash, FormControl, Select, TextInput } from '@primer/react'
import { type ReactNode, useRef, useState } from 'react'
import { plural } from '@/lib/command-bar'
import { UPDATE_ISSUE_TITLE, UPDATE_PR_TITLE } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import {
  DEFAULT_RULE,
  type NumberStyle,
  RENAME_TOKENS,
  type RenameTab,
  type RuleState,
  previewRename,
} from '@/lib/rename-rules'
import { selection } from '@/lib/selection-store'
import { enqueueWrites } from '@/lib/write-queue'
import { surround } from '@/ui/field-editor'
import { type PaletteProps } from '@/ui/palette'

const TABS: { key: RenameTab; label: string }[] = [
  { key: 'replace', label: 'Replace' },
  { key: 'prefix', label: 'Prefix' },
  { key: 'suffix', label: 'Suffix' },
  { key: 'template', label: 'Template' },
  { key: 'number', label: 'Number' },
]

const NUMBER_STYLES: { value: NumberStyle; label: string }[] = [
  { value: 'paren', label: '(1)' },
  { value: 'space', label: ' 1' },
  { value: 'bracket', label: '[1]' },
]

/** Rename: the one flow with five rule shapes behind one shared `rule` object,
 *  a live preview, and an Apply that sends only the rows that actually change.
 *  A real component (not a plain `xBody(props)` call like markBody's) because
 *  it needs its own `useState` — mirrors mark-step.tsx's `LockBody` for the
 *  same reason. */
export function RenameBody(props: PaletteProps): ReactNode {
  const [rule, setRule] = useState<RuleState>(DEFAULT_RULE)
  const picked = props.items.filter((i) => props.selected.has(itemKey(i)))
  const { rows, error, changed } = previewRename(picked, rule)

  const templateRef = useRef<HTMLInputElement>(null)
  const insert = (token: string) => {
    const el = templateRef.current
    if (!el) return
    el.focus()
    setRule({ ...rule, template: surround(el, token, '') })
  }

  function fire(): void {
    const started = enqueueWrites(
      rows
        .filter((r) => r.changed)
        .map((r) => ({
          query: r.item.typename === 'Issue' ? UPDATE_ISSUE_TITLE : UPDATE_PR_TITLE,
          variables: { id: r.item.contentId, title: r.next },
          label: r.item.title,
        })),
      { title: 'Rename', verb: 'Renaming' },
    )
    if (!started) {
      props.setBusy(true)
      return
    }
    props.close()
    selection.clear()
  }

  return (
    <>
      <div className="rgp-rename-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={rule.tab === t.key}
            className="rgp-rename-tab"
            onClick={() => setRule({ ...rule, tab: t.key })}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="rgp-rename-body">
        {rule.tab === 'replace' ? (
          <>
            <label className="rgp-palette-field">
              <span>Find</span>
              <TextInput
                value={rule.findText}
                validationStatus={error !== null ? 'error' : undefined}
                onChange={(e) => setRule({ ...rule, findText: e.target.value })}
              />
            </label>
            <label className="rgp-palette-field">
              <span>Replace with</span>
              <TextInput
                value={rule.replaceText}
                onChange={(e) => setRule({ ...rule, replaceText: e.target.value })}
              />
            </label>
            <div className="rgp-rename-checks">
              <FormControl>
                <Checkbox
                  checked={rule.useRegex}
                  onChange={(e) => setRule({ ...rule, useRegex: e.target.checked })}
                />
                <FormControl.Label>Use regex</FormControl.Label>
              </FormControl>
              <FormControl>
                <Checkbox
                  checked={rule.caseSensitive}
                  onChange={(e) => setRule({ ...rule, caseSensitive: e.target.checked })}
                />
                <FormControl.Label>Case sensitive</FormControl.Label>
              </FormControl>
            </div>
            {error !== null ? <Flash variant="danger">{error}</Flash> : null}
          </>
        ) : null}
        {rule.tab === 'prefix' ? (
          <label className="rgp-palette-field">
            <span>Prefix</span>
            <TextInput value={rule.prefix} onChange={(e) => setRule({ ...rule, prefix: e.target.value })} />
          </label>
        ) : null}
        {rule.tab === 'suffix' ? (
          <label className="rgp-palette-field">
            <span>Suffix</span>
            <TextInput value={rule.suffix} onChange={(e) => setRule({ ...rule, suffix: e.target.value })} />
          </label>
        ) : null}
        {rule.tab === 'template' ? (
          <>
            <label className="rgp-palette-field">
              <span>Template</span>
              <TextInput
                ref={templateRef}
                value={rule.template}
                onChange={(e) => setRule({ ...rule, template: e.target.value })}
              />
            </label>
            <div className="rgp-rename-tokens">
              {RENAME_TOKENS.map((token) => (
                <button
                  key={token}
                  type="button"
                  className="rgp-rename-token"
                  onClick={() => insert(token)}
                >
                  {token}
                </button>
              ))}
            </div>
          </>
        ) : null}
        {rule.tab === 'number' ? (
          <>
            <label className="rgp-palette-field">
              <span>Style</span>
              <Select
                value={rule.numberStyle}
                onChange={(e) => setRule({ ...rule, numberStyle: e.target.value as NumberStyle })}
              >
                {NUMBER_STYLES.map((s) => (
                  <Select.Option key={s.value} value={s.value}>
                    {s.label}
                  </Select.Option>
                ))}
              </Select>
            </label>
            <label className="rgp-palette-field">
              <span>Start at</span>
              <TextInput
                type="number"
                value={rule.numberStart}
                onChange={(e) => setRule({ ...rule, numberStart: Number(e.target.value) })}
              />
            </label>
          </>
        ) : null}
      </div>
      <div className="rgp-rename-preview">
        <div className="rgp-rename-preview-head">
          Preview · {changed} of {rows.length} will change
        </div>
        <div className="rgp-rename-preview-list">
          {rows.map((r) => (
            <div
              key={r.item.itemId}
              className={r.changed ? 'rgp-rename-row' : 'rgp-rename-row rgp-rename-noop'}
            >
              <span className="rgp-rename-old">{r.item.title}</span>
              <span className="rgp-rename-arrow">→</span>
              <span className="rgp-rename-new">{r.next}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="rgp-palette-foot">
        <Button size="small" variant="invisible" onClick={() => props.goTo({ kind: 'root' })}>
          Cancel
        </Button>
        <Button size="small" variant="primary" disabled={changed === 0 || error !== null} onClick={fire}>
          Rename {plural(changed, 'item')}
        </Button>
      </div>
    </>
  )
}
