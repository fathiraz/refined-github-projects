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
  setMany(ids: readonly string[], on: boolean): void {
    const next = new Set(current)
    for (const id of ids) if (on) next.add(id); else next.delete(id)
    if (next.size !== current.size) emit(next)
  },
  clear(): void {
    if (current.size > 0) emit(new Set())
  },
}

export function useSelection(): ReadonlySet<string> {
  return useSyncExternalStore(selection.subscribe, selection.snapshot, selection.snapshot)
}

export type TriState = 'none' | 'some' | 'all'

/** An empty set of ids is always `none`. A group with nothing loaded must not
 *  render a tick — that would claim a selection the user never made. */
export function triState(ids: readonly string[], selected: ReadonlySet<string>): TriState {
  if (ids.length === 0) return 'none'
  let hits = 0
  for (const id of ids) if (selected.has(id)) hits++
  if (hits === 0) return 'none'
  return hits === ids.length ? 'all' : 'some'
}
