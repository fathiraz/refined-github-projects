import { Button, Spinner } from '@primer/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { plural } from '@/lib/command-bar'
import { downloadCsv, toCsv } from '@/lib/csv'
import { type ItemValues, fetchItemValues } from '@/lib/github'
import { itemKey } from '@/lib/project-table-dom'
import { queryClient } from '@/lib/query-client'
import { type PaletteProps, StepBanner } from '@/ui/palette'

/** Reads the items. Resolves to the reason it could not, as text. */
async function read(props: PaletteProps, ids: string[]): Promise<ItemValues[] | string> {
  if (props.fieldsTruncated) return 'This project has too many fields to export every column.'
  if (ids.length < props.selected.size) {
    return 'Some selected items are not in the loaded project, so no file was written.'
  }
  try {
    return await queryClient.query({
      queryKey: ['itemValues', ids],
      queryFn: () => fetchItemValues(ids),
      staleTime: 0,
    })
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

/** Export CSV: no confirm, as in v1. It reads the selected items once, saves
 *  the file and closes. It writes nothing to GitHub and leaves the selection as
 *  it was. Any failure shows here and writes no file. */
export function ExportBody(props: PaletteProps): ReactNode {
  const [ids] = useState(() =>
    props.items.filter((i) => props.selected.has(itemKey(i))).map((i) => i.itemId),
  )
  const [error, setError] = useState<string | null>(null)
  const [doneCount, setDoneCount] = useState<number | null>(null)
  // A ref, not state: React runs a StrictMode effect twice and must not read twice.
  const started = useRef(false)
  // The palette can be left while the read is pending; the file is not saved then.
  const mounted = useRef(false)

  useEffect(() => {
    mounted.current = true
    if (!started.current) {
      started.current = true
      void read(props, ids).then((rows) => {
        if (!mounted.current) return
        if (typeof rows === 'string') return setError(rows)
        downloadCsv(toCsv(props.fields, rows), new Date())
        setDoneCount(rows.length)
      })
    }
    return () => {
      mounted.current = false
    }
  }, [props, ids])

  return (
    <div className="rgp-export">
      {error !== null ? (
        <>
          <StepBanner variant="critical" title={error} alert />
          <div className="rgp-palette-foot">
            <Button size="small" onClick={() => props.goTo({ kind: 'root' })}>
              Back
            </Button>
          </div>
        </>
      ) : doneCount !== null ? (
        <>
          <p className="rgp-step-note" role="status">
            Downloaded {plural(doneCount, 'item')}.
          </p>
          <div className="rgp-palette-foot">
            <Button size="small" variant="primary" autoFocus onClick={props.close}>
              Done
            </Button>
          </div>
        </>
      ) : (
        <p className="rgp-step-note rgp-export-wait">
          <Spinner size="small" />
          Reading {plural(ids.length, 'item')}…
        </p>
      )}
    </div>
  )
}
