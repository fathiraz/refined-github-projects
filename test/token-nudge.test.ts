import { QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const send = vi.hoisted(() => vi.fn())
vi.mock('@/lib/messages', async (original) => ({
  ...(await original<typeof import('@/lib/messages')>()),
  sendMessage: send,
}))
const project = vi.hoisted(() => ({
  projectId: 'PVT_1',
  fieldsTruncated: false,
  fields: [],
  items: [
    {
      itemId: 'PVTI_1',
      contentId: 'CONTENT_1',
      number: 1,
      title: 'Example task 1',
      typename: 'Issue',
      repo: 'example-org/example-repo',
      repoId: 'R_1',
    },
  ],
}))
vi.mock('@/lib/use-project-fields', () => ({ useProjectFields: () => project }))

import { palette } from '@/lib/palette-store'
import { itemKey } from '@/lib/project-table-dom'
import { queryClient } from '@/lib/query-client'
import { selection } from '@/lib/selection-store'
import { SelectionBar } from '@/ui/selection-bar'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const CONNECTED = { login: 'example-user', scopes: ['repo'], checkedAt: 1 }
const MISSING_TEXT = 'Add a GitHub token to use Refined GitHub Projects.'
const UNREADABLE_TITLE = 'Could not verify GitHub access right now.'
const UNREADABLE_DETAIL = 'Reload the page or reopen the extension.'
const UNREADABLE_TEXT = `${UNREADABLE_TITLE}${UNREADABLE_DETAIL}`

let host: HTMLElement
let root: Root

/** Every Banner on the page: Primer's `section`, a landmark named by its title. */
const banners = () => [...host.querySelectorAll<HTMLElement>('section')]
const nameOf = (el: HTMLElement) =>
  document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent

/** Lets a pending status read land: the query client reports results on a 0 ms timer. */
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)))

const mount = async () => {
  await act(async () =>
    root.render(
      createElement(QueryClientProvider, { client: queryClient }, createElement(SelectionBar)),
    ),
  )
  if (!vi.isFakeTimers()) await settle()
}

/** What the background answers for a message name; `getTokenStatus` is what each test sets. */
const answer = (status: () => unknown) =>
  send.mockImplementation(async (name: string) => (name === 'getTokenStatus' ? status() : undefined))

beforeEach(() => {
  palette.set(null)
  send.mockReset()
  selection.scope(null)
  selection.clear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  queryClient.clear()
  vi.useRealTimers()
})

const chord = () =>
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'B', metaKey: true, shiftKey: true, bubbles: true }),
    )
  })

describe('the token nudge', () => {
  it('replaces the bar with a message and a button that opens the setup page when no token is saved, selected rows or not, and no chord opens a flow', async () => {
    answer(() => null)
    selection.setMany([itemKey(project.items[0] as never)], true)
    await mount()

    expect(host.textContent).toContain(MISSING_TEXT)
    expect(banners()).toHaveLength(1)
    expect(nameOf(banners()[0])).toBe(MISSING_TEXT)
    expect(banners()[0].getAttribute('data-variant')).toBe('warning')
    expect(banners()[0].closest('[role="status"]')).not.toBeNull()
    expect(host.querySelector('input')).toBeNull()
    expect(host.querySelector('.rgp-bar-count')).toBeNull()
    const buttons = [...host.querySelectorAll('button')]
    // Banner draws its action twice and lets CSS show one: two copies, each in its own container.
    expect(buttons.map((b) => b.textContent)).toEqual(['Add token', 'Add token'])
    expect(buttons.map((b) => b.closest('[data-primary-action]')).filter(Boolean)).toHaveLength(2)
    expect(host.querySelectorAll('[data-primary-action]')).toHaveLength(2)

    chord()
    expect(palette.snapshot()).toBeNull()
    expect(host.querySelector('input')).toBeNull()

    await act(async () => selection.clear())
    expect(host.textContent).toContain(MISSING_TEXT)

    await act(async () => buttons[0].click())
    expect(send).toHaveBeenCalledWith('openOptions', undefined)
  })

  it('does not flash while the status is still loading, and draws the bar as usual once a token is there', async () => {
    let resolve!: (v: unknown) => void
    send.mockImplementation(() => new Promise((r) => (resolve = r)))
    selection.setMany([itemKey(project.items[0] as never)], true)
    await mount()
    expect(host.textContent).not.toContain(MISSING_TEXT)
    expect(host.querySelector('.rgp-bar-count')?.textContent).toBe('1 selected')

    await act(async () => resolve(CONNECTED))
    await settle()
    expect(host.textContent).not.toContain(MISSING_TEXT)
    expect(host.querySelector('.rgp-bar-count')?.textContent).toBe('1 selected')
  })

  it('goes away when the token is saved elsewhere and the tab regains focus', async () => {
    let status: unknown = null
    answer(() => status)
    await mount()
    expect(host.textContent).toContain(MISSING_TEXT)

    status = CONNECTED
    await act(async () => {
      selection.setMany([itemKey(project.items[0] as never)], true)
      window.dispatchEvent(new Event('visibilitychange'))
    })
    await settle()
    expect(host.textContent).not.toContain(MISSING_TEXT)
    expect(host.querySelector('.rgp-bar-count')?.textContent).toBe('1 selected')
  })

  it('mounts the status element beside the nudge, so the bar a token brings keeps the same node', async () => {
    let status: unknown = null
    answer(() => status)
    selection.setMany([itemKey(project.items[0] as never)], true)
    await mount()
    expect(host.textContent).toContain(MISSING_TEXT)
    const live = host.firstElementChild!
    expect(live.getAttribute('role')).toBe('status')
    expect(live.hasAttribute('data-visually-hidden')).toBe(true)

    status = CONNECTED
    await act(async () => window.dispatchEvent(new Event('visibilitychange')))
    await settle()
    expect(host.querySelector('.rgp-bar-count')?.textContent).toBe('1 selected')
    expect(host.firstElementChild).toBe(live)
    expect(live.textContent).toBe('1 selected')
  })

  it('keeps the bar when a refetch fails three times after a good read', async () => {
    let fail = false
    send.mockImplementation(async () => {
      if (fail) throw new Error('worker gone')
      return CONNECTED
    })
    selection.setMany([itemKey(project.items[0] as never)], true)
    await mount()
    expect(host.querySelector('.rgp-bar-count')?.textContent).toBe('1 selected')

    vi.useFakeTimers()
    fail = true
    send.mockClear()
    await act(async () => {
      window.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(send).toHaveBeenCalledTimes(3)
    expect(host.textContent).not.toContain(UNREADABLE_TITLE)
    expect(host.querySelector('.rgp-bar-count')?.textContent).toBe('1 selected')
  })

  it('drops a step opened from outside while the nudge shows, and it never reappears once a token is there', async () => {
    let status: unknown = null
    answer(() => status)
    await mount()
    expect(host.textContent).toContain(MISSING_TEXT)

    await act(async () => palette.set({ kind: 'sprint' }))
    expect(palette.snapshot()).toBeNull()

    status = CONNECTED
    await act(async () => {
      selection.setMany([itemKey(project.items[0] as never)], true)
      window.dispatchEvent(new Event('visibilitychange'))
    })
    await settle()
    expect(host.querySelector('.rgp-bar-count')?.textContent).toBe('1 selected')
    expect(palette.snapshot()).toBeNull()
  })

  it('drops a step set before the status resolved when the status turns out to be no token', async () => {
    let resolve!: (v: unknown) => void
    send.mockImplementation(() => new Promise((r) => (resolve = r)))
    await mount()
    await act(async () => palette.set({ kind: 'sprint' }))
    expect(palette.snapshot()).not.toBeNull()

    await act(async () => resolve(null))
    await settle()
    expect(host.textContent).toContain(MISSING_TEXT)
    expect(palette.snapshot()).toBeNull()
  })

  it('says it could not verify access after three failed reads 800 ms apart, in a critical banner with no button and never the add-a-token text', async () => {
    vi.useFakeTimers()
    send.mockRejectedValue(new Error('worker gone'))
    selection.setMany([itemKey(project.items[0] as never)], true)
    await mount()
    expect(send).toHaveBeenCalledTimes(1)
    expect(host.textContent).not.toContain(UNREADABLE_TITLE)

    await act(async () => vi.advanceTimersByTimeAsync(799))
    expect(send).toHaveBeenCalledTimes(1)
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(send).toHaveBeenCalledTimes(2)
    expect(host.textContent).not.toContain(UNREADABLE_TITLE)
    expect(host.querySelector('.rgp-bar-count')?.textContent).toBe('1 selected')

    await act(async () => vi.advanceTimersByTimeAsync(800))
    expect(send).toHaveBeenCalledTimes(3)
    await act(async () => vi.advanceTimersByTimeAsync(5000))
    expect(send).toHaveBeenCalledTimes(3)

    expect(banners()).toHaveLength(1)
    expect(banners()[0].getAttribute('data-variant')).toBe('critical')
    expect(nameOf(banners()[0])).toBe(UNREADABLE_TITLE)
    expect(banners()[0].textContent).toBe(UNREADABLE_TEXT)
    expect(banners()[0].querySelector('.BannerDescription')?.textContent).toBe(UNREADABLE_DETAIL)
    expect(banners()[0].closest('[role="alert"]')).not.toBeNull()
    expect(host.querySelector('button')).toBeNull()
    expect(host.textContent).not.toContain('Add a GitHub token')
    expect(host.querySelector('input')).toBeNull()
  })
})
