/** Never hijack a real text field — inside one, ⌘A is GitHub's (and the
 *  browser's) select-all, and stealing it is a worse bug than the missing
 *  feature it replaces. */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'
}

export function installShortcuts(h: { selectAll(): void; clear(): void }): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target)) return
    if (e.key === 'Escape') {
      h.clear()
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
      e.preventDefault()
      h.selectAll()
    }
  }
  document.addEventListener('keydown', onKeyDown)
  return () => document.removeEventListener('keydown', onKeyDown)
}
