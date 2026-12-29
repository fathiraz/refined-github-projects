import { act, createElement } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)
const enqueue = vi.hoisted(() => vi.fn())
vi.mock('@/lib/write-queue', async (original) => ({
  ...(await original<typeof import('@/lib/write-queue')>()),
  enqueueWrites: enqueue,
}))
vi.mock('@/lib/github', async (original) => ({
  ...(await original<typeof import('@/lib/github')>()),
  fetchItemValues: () => new Promise(() => {}),
}))
// The bar reads the token status; these tests are about the bar, so a token is saved.
vi.mock('@/lib/messages', async (original) => {
  const real = await original<typeof import('@/lib/messages')>()
  return {
    ...real,
    sendMessage: (name: string, ...rest: unknown[]) =>
      name === 'getTokenStatus'
        ? Promise.resolve({ login: 'example-user', scopes: null, checkedAt: 1 })
        : (real.sendMessage as (...a: unknown[]) => unknown)(name, ...rest),
  }
})
const project = vi.hoisted(() => ({
  projectId: 'PVT_1',
  fieldsTruncated: false,
  fields: [
    {
      id: 'F_status',
      name: 'Status',
      dataType: 'SINGLE_SELECT',
      options: [{ id: 'O_todo', name: 'Todo' }],
    },
  ],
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

import { installShortcuts } from '@/lib/keyboard'
import { PALETTE_ID } from '@/lib/command-bar'
import { palette, sprintOverlay } from '@/lib/palette-store'
import { singleKeyShortcutsStorage } from '@/lib/storage'
import { itemKey } from '@/lib/project-table-dom'
import { queryClient } from '@/lib/query-client'
import { selection } from '@/lib/selection-store'
import { sweepSlots } from '@/lib/slots'
import { ACTIONS, paletteRows } from '@/ui/palette'
import { SelectionBar } from '@/ui/selection-bar'
import { syncSprintButton } from '@/ui/sprint-step'
import { realGroupHeader } from './group-header-fixture'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root

beforeEach(async () => {
  palette.set(null)
  enqueue.mockReset()
  enqueue.mockReturnValue(true)
  selection.scope(null)
  selection.clear()
  selection.setMany([itemKey(project.items[0] as never)], true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () =>
    root.render(
      createElement(QueryClientProvider, { client: queryClient }, createElement(SelectionBar)),
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  queryClient.clear()
})

const input = () => host.querySelector('input')!
const press = (key: string, target: EventTarget = input(), init: KeyboardEventInit = {}) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }))
  })
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), text)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })

/** Stages Status = Todo: the field row, then its first option. */
function stageStatus() {
  type('Status')
  press('Enter')
  press('Enter')
}

describe('Enter in the selection bar', () => {
  it('applies the staged edit once the palette is closed', () => {
    stageStatus()
    press('Escape')
    expect(enqueue).not.toHaveBeenCalled()
    press('Enter')
    expect(enqueue).toHaveBeenCalledTimes(1)
  })

  it('keeps the selection once the staged edit is queued', () => {
    stageStatus()
    press('Escape')
    press('Enter')
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(selection.snapshot().has(itemKey(project.items[0] as never))).toBe(true)
  })

  it('does nothing in the export step, which has no rows: no writes, selection kept', () => {
    stageStatus()
    press('v', document.body, { metaKey: true, shiftKey: true })
    expect(host.querySelector('.rgp-palette-export')).not.toBeNull()
    press('Enter')
    expect(enqueue).not.toHaveBeenCalled()
    expect(selection.snapshot().has(itemKey(project.items[0] as never))).toBe(true)
  })

  it('does nothing in the random assign step: Apply is the only way to queue its writes', () => {
    stageStatus()
    press('a', document.body, { metaKey: true, shiftKey: true })
    expect(host.querySelector('.rgp-palette-assign')).not.toBeNull()
    press('Enter')
    expect(enqueue).not.toHaveBeenCalled()
    expect(selection.snapshot().has(itemKey(project.items[0] as never))).toBe(true)
  })
})

describe('the chord handler', () => {
  const chord = (key: string, target: EventTarget, init: KeyboardEventInit) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    act(() => {
      target.dispatchEvent(e)
    })
    return e
  }

  /** Whether a listener on the page (GitHub's, bubbling) still saw the key after ours ran. */
  const pageSees = (key: string, target: EventTarget, init: KeyboardEventInit) => {
    let seen = false
    const spy = () => (seen = true)
    document.addEventListener('keydown', spy)
    const e = chord(key, target, init)
    document.removeEventListener('keydown', spy)
    return { e, seen }
  }

  it('leaves every chord, cmd-K and cmd-shift ones included, to a text field of the page', () => {
    const field = document.createElement('textarea')
    document.body.append(field)
    try {
      for (const init of [{ metaKey: true }, { metaKey: true, shiftKey: true }]) {
        const { e, seen } = pageSees(init.shiftKey ? 'B' : 'k', field, init)
        expect(e.defaultPrevented).toBe(false)
        expect(seen).toBe(true)
      }
      expect(palette.snapshot()).toBeNull()
    } finally {
      field.remove()
    }
  })

  it('opens the palette on cmd-K outside a text field and keeps the key from GitHub', () => {
    const { e, seen } = pageSees('k', document.body, { metaKey: true })
    expect(e.defaultPrevented).toBe(true)
    expect(seen).toBe(false)
    expect(palette.snapshot()).toEqual({ kind: 'root' })
  })

  it("still fires a combo from the bar's own input, and stops it there", () => {
    const { e, seen } = pageSees('B', input(), { metaKey: true, shiftKey: true })
    expect(e.defaultPrevented).toBe(true)
    expect(seen).toBe(false)
    expect(palette.snapshot()).toEqual({ kind: 'root' })
  })

  it('takes a matched chord in the capture phase, before any listener on its target, and leaves an unmatched key alone', () => {
    const target = document.createElement('div')
    document.body.append(target)
    const seen = vi.fn()
    target.addEventListener('keydown', seen)
    try {
      chord('k', target, { metaKey: true })
      expect(seen).not.toHaveBeenCalled()
      chord('q', target, {})
      expect(seen).toHaveBeenCalledTimes(1)
    } finally {
      target.remove()
    }
  })

  it('never stops a key that is no chord', () => {
    for (const target of [document.body, input()]) {
      const { seen } = pageSees('q', target, {})
      expect(seen).toBe(true)
    }
  })

  it('leaves a key that is no chord to the page', () => {
    const e = chord('b', document.body, { metaKey: true })
    expect(e.defaultPrevented).toBe(false)
    expect(palette.snapshot()).toBeNull()
  })

  it('treats a select and an ARIA combobox as text fields, so a bare R opens nothing there', () => {
    const fixture = document.createElement('div')
    fixture.id = 'chord-fixture'
    fixture.innerHTML =
      '<select id="sel"></select><div role="combobox"><span id="inner"></span></div>'
    document.body.append(fixture)
    try {
      for (const id of ['sel', 'inner']) {
        const e = chord('r', document.getElementById(id)!, {})
        expect(e.defaultPrevented).toBe(false)
      }
      expect(palette.snapshot()).toBeNull()
    } finally {
      fixture.remove()
    }
    expect(document.getElementById('chord-fixture')).toBeNull()
    expect(input()).not.toBeNull()
  })

  it('does not reopen the palette on a bare E typed into the bar input', () => {
    const e = chord('e', input(), {})
    expect(e.defaultPrevented).toBe(false)
    expect(palette.snapshot()).toBeNull()
  })

  it('does nothing on cmd-shift-B at zero selection', async () => {
    await act(async () => selection.clear())
    const e = chord('B', document.body, { metaKey: true, shiftKey: true })
    expect(e.defaultPrevented).toBe(false)
    expect(palette.snapshot()).toBeNull()
  })
})

describe('the palette store', () => {
  it('holds the open step, tells subscribers, and toggles a step open and shut', () => {
    const seen = vi.fn()
    const off = palette.subscribe(seen)
    palette.toggle({ kind: 'sprint' })
    expect(palette.snapshot()).toEqual({ kind: 'sprint' })
    palette.toggle({ kind: 'sprint' })
    expect(palette.snapshot()).toBeNull()
    expect(seen).toHaveBeenCalledTimes(2)
    off()
    palette.set({ kind: 'root' })
    expect(seen).toHaveBeenCalledTimes(2)
  })

  it('opens another step instead of closing when a different one is toggled', () => {
    palette.set({ kind: 'root' })
    palette.toggle({ kind: 'sprint' })
    expect(palette.snapshot()).toEqual({ kind: 'sprint' })
  })

  it('is what the bar draws: a step set from outside opens the palette', async () => {
    await act(async () => palette.set({ kind: 'export' }))
    expect(host.querySelector('.rgp-palette-export')).not.toBeNull()
  })
})

describe('the bar input names what it filters', () => {
  it('Custom position: the input searches items', async () => {
    await act(async () => palette.set({ kind: 'target', action: 'before' }))
    expect(input().getAttribute('aria-label')).toBe('Search items')
    expect(input().placeholder).toBe('Search items…')
  })

  it('every other step says "Search fields and actions", in the name and the placeholder', async () => {
    // Rename draws a text field of its own above the bar's, so this names the bar's input.
    const barInput = () => host.querySelector<HTMLInputElement>('input.rgp-bar-input')!
    for (const step of [{ kind: 'root' }, { kind: 'mark' }, { kind: 'rename' }] as const) {
      await act(async () => palette.set(step))
      expect(barInput().getAttribute('aria-label')).toBe('Search fields and actions')
      expect(barInput().placeholder).toBe('Search fields and actions')
    }
    await act(async () => palette.set(null))
    expect(input().getAttribute('aria-label')).toBe('Search fields and actions')
    expect(input().placeholder).toBe('Search fields and actions')
  })
})

describe('the Sprint button', () => {
  let nav: HTMLElement
  const sprintButton = () => nav.querySelector<HTMLButtonElement>('.rgp-slot-sprint button')!

  beforeEach(async () => {
    nav = document.createElement('div')
    nav.innerHTML =
      '<div class="actions"><div class="wrap"><button data-telemetry-action="projects.header.view_status_updates">Add status update</button></div></div>'
    document.body.append(nav)
    await act(async () => syncSprintButton())
  })

  afterEach(() => {
    nav.remove()
    act(() => {
      sprintOverlay.set(false, null)
      sweepSlots()
    })
  })

  it('is a Sprint button without a tooltip that toggles the Sprint overlay with aria-expanded and no 0-selected bar', async () => {
    expect(sprintButton().textContent).toContain('Sprint')
    expect(nav.querySelector('[data-tooltip]')).toBeNull()
    expect(sprintButton().getAttribute('aria-expanded')).toBe('false')
    expect(sprintButton().getAttribute('aria-haspopup')).toBe('dialog')

    await act(async () => selection.clear())
    await act(async () => sprintButton().click())
    expect(host.querySelector('.rgp-bar')).toBeNull()
    expect(document.querySelector('.rgp-sprint-overlay .rgp-sprint')).not.toBeNull()
    expect(sprintButton().getAttribute('aria-expanded')).toBe('true')
    expect(sprintButton().getAttribute('data-variant')).toBe('default')

    await act(async () => sprintButton().click())
    expect(document.querySelector('.rgp-sprint-overlay')).toBeNull()
    expect(sprintButton().getAttribute('aria-expanded')).toBe('false')
    expect(sprintButton().getAttribute('data-variant')).toBe('invisible')
  })

  it('follows the palette: picking its own Sprint row marks the button expanded, and leaving clears it', async () => {
    expect(sprintButton().getAttribute('data-variant')).toBe('invisible')
    expect(sprintButton().getAttribute('aria-expanded')).toBe('false')

    await act(async () => input().focus())
    const row = [...host.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (r) => r.querySelector('[data-component="ActionList.Item.Label"]')?.textContent === 'Sprint',
    )!
    await act(async () => row.click())
    expect(palette.snapshot()).toEqual({ kind: 'sprint' })
    expect(sprintButton().getAttribute('aria-expanded')).toBe('true')
    expect(sprintButton().getAttribute('data-variant')).toBe('default')

    await press('Escape')
    await press('Escape')
    expect(palette.snapshot()).toBeNull()
    expect(sprintButton().getAttribute('aria-expanded')).toBe('false')
    expect(sprintButton().getAttribute('data-variant')).toBe('invisible')
  })

  it('returns focus to the Sprint button when the Sprint overlay closes on Escape', async () => {
    await act(async () => selection.clear())
    await act(async () => sprintButton().click())
    const sprintEl = document.querySelector<HTMLElement>('.rgp-sprint-overlay .rgp-sprint')!
    expect(sprintEl).not.toBeNull()
    expect(document.activeElement).toBe(sprintEl)
    await act(async () => {
      sprintEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.querySelector('.rgp-sprint-overlay')).toBeNull()
    expect(document.activeElement).toBe(sprintButton())
  })

  it('closes an open palette when Sprint overlay opens, and closes Sprint overlay when a chord opens the palette', async () => {
    await act(async () => input().focus())
    expect(host.querySelector('.rgp-palette')).not.toBeNull()

    await act(async () => sprintButton().click())
    expect(host.querySelector('.rgp-palette')).toBeNull()
    expect(document.querySelector('.rgp-sprint-overlay')).not.toBeNull()

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))
    })
    expect(document.querySelector('.rgp-sprint-overlay')).toBeNull()
    expect(host.querySelector('.rgp-palette')).not.toBeNull()
    expect(document.activeElement).toBe(input())
  })
})

describe('the bar', () => {
  const key = (n: number) => `example-org/example-repo#${n}`
  const bar = () => host.querySelector('.rgp-bar')
  const barButton = (text: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!
  const labels = () =>
    [...host.querySelectorAll('[data-component="ActionList.Item.Label"]')].map((l) => l.textContent)
  const pressDown = (target: EventTarget) =>
    act(async () => {
      target.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })

  it('shows while a row is selected and goes away at zero', async () => {
    expect(bar()).not.toBeNull()
    await act(async () => selection.clear())
    expect(bar()).toBeNull()
    await act(async () => selection.setMany([key(1)], true))
    expect(bar()).not.toBeNull()
  })

  it('shows how many items are selected', async () => {
    expect(host.querySelector('.rgp-bar-count')?.textContent).toBe('1 selected')
    await act(async () => selection.setMany([key(2), key(3)], true))
    expect(host.querySelector('.rgp-bar-count')?.textContent).toBe('3 selected')
  })

  it('is a region named Bulk edit whose buttons declare their shortcut, popup and open state', async () => {
    expect(host.querySelector('[role="toolbar"]')).toBeNull()
    const region = host.querySelector('[role="region"]')!
    expect(region).toBe(bar())
    expect(region.getAttribute('aria-label')).toBe('Bulk edit')
    expect(region.contains(barButton('Mark as'))).toBe(true)
    const attrs = (b: HTMLElement) =>
      ['aria-keyshortcuts', 'aria-haspopup', 'aria-expanded'].map((a) => b.getAttribute(a))
    expect(attrs(barButton('Mark as'))).toEqual(['M', 'dialog', 'false'])

    await act(async () => barButton('Mark as').click())
    expect(attrs(barButton('Mark as'))).toEqual(['M', 'dialog', 'true'])
  })

  it('opens the Mark menu from the Mark chip, for the selected issues', async () => {
    await act(async () => barButton('Mark as').click())
    expect(host.querySelector('.rgp-palette-heading')?.textContent).toBe('Mark as')
    expect(labels()).toEqual(expect.arrayContaining(['Pin issues', 'Lock conversations']))
  })

  it('offers Deep duplicate in the actions menu only while exactly one item is selected', async () => {
    await act(async () => barButton('More').click())
    expect(labels()).toContain('Duplicate with links')

    await act(async () => selection.setMany([key(2)], true))
    expect(labels()).not.toContain('Duplicate with links')
    expect(labels()).toContain('Rename titles')
  })

  it('closes an open palette on a press outside it, and keeps the selection', async () => {
    await act(async () => barButton('More').click())
    expect(host.querySelector('.rgp-palette')).not.toBeNull()

    await pressDown(document.body)

    expect(host.querySelector('.rgp-palette')).toBeNull()
    expect(palette.snapshot()).toBeNull()
    expect(selection.snapshot().has(itemKey(project.items[0] as never))).toBe(true)
  })

  it('stays open for a press inside a Primer overlay, which renders in the portal root', async () => {
    const portal = document.createElement('div')
    portal.className = 'rgp-portal-root'
    portal.innerHTML = '<button>Overlay option</button>'
    document.body.append(portal)
    await act(async () => barButton('More').click())

    await pressDown(portal.querySelector('button')!)
    portal.remove()

    expect(host.querySelector('.rgp-palette')).not.toBeNull()
  })

  it('stays open for a press inside the bar or on the Sprint button, whose own click toggles it', async () => {
    const sprint = document.createElement('div')
    sprint.className = 'rgp-slot-sprint'
    document.body.append(sprint)
    await act(async () => barButton('More').click())

    await pressDown(host.querySelector('.rgp-palette-heading')!)
    await pressDown(sprint)
    sprint.remove()

    expect(host.querySelector('.rgp-palette')).not.toBeNull()
  })
})

describe('arrow keys and Enter in steps that draw their own rows', () => {
  const rowsOn = () => [...host.querySelectorAll<HTMLElement>('.rgp-palette [role="option"]')]
  const selectedRow = () => rowsOn().findIndex((r) => r.getAttribute('aria-selected') === 'true')
  const open = (step: Parameters<typeof palette.set>[0]) => act(async () => palette.set(step))

  it('Mark: ArrowDown and ArrowUp move the highlight and the active descendant, Enter fires that row', async () => {
    await open({ kind: 'mark' })
    expect(selectedRow()).toBe(0)
    press('ArrowDown')
    expect(selectedRow()).toBe(1)
    expect(input().getAttribute('aria-activedescendant')).toBe(rowsOn()[1].id)
    press('ArrowDown')
    press('ArrowUp')
    expect(selectedRow()).toBe(1)
    press('Enter')
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(enqueue.mock.calls[0][1]).toMatchObject({ title: 'Close as not planned' })
  })

  it('never points the active descendant at a row the last step left behind', async () => {
    await open({ kind: 'reorder' })
    press('ArrowDown')
    press('ArrowDown')
    press('Enter') // Custom position, whose list holds no row: the only item is selected
    expect(palette.snapshot()).toEqual({ kind: 'target', action: 'before' })
    const id = input().getAttribute('aria-activedescendant')
    if (id !== null) expect(document.getElementById(id)).not.toBeNull()
  })

  it('Reorder: ArrowDown reaches Custom position and Enter drills into it', async () => {
    await open({ kind: 'reorder' })
    press('ArrowDown')
    press('ArrowDown')
    press('ArrowDown') // stops on the last row
    expect(selectedRow()).toBe(2)
    expect(input().getAttribute('aria-activedescendant')).toBe(rowsOn()[2].id)
    press('Enter')
    expect(palette.snapshot()).toEqual({ kind: 'target', action: 'before' })
  })

  it('a step with no rows never moves the highlight below zero', async () => {
    await open({ kind: 'export' })
    press('ArrowDown')
    press('ArrowUp')
    press('Enter')
    expect(enqueue).not.toHaveBeenCalled()
  })
})

describe('Escape in a step', () => {
  it('goes back one level from a text field inside the step, then closes, then clears the selection', async () => {
    await act(async () => palette.set({ kind: 'rename' }))
    const field = host.querySelector<HTMLInputElement>(
      '.rgp-palette input[type="text"], .rgp-palette input:not([type])',
    )!
    expect(field).not.toBeNull()
    press('Escape', field)
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    expect(selection.snapshot().size).toBe(1)
    press('Escape', document.activeElement ?? input())
    expect(palette.snapshot()).toBeNull()
    expect(selection.snapshot().size).toBe(1)
    press('Escape', document.activeElement ?? input())
    expect(selection.snapshot().size).toBe(0)
  })

  it('goes back from a button that took focus inside the step', async () => {
    await act(async () => palette.set({ kind: 'delete' }))
    const button = host.querySelector<HTMLButtonElement>('.rgp-palette-foot button')!
    press('Escape', button)
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    expect(selection.snapshot().size).toBe(1)
  })
})

describe('Escape with real-browser listener order', () => {
  // A real keypress runs microtasks between listeners, so React re-renders after the palette's
  // own handler and before the document's: the focused button is gone by the time keyboard.ts
  // reads the event. Dispatching outside act and flushing from a body listener reproduces that.
  let uninstall: () => void
  const flush = () => flushSync(() => {})
  beforeEach(() => {
    uninstall = installShortcuts({ selectAll: () => {}, clear: () => selection.clear() })
    document.body.addEventListener('keydown', flush)
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false
  })
  afterEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    document.body.removeEventListener('keydown', flush)
    uninstall()
  })
  // The microtasks after the press, as the browser runs them once the event is done.
  const escFrom = (target: Element) => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flush()
  }

  // Export, still reading, has no button of its own: its header's Back button stands in.
  it.each([
    ['mark', '.rgp-palette [role="option"]'],
    ['reorder', '.rgp-palette [role="option"]'],
    ['export', '.rgp-palette-back'],
  ] as const)(
    'one press from a button in %s goes back to the field list, then closes, then clears',
    (kind, selector) => {
      flushSync(() => palette.set({ kind } as never))
      const button = host.querySelector<HTMLButtonElement>(selector)!
      button.focus()
      escFrom(button)
      expect(palette.snapshot()).toEqual({ kind: 'root' })
      escFrom(document.activeElement ?? document.body)
      expect(palette.snapshot()).toBeNull()
      expect(selection.snapshot().size).toBe(1)
      escFrom(document.activeElement ?? document.body)
      expect(selection.snapshot().size).toBe(0)
    },
  )
})

describe('an IME composition in a step', () => {
  it('Escape that cancels the composition does not leave the step', async () => {
    await act(async () => palette.set({ kind: 'rename' }))
    const field = host.querySelector<HTMLInputElement>(
      '.rgp-palette input:not([type]), .rgp-palette input[type="text"]',
    )!
    act(() => {
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true }),
      )
    })
    expect(palette.snapshot()).toEqual({ kind: 'rename' })
  })
})

describe('an IME composition in the bar input', () => {
  it('Enter that confirms a candidate neither commits a row nor applies', () => {
    stageStatus()
    press('Escape')
    act(() => {
      input().dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }),
      )
    })
    expect(enqueue).not.toHaveBeenCalled()
  })
})

describe('switching to another project without a reload', () => {
  const setUrl = (url: string) =>
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url)
  const start = location.href
  afterEach(() => {
    setUrl(start)
    selection.scope(null)
  })

  it('drops the staged chips and closes the palette', async () => {
    setUrl('https://github.com/users/example/projects/1/views/1')
    await act(async () => selection.scope('users/example/1'))
    await act(async () => selection.setMany([itemKey(project.items[0] as never)], true))
    stageStatus()
    expect(host.querySelectorAll('.rgp-chip')).toHaveLength(1)
    expect(palette.snapshot()).not.toBeNull()

    setUrl('https://github.com/users/example/projects/2/views/1')
    await act(async () => selection.scope('users/example/2'))
    expect(palette.snapshot()).toBeNull()
    await act(async () => selection.setMany([itemKey(project.items[0] as never)], true))
    expect(host.querySelectorAll('.rgp-chip')).toHaveLength(0)
  })

  it('closes a palette opened with nothing selected too', async () => {
    setUrl('https://github.com/users/example/projects/1/views/1')
    await act(async () => selection.scope('users/example/1'))
    await act(async () => palette.set({ kind: 'root' }))
    expect(host.querySelector('.rgp-palette')).not.toBeNull()

    setUrl('https://github.com/users/example/projects/2/views/1')
    await act(async () => selection.scope('users/example/2'))
    expect(palette.snapshot()).toBeNull()
  })
})

describe('cmd-K with nothing selected', () => {
  it('opens the palette with focus in the bar input, so typing and Escape work', async () => {
    await act(async () => selection.clear())
    expect(host.querySelector('.rgp-bar')).toBeNull()
    ;(document.activeElement as HTMLElement | null)?.blur()
    await act(async () => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }),
      )
    })
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    expect(document.activeElement).toBe(input())
    press('Escape', document.activeElement!)
    expect(palette.snapshot()).toBeNull()
  })
})

describe('the scope line on a grouped table', () => {
  it('names the group by its bare name, read off the real header', async () => {
    const table = document.createElement('div')
    table.innerHTML = `${realGroupHeader('Sprint 14')}
      <div role="row"><div role="gridcell"><div draggable="true">1</div></div>
        <div role="rowheader"><a href="/example-org/example-repo/issues/1">Example task 1</a></div></div>`
    document.body.append(table)
    try {
      await act(async () => selection.clear())
      await act(async () => selection.setMany([itemKey(project.items[0] as never)], true))
      expect(host.querySelector('.rgp-bar-scope')?.textContent).toBe('in Sprint 14')
    } finally {
      table.remove()
    }
  })
})

describe("the bar's buttons", () => {
  const key = (n: number) => `example-org/example-repo#${n}`
  const barButton = (text: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('.rgp-bar-row button')].find(
      (b) => b.textContent?.trim() === text,
    )!
  const clearButton = () =>
    host.querySelector<HTMLButtonElement>('button[aria-label="Clear selection"]')!
  const status = () => host.querySelector('[role="status"][data-visually-hidden]')
  const optionRows = () => [...host.querySelectorAll<HTMLElement>('.rgp-palette [role="option"]')]
  const rowLabel = (r: Element) =>
    r.querySelector('[data-component="ActionList.Item.Label"]')?.textContent
  const labels = () => optionRows().map(rowLabel)
  const actionLabels = ACTIONS.map((a) => a.label)
  const pressDown = (target: EventTarget) =>
    act(async () => {
      target.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
  const click = (el: HTMLElement) => act(async () => el.click())

  it('draws row one in order: the count as one text, Clear selection, the four buttons, then the search field', () => {
    const row = host.querySelector('.rgp-bar-row')!
    const order = [...row.querySelectorAll('.rgp-bar-count, button, input')].map((el) =>
      el.tagName === 'INPUT'
        ? 'input'
        : el.classList.contains('rgp-bar-count')
          ? el.textContent
          : (el.getAttribute('aria-label') ?? el.textContent?.trim()),
    )
    expect(order).toEqual(['1 selected', 'Clear selection', 'Edit fields', 'Mark as', 'Rename', 'More', 'input'])
    expect(host.querySelector('.rgp-bar kbd')).toBeNull()
  })

  it('each button opens its own step and only that button reports itself expanded', async () => {
    const buttons = ['Edit fields', 'Mark as', 'Rename', 'More']
    const expanded = () => buttons.filter((b) => barButton(b).getAttribute('aria-expanded') === 'true')
    expect(expanded()).toEqual([])
    for (const b of buttons) expect(barButton(b).getAttribute('aria-haspopup')).toBe('dialog')

    await click(barButton('Edit fields'))
    expect(palette.snapshot()).toEqual({ kind: 'root', only: 'fields' })
    expect(expanded()).toEqual(['Edit fields'])
    await click(barButton('More'))
    expect(palette.snapshot()).toEqual({ kind: 'root', only: 'actions' })
    expect(expanded()).toEqual(['More'])
    await click(barButton('Mark as'))
    expect(palette.snapshot()).toEqual({ kind: 'mark' })
    expect(expanded()).toEqual(['Mark as'])
    await click(barButton('Rename'))
    expect(palette.snapshot()).toEqual({ kind: 'rename' })
    expect(expanded()).toEqual(['Rename'])
  })

  it('declares the chord each button shares with the chord table', () => {
    const keys = (b: string) => barButton(b).getAttribute('aria-keyshortcuts')
    expect([keys('Edit fields'), keys('Mark as'), keys('Rename'), keys('More')]).toEqual([
      'E',
      'M',
      'R',
      null,
    ])
  })

  it('ignores single-key chords and drops single-key hints when singleKeyShortcuts is false, keeping combos', async () => {
    await act(async () => {
      await singleKeyShortcutsStorage.setValue(false)
    })

    expect(barButton('Edit fields').getAttribute('aria-keyshortcuts')).toBeNull()
    expect(barButton('Mark as').getAttribute('aria-keyshortcuts')).toBeNull()
    expect(barButton('Rename').getAttribute('aria-keyshortcuts')).toBeNull()

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }))
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }))
    })
    expect(palette.snapshot()).toBeNull()

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }))
    })
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    const kbds = [...host.querySelectorAll('.rgp-kbd')].map((k) => k.textContent)
    expect(kbds).not.toContain('R')
    expect(kbds.some((k) => k?.includes('V'))).toBe(true)

    await act(async () => {
      await singleKeyShortcutsStorage.setValue(true)
    })
  })

  it('does not let a stationary pointer steal active highlight after keyboard scroll until the pointer moves', async () => {
    await act(async () => input().focus())
    const list = host.querySelector<HTMLElement>('.rgp-palette-list')!
    const rows = () => [...host.querySelectorAll<HTMLElement>('.rgp-palette [role="option"]')]
    expect(rows()[0].getAttribute('aria-selected')).toBe('true')

    await act(async () => {
      list.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 120, clientY: 200 }))
    })
    press('ArrowDown')
    await act(async () => {
      list.dispatchEvent(new Event('scroll'))
      rows()[0].dispatchEvent(
        new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }),
      )
    })
    expect(rows()[1].getAttribute('aria-selected')).toBe('true')

    await act(async () => {
      list.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 124, clientY: 205 }))
      rows()[0].dispatchEvent(
        new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }),
      )
    })
    expect(rows()[0].getAttribute('aria-selected')).toBe('true')
  })

  it('Edit fields lists no action row and More lists no field row, until the user types', async () => {
    await click(barButton('Edit fields'))
    expect(labels()).toContain('Status')
    expect(labels().filter((l) => actionLabels.includes(l!))).toEqual([])

    await click(barButton('More'))
    expect(labels()).toEqual(
      expect.arrayContaining(['Rename titles', 'Remove from project', 'Export CSV']),
    )
    expect(labels()).not.toContain('Status')
    expect(labels()).not.toContain('Title')

    type('e')
    expect(labels()).toContain('Remove from project')
    expect(labels()).toContain('Title')
  })

  it("names More's panel More and its listbox Actions; Edit fields and the cmd-K list keep theirs", async () => {
    const ASK = 'What do you want to change?'
    const names = () => [
      host.querySelector('.rgp-palette')?.getAttribute('aria-label'),
      host.querySelector('.rgp-palette-heading')?.textContent,
      document.getElementById(PALETTE_ID)?.getAttribute('aria-label'),
    ]
    await click(barButton('More'))
    expect(names()).toEqual(['More', 'More', 'Actions'])
    await click(barButton('Edit fields'))
    expect(names()).toEqual([ASK, ASK, 'Fields'])
    await act(async () => palette.set(null))
    press('k', document.body, { metaKey: true })
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    expect(names()).toEqual([ASK, ASK, 'Fields and actions'])

    // A typed query searches fields and actions alike, so the list is named for both.
    await click(barButton('More'))
    type('st')
    expect(names()).toEqual(['More', 'More', 'Fields and actions'])
  })

  it('names the root listbox from the rows it draws: Actions at zero selection, Fields when only fields match', async () => {
    const listName = () => document.getElementById(PALETTE_ID)?.getAttribute('aria-label')
    // Field rows need a selection, so cmd-K with nothing ticked draws actions only.
    await act(async () => selection.clear())
    press('k', document.body, { metaKey: true })
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    expect(listName()).toBe('Actions')

    // With a selection the same root draws both kinds of row.
    await act(async () => palette.set(null))
    await act(async () => selection.setMany([itemKey(project.items[0] as never)], true))
    press('k', document.body, { metaKey: true })
    expect(listName()).toBe('Fields and actions')

    // A typed query that only a field matches names the list for fields alone.
    await act(async () => palette.set(null))
    await click(barButton('More'))
    type('status')
    expect(labels()).not.toEqual(expect.arrayContaining(['Rename titles']))
    expect(listName()).toBe('Fields')
  })

  it('drives the narrowed list with the arrow keys and Enter, row for row as drawn', async () => {
    await click(barButton('More'))
    press('ArrowDown')
    const drawn = optionRows()
    expect(rowLabel(drawn[1])).toBe('Sprint')
    expect(input().getAttribute('aria-activedescendant')).toBe(drawn[1].id)
    press('Enter')
    expect(palette.snapshot()).toEqual({ kind: 'sprint' })

    await click(barButton('Edit fields'))
    const first = rowLabel(optionRows()[0])
    press('Enter')
    expect(palette.snapshot()).toMatchObject({ kind: 'field', field: { name: first } })
  })

  it('goes back to the list Edit fields opened after Back, Escape, Cancel or a staged chip', async () => {
    const off = installShortcuts({ selectAll() {}, clear: () => selection.clear() })
    // Status is a picker, with no Cancel; Title is a line editor, whose foot has one.
    const openField = async (name: string) => {
      await act(async () => palette.set(null))
      await click(barButton('Edit fields'))
      await click(optionRows().find((r) => rowLabel(r) === name)!)
      expect(palette.snapshot()).toMatchObject({ kind: 'field', field: { name } })
    }
    const paletteButton = (text: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('.rgp-palette button')].find(
        (b) => b.textContent?.trim() === text,
      )!
    const exits: [string, string, () => Promise<void> | void][] = [
      ['Back', 'Status', () => click(host.querySelector<HTMLElement>('.rgp-palette-back')!)],
      ['Escape in the input', 'Status', () => press('Escape')],
      ['Escape on the page', 'Status', () => press('Escape', document.body)],
      ['Cancel', 'Title', () => click(paletteButton('Cancel'))],
      ['a staged chip', 'Status', () => press('Enter')],
    ]
    try {
      for (const [name, field, leave] of exits) {
        await openField(field)
        await leave()
        expect(palette.snapshot(), name).toEqual({ kind: 'root', only: 'fields' })
        expect(barButton('Edit fields').getAttribute('aria-expanded'), name).toBe('true')
        expect(labels().filter((l) => actionLabels.includes(l!)), name).toEqual([])
      }
      expect(host.querySelectorAll('.rgp-chip')).toHaveLength(1)
    } finally {
      off()
    }
  })

  it('goes back to the More list from a step it opened, and to the whole list from a chord or a direct button', async () => {
    await click(barButton('More'))
    await click(optionRows().find((r) => rowLabel(r) === 'Rename titles')!)
    expect(palette.snapshot()).toEqual({ kind: 'rename' })
    await click(host.querySelector<HTMLElement>('.rgp-palette-back')!)
    expect(palette.snapshot()).toEqual({ kind: 'root', only: 'actions' })
    expect(barButton('More').getAttribute('aria-expanded')).toBe('true')

    // The e chord opens the whole list even over a narrowed one, and a field goes back to it.
    await click(barButton('Edit fields'))
    press('e', document.body)
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    await click(optionRows().find((r) => rowLabel(r) === 'Status')!)
    await click(host.querySelector<HTMLElement>('.rgp-palette-back')!)
    expect(palette.snapshot()).toEqual({ kind: 'root' })

    // Mark as opened straight from its button goes back to the whole list (U9).
    await click(barButton('Edit fields'))
    await click(barButton('Mark as'))
    await click(host.querySelector<HTMLElement>('.rgp-palette-back')!)
    expect(palette.snapshot()).toEqual({ kind: 'root' })

    // Closed and reopened from the input, no stale narrowing comes back.
    await click(barButton('Edit fields'))
    while (palette.snapshot()) press('Escape')
    await click(input())
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    await click(optionRows().find((r) => rowLabel(r) === 'Status')!)
    await click(host.querySelector<HTMLElement>('.rgp-palette-back')!)
    expect(palette.snapshot()).toEqual({ kind: 'root' })
  })

  it('filters by only in one shared place, and only while the query is empty', () => {
    const fields = project.fields as never
    expect(paletteRows(fields, '', [], 1, [], 'fields').every((r) => r.kind === 'field')).toBe(true)
    expect(paletteRows(fields, '', [], 1, [], 'actions').every((r) => r.kind === 'action')).toBe(true)
    expect(paletteRows(fields, '', [], 1, [], 'actions')).toHaveLength(ACTIONS.length)
    expect(paletteRows(fields, 'st', [], 1, [], 'actions')).toEqual(paletteRows(fields, 'st', [], 1, []))
    expect(paletteRows(fields, ' ', [], 1, [], 'fields').every((r) => r.kind === 'field')).toBe(true)
  })

  it.each(ACTIONS.map((a) => [a.kind, a.label] as const))(
    'reaches %s from the More list and from the typed search',
    async (kind, label) => {
      const expected = kind === 'create' ? null : { kind }
      await click(barButton('More'))
      const fromMore = optionRows().find((r) => rowLabel(r) === label)!
      expect(fromMore).toBeDefined()
      await click(fromMore)
      expect(palette.snapshot()).toEqual(expected)

      await act(async () => palette.set(null))
      await act(async () => input().focus())
      type(label)
      const fromSearch = optionRows().find((r) => rowLabel(r) === label)!
      expect(fromSearch).toBeDefined()
      await click(fromSearch)
      expect(palette.snapshot()).toEqual(expected)
    },
  )

  it('Clear selection empties the selection and puts focus on the box of the row ticked last', async () => {
    const boxes = document.createElement('div')
    boxes.innerHTML = [1, 2, 3]
      .map((n) => `<span class="rgp-cb" tabindex="0" data-rgp-key="${key(n)}"></span>`)
      .join('')
    document.body.append(boxes)
    try {
      await act(async () => selection.setMany([key(3), key(2)], true))
      await click(clearButton())
      expect(selection.snapshot().size).toBe(0)
      expect(document.activeElement).toBe(boxes.querySelector(`[data-rgp-key="${key(2)}"]`))
    } finally {
      boxes.remove()
    }
  })

  it('Clear selection with a step open closes the step quietly, says so and puts focus on the row box', async () => {
    const boxes = document.createElement('div')
    boxes.innerHTML = `<span class="rgp-cb" tabindex="0" data-rgp-key="${itemKey(project.items[0] as never)}"></span>`
    document.body.append(boxes)
    try {
      await click(barButton('Mark as'))
      expect(palette.snapshot()).toEqual({ kind: 'mark' })
      await click(clearButton())
      expect(palette.snapshot()).toBeNull()
      expect(selection.snapshot().size).toBe(0)
      expect(host.querySelector('.rgp-palette')).toBeNull()
      expect(host.querySelector('.rgp-bar')).toBeNull()
      expect(status()?.textContent).toBe('Selection cleared')
      expect(document.activeElement).toBe(boxes.firstElementChild)
    } finally {
      boxes.remove()
    }
  })

  it('Clear selection falls back to the first row box when the last ticked row is not mounted', async () => {
    const boxes = document.createElement('div')
    boxes.innerHTML = `<span class="rgp-cb" tabindex="0" data-rgp-key="${key(1)}"></span>`
    document.body.append(boxes)
    try {
      await act(async () => selection.setMany([key(9)], true))
      await click(clearButton())
      expect(selection.snapshot().size).toBe(0)
      expect(document.activeElement).toBe(boxes.firstElementChild)
    } finally {
      boxes.remove()
    }
  })

  it('announces the count in one status element that stays mounted, then says the selection was cleared', async () => {
    const live = status()!
    expect(live.textContent).toBe('1 selected')
    await act(async () => selection.setMany([key(2)], true))
    expect(live.textContent).toBe('2 selected')
    await act(async () => selection.clear())
    expect(host.querySelector('.rgp-bar')).toBeNull()
    expect(status()).toBe(live)
    expect(live.textContent).toBe('Selection cleared')
    await act(async () => selection.setMany([key(4)], true))
    expect(status()).toBe(live)
    expect(live.textContent).toBe('1 selected')
  })

  it('points aria-controls at the listbox only while one is on screen', async () => {
    expect(input().hasAttribute('aria-controls')).toBe(false)
    await act(async () => palette.set({ kind: 'root' }))
    expect(input().getAttribute('aria-controls')).toBe(PALETTE_ID)
    expect(document.getElementById(input().getAttribute('aria-controls')!)).not.toBeNull()
    for (const kind of ['rename', 'delete', 'export'] as const) {
      await act(async () => palette.set({ kind }))
      expect(input().hasAttribute('aria-controls'), kind).toBe(false)
    }
  })

  it('scrolls the highlighted option into view as the arrow keys move it', async () => {
    const proto = HTMLElement.prototype as { scrollIntoView?: unknown }
    const had = Object.prototype.hasOwnProperty.call(proto, 'scrollIntoView')
    const before = proto.scrollIntoView
    const spy = vi.fn()
    proto.scrollIntoView = spy
    try {
      await act(async () => palette.set({ kind: 'mark' }))
      spy.mockClear()
      press('ArrowDown')
      const row = optionRows()[1]
      expect(spy.mock.contexts).toContain(row)
      expect(spy).toHaveBeenCalledWith({ block: 'nearest' })
    } finally {
      if (had) proto.scrollIntoView = before
      else delete proto.scrollIntoView
    }
  })

  it('returns focus to the button that opened the step when Escape closes it', async () => {
    for (const name of ['Mark as', 'Edit fields', 'More', 'Rename']) {
      await click(barButton(name))
      expect(document.activeElement).not.toBe(barButton(name))
      while (palette.snapshot()) press('Escape', document.activeElement ?? input())
      expect(document.activeElement, name).toBe(barButton(name))
      expect(selection.snapshot().size).toBe(1)
    }
  })

  it('returns focus to the button after Apply queues the edit it opened', async () => {
    await click(barButton('Edit fields'))
    type('Status')
    press('Enter')
    press('Enter')
    expect(host.querySelectorAll('.rgp-chip')).toHaveLength(1)
    await click(barButton('Apply to 1 item'))
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(palette.snapshot()).toBeNull()
    expect(document.activeElement).toBe(barButton('Edit fields'))
  })

  it('leaves focus where it is when a press outside the bar closes the step', async () => {
    await click(barButton('Mark as'))
    expect(document.activeElement).toBe(input())
    await pressDown(document.body)
    expect(palette.snapshot()).toBeNull()
    expect(document.activeElement).toBe(input())
  })

  it('returns focus to a header button that opened the step, or to the input once that button is gone', async () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    try {
      opener.focus()
      await act(async () => palette.set({ kind: 'sprint' }))
      expect(document.activeElement).toBe(input())
      while (palette.snapshot()) press('Escape', document.activeElement ?? input())
      expect(document.activeElement).toBe(opener)

      opener.focus()
      await act(async () => palette.set({ kind: 'sprint' }))
      opener.remove()
      while (palette.snapshot()) press('Escape', document.activeElement ?? input())
      expect(document.activeElement).toBe(input())
      // Focus handed back to the input must not open the palette again.
      expect(palette.snapshot()).toBeNull()
      expect(host.querySelector('.rgp-palette')).toBeNull()
    } finally {
      opener.remove()
    }
  })

  it('hands focus to the input after a step with no opener writes, without opening the palette again', async () => {
    ;(document.activeElement as HTMLElement | null)?.blur()
    await act(async () => palette.set({ kind: 'mark' }))
    const pin = optionRows().find((r) => rowLabel(r) === 'Pin issues')!
    pin.focus()
    expect(document.activeElement).toBe(pin)
    await click(pin)
    expect(enqueue).toHaveBeenCalledTimes(1)
    expect(selection.snapshot().size).toBe(1)
    expect(document.activeElement).toBe(input())
    expect(palette.snapshot()).toBeNull()
    expect(host.querySelector('.rgp-palette')).toBeNull()
  })

  it('opens the palette on a click into the input that already has focus', async () => {
    await act(async () => input().focus())
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    press('Escape')
    expect(palette.snapshot()).toBeNull()
    expect(document.activeElement).toBe(input())
    await click(input())
    expect(palette.snapshot()).toEqual({ kind: 'root' })
  })

  it('publishes the bar height as --rgp-bar-h on the root element while the bar shows', async () => {
    const height = () => document.documentElement.style.getPropertyValue('--rgp-bar-h')
    const observed: Element[] = []
    let report = (_h: number) => {}
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: (entries: unknown[]) => void) {
          report = (h) => cb([{ borderBoxSize: [{ blockSize: h, inlineSize: 660 }] }])
        }
        observe(el: Element) {
          observed.push(el)
        }
        unobserve() {}
        disconnect() {}
      },
    )
    try {
      await act(async () => selection.clear())
      expect(height()).toBe('')
      await act(async () => selection.setMany([key(1)], true))
      expect(observed).toEqual([host.querySelector('.rgp-bar')])
      act(() => report(109))
      expect(height()).toBe('109px')
      await act(async () => selection.clear())
      expect(height()).toBe('')
      await act(async () => selection.setMany([key(1)], true))
      act(() => report(64))
      expect(height()).toBe('64px')
      act(() => root.unmount())
      expect(height()).toBe('')
    } finally {
      root = createRoot(host)
      vi.unstubAllGlobals()
      document.documentElement.style.removeProperty('--rgp-bar-h')
    }
  })

  it('scrolls only when the highlighted option changes, not on a re-render that keeps it', async () => {
    const proto = HTMLElement.prototype as { scrollIntoView?: unknown }
    const had = Object.prototype.hasOwnProperty.call(proto, 'scrollIntoView')
    const before = proto.scrollIntoView
    const spy = vi.fn()
    proto.scrollIntoView = spy
    try {
      await act(async () => palette.set({ kind: 'mark' }))
      press('ArrowDown')
      expect(spy.mock.contexts.at(-1)).toBe(optionRows()[1])
      spy.mockClear()
      await act(async () => selection.setMany([key(2)], true))
      expect(host.querySelector('.rgp-bar-count')?.textContent).toBe('2 selected')
      expect(spy).not.toHaveBeenCalled()
      press('ArrowDown')
      expect(spy.mock.contexts).toEqual([optionRows()[2]])
    } finally {
      if (had) proto.scrollIntoView = before
      else delete proto.scrollIntoView
    }
  })

  it('reports the search field expanded only while its listbox is on screen', async () => {
    const bar = () => host.querySelector<HTMLInputElement>('.rgp-bar-input')!
    expect(bar().getAttribute('aria-expanded')).toBe('false')
    await act(async () => palette.set({ kind: 'root' }))
    expect(bar().getAttribute('aria-expanded')).toBe('true')
    await act(async () => palette.set({ kind: 'mark' }))
    expect(bar().getAttribute('aria-expanded')).toBe('true')
    for (const kind of ['rename', 'delete', 'export'] as const) {
      await act(async () => palette.set({ kind }))
      expect(bar().getAttribute('aria-expanded'), kind).toBe('false')
    }
    while (palette.snapshot()) press('Escape', bar())
    expect(bar().getAttribute('aria-expanded')).toBe('false')
  })

  it('disables Edit fields, Mark as and Rename with nothing selected, and keeps More for New issue', async () => {
    const names = ['Edit fields', 'Mark as', 'Rename', 'More']
    expect(names.map((b) => barButton(b).disabled)).toEqual([false, false, false, false])
    await act(async () => selection.clear())
    await act(async () => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }),
      )
    })
    expect(palette.snapshot()).toEqual({ kind: 'root' })
    expect(names.map((b) => barButton(b).disabled)).toEqual([true, true, true, false])
    await click(barButton('More'))
    expect(labels()).toContain('New issue')
  })

  it('disables Clear selection with nothing selected, and enables it again once a row is ticked', async () => {
    const boxes = document.createElement('div')
    boxes.innerHTML = `<span class="rgp-cb" tabindex="0" data-rgp-key="${key(2)}"></span>`
    document.body.append(boxes)
    try {
      await act(async () => selection.clear())
      await act(async () => {
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }),
        )
      })
      expect(palette.snapshot()).toEqual({ kind: 'root' })
      expect(clearButton().disabled).toBe(true)
      await act(async () => selection.setMany([key(2)], true))
      expect(clearButton().disabled).toBe(false)
      await click(clearButton())
      expect(selection.snapshot().size).toBe(0)
      expect(document.activeElement).toBe(boxes.firstElementChild)
    } finally {
      boxes.remove()
    }
  })

  it('skips an opener that has become disabled when its step closes, so focus does not fall to the page', async () => {
    const boxes = document.createElement('div')
    boxes.innerHTML = `<span class="rgp-cb" tabindex="0" data-rgp-key="${key(9)}"></span>`
    document.body.append(boxes)
    try {
      await click(barButton('Mark as'))
      expect(palette.snapshot()).toEqual({ kind: 'mark' })
      await act(async () => selection.clear())
      expect(barButton('Mark as').disabled).toBe(true)
      const input = host.querySelector<HTMLInputElement>('.rgp-bar-input')!
      await act(async () => input.focus())
      while (palette.snapshot()) press('Escape', input)
      expect(host.querySelector('.rgp-bar')).toBeNull()
      expect(document.activeElement).not.toBe(document.body)
      expect(document.activeElement).toBe(boxes.firstElementChild)
    } finally {
      boxes.remove()
    }
  })

  it('puts focus on the box of the row ticked last when a Mark write drops the selection', async () => {
    const ticked = [key(9), itemKey(project.items[0] as never)]
    const boxes = document.createElement('div')
    boxes.innerHTML = ticked
      .map((k) => `<span class="rgp-cb" tabindex="0" data-rgp-key="${k}"></span>`)
      .join('')
    document.body.append(boxes)
    try {
      // Two rows, ticked in this order: the second one is the row ticked last.
      await act(async () => selection.clear())
      for (const k of ticked) await act(async () => selection.setMany([k], true))
      expect([...selection.snapshot()]).toEqual(ticked)
      await click(barButton('Mark as'))
      await click(optionRows().find((r) => rowLabel(r)?.startsWith('Close'))!)
      expect(enqueue).toHaveBeenCalledTimes(1)
      expect(selection.snapshot().size).toBe(0)
      expect(host.querySelector('.rgp-bar')).toBeNull()
      expect(document.activeElement).toBe(boxes.lastElementChild)
    } finally {
      boxes.remove()
    }
  })
})
