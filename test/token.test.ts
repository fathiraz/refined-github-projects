import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@primer/react', async () => (await import('./primer-stub')).primerStub)

import type { PopupKind } from '@/lib/popup-state'
import { ScopeChips, StatusCallout } from '@/ui/token'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | undefined
let host: HTMLElement

function render(node: React.ReactElement) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(node))
}

afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
})

describe('the status callout', () => {
  it.each([
    ['cold', 'info'],
    ['inflight', 'info'],
    ['confirm', 'warning'],
    ['rejected', 'critical'],
    ['connected', 'success'],
  ] as [PopupKind, string][])(
    'renders %s as one %s Banner, titled with the status text, inside a status region',
    (kind, variant) => {
      render(createElement(StatusCallout, { kind, login: 'example-user', error: 'Bad credentials' }))
      const status = host.querySelector('[role="status"]')!
      const banners = status.querySelectorAll('section')
      expect(banners).toHaveLength(1)
      expect(host.querySelectorAll('section')).toHaveLength(1)
      expect(banners[0].getAttribute('data-variant')).toBe(variant)
      expect(banners[0].querySelector('h2')?.textContent).toBe(status.textContent)
    },
  )

  it('renders nothing while loading, so there is no empty region', () => {
    render(createElement(StatusCallout, { kind: 'loading' }))
    expect(host.innerHTML).toBe('')
  })
})

describe('the scope chips', () => {
  const chips = () =>
    [...host.querySelectorAll<HTMLElement>('.rgp-scope-chips [data-variant]')].map((c) => ({
      text: c.textContent,
      variant: c.getAttribute('data-variant'),
      icon: c.querySelector('svg') !== null,
      hidden: c.querySelector('[data-visually-hidden]')?.textContent,
    }))

  it('say Granted, Missing or Not checked yet in words as well as colour, each with an icon', () => {
    render(createElement(ScopeChips, { scopes: ['repo', 'project'] }))
    expect(chips().map((c) => [c.variant, c.hidden, c.icon])).toEqual([
      ['success', expect.stringContaining('Granted'), true],
      ['danger', expect.stringContaining('Missing'), true],
      ['success', expect.stringContaining('Granted'), true],
    ])
    expect(chips().map((c) => c.text)).toEqual([
      expect.stringContaining('project'),
      expect.stringContaining('read:org'),
      expect.stringContaining('repo'),
    ])
  })

  it('say Not checked yet for a fine-grained token, whose scopes GitHub never reports', () => {
    render(createElement(ScopeChips, { scopes: null }))
    expect(chips().map((c) => [c.variant, c.hidden, c.icon])).toEqual(
      Array(3).fill(['secondary', expect.stringContaining('Not checked yet'), true]),
    )
  })

  it('warn in plain words, with a link that says where it goes, only when a scope is missing', () => {
    render(createElement(ScopeChips, { scopes: ['repo'] }))
    const warning = host.querySelector('.rgp-scope-chips-warning')!
    expect(warning.textContent).toBe(
      "Organization projects won't load without project, read:org. Create a token with these permissions",
    )
    expect(warning.querySelector('a')?.textContent).toBe('Create a token with these permissions')
    act(() => root!.unmount())
    host.remove()
    render(createElement(ScopeChips, { scopes: ['project', 'read:org', 'repo'] }))
    expect(host.querySelector('.rgp-scope-chips-warning')).toBeNull()
  })
})
