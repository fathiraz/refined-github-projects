import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement, useEffect, useId } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { sweepSlots, syncSlot } from '@/lib/slots'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const log: string[] = []

/** Renders its name and records when React mounts and unmounts it. */
function Probe({ name }: { name: string }) {
  useEffect(() => {
    log.push(`mount ${name}`)
    return () => {
      log.push(`unmount ${name}`)
    }
  }, [name])
  return createElement('b', null, name)
}

const probe = (name: string) => () => createElement(Probe, { name })
const slotIn = (host: HTMLElement) => host.querySelector<HTMLElement>(':scope > .rgp-slot')
const put = (host: HTMLElement) => (slot: HTMLElement) => host.append(slot)

function newHost(): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  return host
}

beforeEach(() => {
  document.body.innerHTML = ''
  act(() => sweepSlots())
  log.length = 0
})

describe('syncSlot', () => {
  it('mounts one slot tied to its key', () => {
    const host = newHost()
    act(() => syncSlot(host, 'example-org/repo-a#12', probe('a'), put(host)))
    expect(host.querySelectorAll('.rgp-slot')).toHaveLength(1)
    expect(slotIn(host)!.dataset.rgpKey).toBe('example-org/repo-a#12')
    expect(slotIn(host)!.textContent).toBe('a')
  })

  it('keeps the same slot while the key is unchanged', () => {
    const host = newHost()
    act(() => syncSlot(host, 'k', probe('a'), put(host)))
    const first = slotIn(host)
    act(() => syncSlot(host, 'k', probe('b'), put(host)))
    expect(slotIn(host)).toBe(first)
    expect(slotIn(host)!.textContent).toBe('a') // not refreshed unless asked
    expect(log).toEqual(['mount a'])
  })

  it('replaces the slot when GitHub reuses the row for another issue', () => {
    const host = newHost()
    act(() => syncSlot(host, 'example-org/repo-a#12', probe('a'), put(host)))
    const old = slotIn(host)
    act(() => syncSlot(host, 'example-org/repo-b#12', probe('b'), put(host)))
    expect(host.querySelectorAll('.rgp-slot')).toHaveLength(1)
    expect(slotIn(host)).not.toBe(old)
    expect(slotIn(host)!.dataset.rgpKey).toBe('example-org/repo-b#12')
    expect(log).toEqual(['mount a', 'unmount a', 'mount b'])
  })

  it('removes the slot when the row stops being an issue row', () => {
    const host = newHost()
    act(() => syncSlot(host, 'k', probe('a'), put(host)))
    act(() => syncSlot(host, null, probe('a'), put(host)))
    expect(slotIn(host)).toBeNull()
    expect(log).toEqual(['mount a', 'unmount a'])
  })

  it('mounts nothing for a row that never was an issue row', () => {
    const host = newHost()
    act(() => syncSlot(host, null, probe('a'), put(host)))
    expect(slotIn(host)).toBeNull()
    expect(log).toEqual([])
  })

  it('repaints the live-DOM boxes on request, and only then', () => {
    const host = newHost()
    act(() => syncSlot(host, 'group', probe('a'), put(host), true))
    act(() => syncSlot(host, 'group', probe('b'), put(host), true))
    expect(slotIn(host)!.textContent).toBe('b')
  })

  it('mounts again after GitHub wipes the slot out of its cell', () => {
    const host = newHost()
    act(() => syncSlot(host, 'k', probe('a'), put(host)))
    slotIn(host)!.remove()
    act(() => syncSlot(host, 'k', probe('a'), put(host)))
    expect(host.querySelectorAll('.rgp-slot')).toHaveLength(1)
  })
})

describe('sweepSlots', () => {
  it('unmounts the root of a slot GitHub removed, so it stops listening', () => {
    const host = newHost()
    act(() => syncSlot(host, 'k', probe('a'), put(host)))
    slotIn(host)!.remove()
    act(() => sweepSlots())
    expect(log).toEqual(['mount a', 'unmount a'])
  })

  it('leaves live slots alone', () => {
    const host = newHost()
    act(() => syncSlot(host, 'k', probe('a'), put(host)))
    act(() => sweepSlots())
    expect(log).toEqual(['mount a'])
  })
})

describe('our React roots in GitHub’s page', () => {
  it('prefix their ids, so a label never points at an element of GitHub’s own React', () => {
    const host = newHost()
    const IdProbe = () => createElement('i', { id: useId() })
    act(() => syncSlot(host, 'k', () => createElement(IdProbe), put(host)))
    expect(host.querySelector('i')!.id).toMatch(/^_rgp-r_/)
  })

  it('all pass the shared options; the popup and options pages own their page', () => {
    const calls = readdirSync('src', { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !/entries[\\/](popup|options)[\\/]/.test(f))
      .flatMap((f) => readFileSync(join('src', f), 'utf8').match(/createRoot\([^)]*\)/g) ?? [])
    expect(calls).toHaveLength(2)
    for (const call of calls) expect(call).toMatch(/, ROOT_OPTIONS\)$/)
  })
})
