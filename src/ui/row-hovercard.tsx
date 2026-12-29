import { useQuery } from '@tanstack/react-query'
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Avatar, Label, ProgressBar, Spinner, useAnchoredPosition } from '@primer/react'
import { hexSwatch, optionSwatch } from '@/lib/field-colors'
import { fetchItemDetails, relationRows } from '@/lib/item-details'
import { itemIdOf, itemKey } from '@/lib/project-table-dom'
import { useProjectFields } from '@/lib/use-project-fields'

/** 400ms open delay avoids a card on every pass of the mouse; 150ms close
 *  grace survives the gap between the gutter cell and the card itself. */
const OPEN_DELAY = 400
const CLOSE_GRACE = 150

/** Anchor on the row's title cell so the card stays to the right of the
 *  checkbox gutter and never covers the next row's checkbox. */
function titleCellFor(slot: HTMLElement): HTMLElement {
  const row = slot.closest<HTMLElement>('[role="row"]')
  const cell =
    row?.querySelector<HTMLElement>('[role="rowheader"]') ??
    (slot.closest('[role="gridcell"]')?.nextElementSibling as HTMLElement | null)
  return cell ?? slot
}

/**
 * One instance for the whole table — not one per row, which would be 100
 * subscriptions and 100 queries. Opens from RGP's own gutter cell
 * (`.rgp-slot-gutter`, the span the checkbox already lives in) rather than
 * GitHub's title link, so it never races GitHub's own hovercard for the same
 * anchor and never has to touch GitHub's markup.
 */
export function RowHovercard(): ReactNode {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [issueKey, setIssueKey] = useState<string | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<Element | null>(null)
  const cardId = useId()
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const clicked = useRef<HTMLElement | null>(null)

  const dismiss = useCallback(() => {
    setAnchor(null)
    setIssueKey(null)
  }, [])

  // Everything runs off these document listeners, none off React's
  // onPointerEnter/Leave: the checkbox is a React root of its own, and React
  // ignores a pointerover whose relatedTarget it manages, so a direct move from
  // the checkbox onto the card never reached the card's own handlers.
  useEffect(() => {
    const slotFor = (el: EventTarget | null) =>
      (el as HTMLElement | null)?.closest<HTMLElement>('.rgp-slot-gutter') ?? null
    const inCard = (el: EventTarget | null) => !!el && !!cardRef.current?.contains(el as Node)

    function open(el: HTMLElement, id: string) {
      clearTimeout(closeTimer.current)
      clearTimeout(openTimer.current)
      openTimer.current = setTimeout(() => {
        // GitHub may have reused the row while the delay ran.
        const row = el.closest<HTMLElement>('[role="row"]')
        if (!el.isConnected || !row || itemIdOf(row) !== id) return
        setAnchor(el)
        setIssueKey(id)
      }, OPEN_DELAY)
    }
    function onOver(e: Event) {
      if (inCard(e.target)) {
        // Reaching the card also cancels a pending open for another row.
        clearTimeout(closeTimer.current)
        clearTimeout(openTimer.current)
        return
      }
      const slot = slotFor(e.target)
      const row = slot?.closest<HTMLElement>('[role="row"]')
      const id = row && itemIdOf(row)
      if (slot && id && slot !== clicked.current) open(slot, id)
    }
    function onOut(e: Event) {
      const slot = slotFor(e.target)
      const to = (e as MouseEvent).relatedTarget
      if (slot && !slot.contains(to as Node | null)) clicked.current = null
      if (!slot && !inCard(e.target)) return
      // Moving within the slot, or between the slot and the card, is not leaving.
      if (inCard(to) || (slot && slot.contains(to as Node | null))) return
      clearTimeout(openTimer.current)
      clearTimeout(closeTimer.current)
      closeTimer.current = setTimeout(dismiss, CLOSE_GRACE)
    }
    // A click on a slot (ticking the box) cancels a pending open and keeps the
    // card shut until the pointer leaves the slot: the box's own focus and
    // redraw fire pointerover again. Capture, because the slot stops bubbling.
    function onDown(e: Event) {
      const slot = slotFor(e.target)
      if (!slot || inCard(e.target)) return
      clicked.current = slot
      clearTimeout(openTimer.current)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('focusin', onOver)
    document.addEventListener('focusout', onOut)
    return () => {
      clearTimeout(openTimer.current)
      clearTimeout(closeTimer.current)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('focusin', onOver)
      document.removeEventListener('focusout', onOut)
    }
  }, [dismiss])

  // While the card is open: Escape closes only the card (preserving any
  // selection), a click on its anchor or outside it closes it, aria-describedby
  // links the checkbox to the tooltip, and an observer closes it if GitHub
  // reuses or removes the row. No observer exists while the card is closed.
  useEffect(() => {
    if (!anchor) return
    const box = anchor.querySelector<HTMLElement>('.rgp-cb') ?? anchor
    box.setAttribute('aria-describedby', cardId)
    function onDown(e: Event) {
      if (!cardRef.current?.contains(e.target as Node)) dismiss()
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      dismiss()
    }
    const observer = new MutationObserver(() => {
      const row = anchor!.closest<HTMLElement>('[role="row"]')
      if (!anchor!.isConnected || !row || itemIdOf(row) !== issueKey) dismiss()
    })
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['href'],
    })
    return () => {
      box.removeAttribute('aria-describedby')
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
      observer.disconnect()
    }
  }, [anchor, issueKey, cardId, dismiss])

  // The same project read the selection bar uses, so the row-number → real
  // itemId lookup this card needs is just a cache read.
  const { items } = useProjectFields()

  const itemId = useMemo(
    () => items.find((i) => itemKey(i) === issueKey)?.itemId ?? null,
    [items, issueKey],
  )

  // A minute, as v1 cached it. A failed fetch is never data, and reopening the
  // card on an item with no data fetches again.
  const { data, isError, isFetching } = useQuery({
    queryKey: ['itemDetails', itemId],
    queryFn: () => fetchItemDetails(itemId!),
    enabled: itemId !== null,
    staleTime: 60_000,
  })

  useLayoutEffect(() => {
    titleRef.current = anchor ? titleCellFor(anchor) : null
  }, [anchor])
  const { position } = useAnchoredPosition(
    {
      floatingElementRef: cardRef,
      anchorElementRef: titleRef,
      side: 'outside-bottom',
      align: 'start',
      anchorOffset: 8,
      displayInViewport: true,
      enabled: Boolean(anchor && issueKey),
    },
    [anchor, issueKey, data, isError],
  )

  if (!anchor || !issueKey) return null
  // The project read is in and has no such item: nothing will ever load.
  const missing = items.length > 0 && itemId === null
  const above = position?.anchorSide === 'outside-top'

  return (
    <div
      ref={cardRef}
      id={cardId}
      role="tooltip"
      className="rgp-hover"
      style={
        {
          top: position?.top ?? 0,
          left: position?.left ?? 0,
          visibility: position ? undefined : 'hidden',
          transformOrigin: above ? 'bottom left' : 'top left',
        } as CSSProperties
      }
    >
      {missing || (isError && !isFetching) ? (
        <div className="rgp-hover-loading">Could not load details.</div>
      ) : !data || isError ? (
        <div className="rgp-hover-loading">
          {' '}
          <Spinner /> Loading…
        </div>
      ) : (
        <>
          <div className="rgp-hover-crumb">{data.repo}</div>
          <div className="rgp-hover-title">
            <span>
              {data.title} #{data.number}
            </span>
            <Label variant={data.state === 'CLOSED' ? 'secondary' : 'success'}>
              {data.state === 'CLOSED' ? 'Closed' : 'Open'}
            </Label>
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
                  {data.assignees.slice(0, 5).map((a) => (
                    <Avatar key={a.id} src={a.avatarUrl} alt="" size={20} />
                  ))}
                  {data.assignees.map((a) => a.login).join(', ')}
                </span>
              </div>
            ) : null}
            {data.labels.length > 0 ? (
              <div className="rgp-hover-row">
                <span className="rgp-hover-label">Labels</span>
                <span className="rgp-hover-value rgp-hover-labels">
                  {data.labels.slice(0, 6).map((l) => (
                    <span key={l.id} className="rgp-hover-pill" style={hexSwatch(l.color)}>
                      {l.name}
                    </span>
                  ))}
                </span>
              </div>
            ) : null}
            {relationRows(data).map((r) => (
              <div className="rgp-hover-row" key={r.label}>
                <span className="rgp-hover-label">{r.label}</span>
                <span className="rgp-hover-list">
                  {r.progress !== undefined ? (
                    <ProgressBar progress={r.progress} aria-label={r.label} />
                  ) : null}
                  {r.entries.map((e) => (
                    <span
                      key={e.id}
                      className={`rgp-hover-entry${e.done ? ' rgp-hover-done' : ''}`}
                    >
                      {e.done === undefined ? null : (
                        <span className="rgp-hover-mark">{e.done ? '✓' : '○'}</span>
                      )}
                      <span className="rgp-hover-text">{e.text}</span>
                    </span>
                  ))}
                  {r.more > 0 ? <span className="rgp-hover-more">+{r.more} more</span> : null}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
