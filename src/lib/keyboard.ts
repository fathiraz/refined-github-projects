/** Never hijack a real text field — inside one, ⌘A is GitHub's (and the
 *  browser's) select-all, and stealing it is a worse bug than the missing
 *  feature it replaces. Selects and ARIA text widgets count too. */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return (
    el.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) ||
    el.closest('[role~="textbox"], [role~="combobox"], [role~="searchbox"]') !== null
  )
}

export function installShortcuts(h: { selectAll(): void; clear(): void }): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target)) return
    if (e.key === 'Escape') {
      // Our palette already used this Esc to go back or close.
      if (e.defaultPrevented) return
      // A Dialog owns Escape while it's open — Primer closes it itself, and
      // clearing the selection here would strand the dialog with no item to
      // show (DuplicateDialog's `!item` branch never resolves).
      if (document.querySelector('[role="dialog"]')) return
      h.clear()
    } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'a') {
      // ⌘⇧A is random assign's chord (chords.ts).
      e.preventDefault()
      h.selectAll()
    }
  }
  document.addEventListener('keydown', onKeyDown)
  return () => document.removeEventListener('keydown', onKeyDown)
}
