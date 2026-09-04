import { useSyncExternalStore } from 'react'

let current: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()

function emit(next: ReadonlySet<string>): void {
  current = next
  for (const fn of listeners) fn()
}

export const selection = {
  snapshot: (): ReadonlySet<string> => current,
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
  toggle(id: string): void {
    const next = new Set(current)
    if (!next.delete(id)) next.add(id)
    emit(next)
  },
  clear(): void {
    if (current.size > 0) emit(new Set())
  },
}

export function useSelection(): ReadonlySet<string> {
  return useSyncExternalStore(selection.subscribe, selection.snapshot, selection.snapshot)
}
