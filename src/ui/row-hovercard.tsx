import { IssueClosedIcon, IssueOpenedIcon, PersonIcon } from '@primer/octicons-react'
import { useQuery } from '@tanstack/react-query'
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Spinner } from '@primer/react'
import { persistFields } from '@/lib/field-cache'
import { hexSwatch, optionSwatch } from '@/lib/field-colors'
import { fetchProject } from '@/lib/github'
import { fetchItemDetails } from '@/lib/item-details'
import { contextFromUrl, itemIdOf } from '@/lib/project-table-dom'

/** 400ms open delay avoids a card on every pass of the mouse; 150ms close
 *  grace survives the gap between the gutter cell and the card itself. */
const OPEN_DELAY = 400
const CLOSE_GRACE = 150

/**
 * One instance for the whole table — not one per row, which would be 100
 * subscriptions and 100 queries. Anchors on RGP's own gutter cell
 * (`.rgp-slot-gutter`, the span the checkbox already lives in) rather than
 * GitHub's title link, so it never races GitHub's own hovercard for the same
 * anchor and never has to touch GitHub's markup.
 */
export function RowHovercard(): ReactNode {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [issueNumber, setIssueNumber] = useState<string | null>(null)
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean } | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const ctx = contextFromUrl(location.href)

  function open(el: HTMLElement, id: string) {
    clearTimeout(closeTimer.current)
    clearTimeout(openTimer.current)
    openTimer.current = setTimeout(() => {
      setAnchor(el)
      setIssueNumber(id)
    }, OPEN_DELAY)
  }

  function close() {
    clearTimeout(openTimer.current)
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => {
      setAnchor(null)
      setIssueNumber(null)
      setPos(null)
    }, CLOSE_GRACE)
  }

  function cancelClose() {
    clearTimeout(closeTimer.current)
  }

  useEffect(() => {
    function slotFor(e: Event): HTMLElement | null {
      return (e.target as HTMLElement).closest<HTMLElement>('.rgp-slot-gutter')
    }
    function onOver(e: Event) {
      const slot = slotFor(e)
      const row = slot?.closest<HTMLElement>('[role="row"]')
      const id = row && itemIdOf(row)
      if (slot && id) open(slot, id)
    }
    function onOut(e: Event) {
      if (slotFor(e)) close()
    }
    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('focusin', onOver)
    document.addEventListener('focusout', onOut)
    return () => {
      clearTimeout(openTimer.current)
      clearTimeout(closeTimer.current)
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('focusin', onOver)
      document.removeEventListener('focusout', onOut)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Shares selection-bar.tsx's exact query key so both components dedupe onto
  // one network fetch, and so the row-number → real itemId lookup this card
  // needs is just a cache read, not a second fetch of its own.
  const { data: project } = useQuery({
    queryKey: ['fields', ctx?.login, ctx?.number],
    enabled: ctx !== null,
    queryFn: async () => {
      const res = await fetchProject(ctx!.login, ctx!.number, ctx!.isOrg)
      await persistFields(res.fields)
      return res
    },
  })

  const itemId = useMemo(
    () => project?.items.find((i) => String(i.number) === issueNumber)?.itemId ?? null,
    [project, issueNumber],
  )

  const { data } = useQuery({
    queryKey: ['itemDetails', itemId],
    queryFn: () => fetchItemDetails(itemId!),
    enabled: itemId !== null,
    staleTime: 5 * 60_000,
  })

  useLayoutEffect(() => {
    if (!anchor) return
    const rect = anchor.getBoundingClientRect()
    const height = cardRef.current?.offsetHeight ?? 0
    const flip = rect.bottom + height + 8 > window.innerHeight
    setPos({
      left: rect.left + window.scrollX,
      top: (flip ? rect.top - height - 8 : rect.bottom + 8) + window.scrollY,
      above: flip,
    })
  }, [anchor, data])

  if (!anchor || !issueNumber || !pos) return null

  return (
    <div
      ref={cardRef}
      className="rgp-hover"
      style={
        {
          top: pos.top,
          left: pos.left,
          transformOrigin: pos.above ? 'bottom left' : 'top left',
        } as CSSProperties
      }
      onPointerEnter={cancelClose}
      onPointerLeave={close}
    >
      {!data ? (
        <div className="rgp-hover-loading"> <Spinner /> Loading…</div>
      ) : (
        <>
          {data.parent ? (
            <div className="rgp-hover-crumb">
              {data.parent.repo} › #{data.parent.number} {data.parent.title}
            </div>
          ) : null}
          <div className="rgp-hover-title">
            {data.state === 'CLOSED' ? <IssueClosedIcon size={14} /> : <IssueOpenedIcon size={14} />}
            <span>
              {data.title} #{data.number}
            </span>
          </div>
          <div className="rgp-hover-grid">
            {data.fieldValues.map((v) => (
              <div className="rgp-hover-row" key={v.fieldId}>
                <span className="rgp-hover-label">{v.fieldName}</span>
                <span className="rgp-hover-value">
                  {v.color ? (
                    <span
                      className="rgp-hover-dot"
                      style={{ '--rgp-dot': optionSwatch(v.color) } as CSSProperties}
                    />
                  ) : null}
                  {v.display}
                </span>
              </div>
            ))}
            {data.assignees.length > 0 ? (
              <div className="rgp-hover-row">
                <span className="rgp-hover-label">Assignees</span>
                <span className="rgp-hover-value">
                  <PersonIcon size={12} />
                  {data.assignees.map((a) => a.login).join(', ')}
                </span>
              </div>
            ) : null}
            {data.labels.length > 0 ? (
              <div className="rgp-hover-row">
                <span className="rgp-hover-label">Labels</span>
                <span className="rgp-hover-value rgp-hover-labels">
                  {data.labels.map((l) => (
                    <span key={l.id} className="rgp-hover-pill" style={hexSwatch(l.color)}>
                      {l.name}
                    </span>
                  ))}
                </span>
              </div>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}
