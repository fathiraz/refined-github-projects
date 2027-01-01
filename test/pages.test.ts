import { readFileSync } from 'node:fs'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeBrowser } from 'wxt/testing/fake-browser'

/** The React roots the pages created in this test, so cleanup can unmount them. */
const roots = vi.hoisted((): Root[] => [])
// Each page renders into a root it creates itself at import; keep them to unmount.
vi.mock('react-dom/client', async (original) => {
  const real = await original<typeof import('react-dom/client')>()
  return {
    ...real,
    createRoot: (...args: Parameters<typeof real.createRoot>) => {
      const root = real.createRoot(...args)
      roots.push(root)
      return root
    },
  }
})
// The token field is Primer's own TextInput, so FormControl's label-to-input link (`for`/`id`) is
// the real one and a test can assert it. Its reveal button is Primer's too, named through a
// Tooltip (`aria-labelledby`), the way a screen reader hears it.
vi.mock('@primer/react', async () => {
  const { primerStub, realTextInput } = await import('./primer-stub')
  return { ...primerStub, TextInput: realTextInput }
})
// The real provider pulls in Primer's CSS, which vitest cannot load. This keeps the one thing the
// pages decide: the colour mode they hand it, shown as the attribute the real provider sets.
vi.mock('@primer/react/next', async () => {
  const { createElement } = await import('react')
  return {
    ThemeProvider: ({ colorMode, children }: { colorMode: string; children: React.ReactNode }) =>
      createElement('div', { 'data-color-mode': colorMode }, children),
  }
})
const send = vi.hoisted(() => vi.fn())
vi.mock('@/lib/messages', async (original) => ({
  ...(await original<typeof import('@/lib/messages')>()),
  sendMessage: send,
}))

import { PAT_URL } from '@/lib/scopes'
import { singleKeyShortcutsStorage } from '@/lib/storage'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A placeholder, never a real credential.
const TOKEN = 'ghp_EXAMPLE0000'
const CONNECTED = { login: 'example-user', scopes: ['repo'], checkedAt: 1 }

let openOptionsPage: ReturnType<typeof vi.fn>

/** Mounts a page the way the browser does: its module renders into #root when imported. */
async function mount(page: 'popup' | 'options', status: unknown) {
  send.mockImplementation(async (name: string) => (name === 'getTokenStatus' ? status : undefined))
  vi.resetModules()
  await unmountPages()
  const root = document.createElement('div')
  root.id = 'root'
  document.body.append(root)
  await act(async () => {
    await import(page === 'popup' ? '@/entries/popup/main' : '@/entries/options/main')
  })
  await act(async () => new Promise((r) => setTimeout(r, 0)))
  return root
}

// The first import of a page transforms its whole module graph, which is the slow part (about 1.3 s
// here, over vitest's 5 s test timeout on a loaded machine). Pay it once, in a hook with its own
// budget, so no test's time depends on it: later mounts re-evaluate the transformed modules.
beforeAll(async () => {
  fakeBrowser.runtime.getManifest = (() => ({ version: '0.0.0' })) as never
  await mount('popup', null)
  await mount('options', null)
  await unmountPages()
}, 20_000)

beforeEach(() => {
  send.mockReset()
  openOptionsPage = vi.fn(async () => {})
  fakeBrowser.runtime.openOptionsPage = openOptionsPage as never
  fakeBrowser.runtime.getManifest = (() => ({ version: '9.9.9' })) as never
})

async function unmountPages() {
  await act(async () => roots.splice(0).forEach((r) => r.unmount()))
  document.getElementById('root')?.remove()
}

afterEach(async () => {
  await unmountPages()
  expect(document.getElementById('root')).toBeNull()
})

const type = (input: HTMLInputElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
/** A button's name as the browser computes it: the text of the element `aria-labelledby` points at. */
const named = (root: ParentNode, name: string) =>
  [...root.querySelectorAll('button')].filter(
    (b) => document.getElementById(b.getAttribute('aria-labelledby') ?? '')?.textContent === name,
  )
const click = (el: Element) => act(async () => (el as HTMLElement).click())
const button = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === text)!

describe('the popup', () => {
  it('shows the name, the manifest version and the tagline in the header, and the open-a-table line with the select-all and clear keycaps in the footer', async () => {
    const root = await mount('popup', null)
    expect(root.querySelector('.rgp-popup-title')?.textContent).toBe('Refined GitHub Projects')
    expect(root.querySelector('.rgp-popup-version')?.textContent).toBe('v9.9.9')
    expect(root.querySelector('.rgp-popup-tagline')?.textContent).toBe(
      'Change many project items at once.',
    )
    const footer = root.querySelector('.rgp-popup-footer')!
    expect(footer.textContent).toContain('Open a GitHub Projects table to start.')
    expect([...footer.querySelectorAll('kbd')].map((k) => k.textContent)).toEqual([
      'Ctrl+A',
      '⌘A',
      'Esc',
    ])
    expect(footer.querySelector('.rgp-popup-keys')?.textContent).toBe(
      'Ctrl+A or ⌘A selects all · Esc clears',
    )
  })

  it('toggles the typed token between hidden and shown with the eye button, keeping what was typed', async () => {
    const root = await mount('popup', null)
    const field = () => root.querySelector('input')!
    await type(field(), TOKEN)
    expect(field().type).toBe('password')

    await click(named(root, 'Show token')[0])
    expect(field().type).toBe('text')
    expect(field().value).toBe(TOKEN)

    await click(named(root, 'Hide token')[0])
    expect(field().type).toBe('password')
    expect(field().value).toBe(TOKEN)
  })

  it('links "Create a token on GitHub" to the GitHub new-token page prefilled with the project, read:org and repo scopes and the extension name', async () => {
    const root = await mount('popup', null)
    const link = [...root.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Create a token on GitHub'),
    )!
    expect(link.textContent).toBe('Create a token on GitHub')
    expect(link.getAttribute('href')).toBe(PAT_URL)
    const url = new URL(link.getAttribute('href')!)
    expect(`${url.origin}${url.pathname}`).toBe('https://github.com/settings/tokens/new')
    expect(url.searchParams.get('scopes')?.split(',').sort()).toEqual([
      'project',
      'read:org',
      'repo',
    ])
    expect(url.searchParams.get('description')).toBe('Refined GitHub Projects')
  })

  it('opens the setup page from Open full setup, both before a token is saved and once connected', async () => {
    let root = await mount('popup', null)
    await click(button(root, 'Open full setup'))
    expect(openOptionsPage).toHaveBeenCalledTimes(1)

    root = await mount('popup', CONNECTED)
    await click(button(root, 'Open full setup'))
    expect(openOptionsPage).toHaveBeenCalledTimes(2)
  })

  it('shows a stored token whose meta was never saved (a v1.5.0 upgrade) as Connected, with no token field and no stub buttons', async () => {
    const root = await mount('popup', { login: '', scopes: null, checkedAt: 0 })
    expect(root.querySelector('[role="status"]')?.textContent).toBe('Connected')
    expect(root.querySelector('input')).toBeNull()
    expect(button(root, 'Change token')).toBeDefined()
    for (const gone of ['Replay tour', 'Show me the demo', 'Not sure what it does?'])
      expect(root.textContent).not.toContain(gone)
  })

  it('has no demo card or demo button before a token is saved either', async () => {
    const root = await mount('popup', null)
    for (const gone of ['Replay tour', 'Show me the demo', 'Not sure what it does?'])
      expect(root.textContent).not.toContain(gone)
  })
})

describe('the setup page', () => {
  it('lists the permissions once, in the panel, and draws no second scope chip row', async () => {
    const root = await mount('options', { ...CONNECTED, scopes: ['repo', 'project'] })
    expect(root.querySelector('.rgp-scope-chips')).toBeNull()
    const panel = root.querySelector('.rgp-setup-scopes-panel')!
    expect(panel.querySelector('.rgp-setup-scopes-title')?.textContent).toBe(
      'Permissions the token needs',
    )
    const rows = [...panel.querySelectorAll('.rgp-setup-scope-row')].map((r) => r.textContent ?? '')
    expect(rows).toHaveLength(3)
    for (const [i, [scope, state]] of [
      ['project', 'Granted'],
      ['read:org', 'Missing'],
      ['repo', 'Granted'],
    ].entries()) {
      expect(rows[i]).toContain(scope)
      expect(rows[i]).toContain(state)
    }
    expect(root.textContent).not.toContain('Required scopes')
  })

  it('names the missing permissions under the panel, with the link to create a token, for a classic token that lacks some', async () => {
    const root = await mount('options', { ...CONNECTED, scopes: ['repo'] })
    const panel = root.querySelector('.rgp-setup-scopes-panel')!
    const warning = panel.querySelector('.rgp-scope-chips-warning')!
    expect(warning.textContent).toContain("Some features won't work without project, read:org.")
    expect(warning.querySelector('code')?.textContent).toBe('project, read:org')
    const link = warning.querySelector('a')!
    expect(link.href).toBe(PAT_URL)
    expect(link.textContent).toBe('Create a token with these permissions')
  })

  it('shows no missing-permission warning on the setup page when all three are granted or the token is fine-grained', async () => {
    for (const scopes of [['repo', 'project', 'read:org'], null]) {
      const root = await mount('options', { ...CONNECTED, scopes })
      expect(root.querySelector('.rgp-scope-chips-warning'), String(scopes)).toBeNull()
      expect(root.textContent, String(scopes)).not.toContain("won't work without")
    }
  })

  it('opens as its own tab, with the hero, a four-point checklist and the token card', async () => {
    const html = readFileSync('src/entries/options/index.html', 'utf8')
    expect(html).toContain('<meta name="manifest.open_in_tab" content="true" />')

    const root = await mount('options', null)
    expect(root.querySelector('.rgp-setup-hero-title')?.textContent).toBe('Refined GitHub Projects')
    expect(root.querySelectorAll('.rgp-setup-checklist li')).toHaveLength(4)
    expect(root.querySelector('.rgp-setup-hero-subtitle')?.textContent).toBe(
      'Set up once. Then it just works.',
    )
    expect(root.querySelector('.rgp-setup-hero-desc')).not.toBeNull()
    expect(root.textContent).not.toContain('Save once and all features')
    expect(root.querySelectorAll('.rgp-setup-checklist li')[3]?.textContent).toBe(
      'Ctrl+A or ⌘A selects all · Esc clears',
    )
    expect(root.querySelector('.rgp-setup-token-title')?.textContent).toBe(
      'Connect your GitHub token',
    )
    expect(root.querySelector('.rgp-setup-token-card input')).not.toBeNull()
    for (const gone of ['Run the demo', 'See it work first'])
      expect(root.textContent).not.toContain(gone)
  })

  it('shows the Single-key shortcuts switch defaulted on and persists toggling it off across reloads', async () => {
    await singleKeyShortcutsStorage.removeValue()
    let root = await mount('options', null)
    const section = root.querySelector('.rgp-setup-prefs')!
    expect(section.textContent).toContain('Single-key shortcuts')
    const toggle = section.querySelector<HTMLButtonElement>('[role="switch"], button[aria-pressed]')!
    expect(toggle.getAttribute('aria-pressed') ?? toggle.getAttribute('aria-checked')).toBe('true')

    await click(toggle)
    expect(await singleKeyShortcutsStorage.getValue()).toBe(false)

    root = await mount('options', null)
    const reloaded = root.querySelector('.rgp-setup-prefs [role="switch"], .rgp-setup-prefs button[aria-pressed]')!
    expect(reloaded.getAttribute('aria-pressed') ?? reloaded.getAttribute('aria-checked')).toBe('false')
  })
})

const field = (root: HTMLElement) => {
  const label = [...root.querySelectorAll('label')].find(
    (l) => l.textContent === 'Personal access token',
  )!
  return { label, input: root.querySelector<HTMLInputElement>('input')! }
}

describe('the popup and the setup page', () => {
  it('render the same token form: one labelled password field and the one button "Save token"', async () => {
    for (const page of ['popup', 'options'] as const) {
      const root = await mount(page, null)
      const { label, input } = field(root)
      expect(label, page).toBeDefined()
      expect(input.id, page).not.toBe('')
      expect(label.htmlFor, page).toBe(input.id)
      expect([...input.labels!], page).toContain(label)
      expect(input?.type, page).toBe('password')
      expect(input?.getAttribute('placeholder'), page).toBe('ghp_xxxxxxxxxxxxxxxxxxxx')
      expect(named(root, 'Show token'), page).toHaveLength(1)
      const saves = [...root.querySelectorAll('button')].filter((b) =>
        /save/i.test(b.textContent ?? ''),
      )
      expect(
        saves.map((b) => b.textContent),
        page,
      ).toEqual(['Save token'])
      expect(saves[0].disabled, page).toBe(true)
      await type(input, TOKEN)
      expect(saves[0].disabled, page).toBe(false)
      const link = [...root.querySelectorAll('a')].find((a) => a.href === PAT_URL)
      expect(link?.textContent, page).toBe('Create a token on GitHub')
      expect(root.textContent, page).not.toContain('Validate and save')
    }
  })

  it('save the typed token from the same button', async () => {
    for (const page of ['popup', 'options'] as const) {
      const root = await mount(page, null)
      await type(field(root).input, TOKEN)
      send.mockClear()
      await click(button(root, 'Save token'))
      expect(send, page).toHaveBeenCalledWith('validateToken', { token: TOKEN })
    }
  })

  it('show a connected token the same way: the account row with an Active label, and the footer with Disconnect', async () => {
    for (const page of ['popup', 'options'] as const) {
      const root = await mount(page, CONNECTED)
      expect(root.querySelector('.rgp-acct')?.textContent, page).toContain('@example-user')
      expect(root.querySelector('.rgp-acct [data-variant="success"]')?.textContent, page).toBe(
        'Active',
      )
      const footer = root.querySelector('.rgp-acct-footer')!
      expect(footer.textContent, page).toContain('Stored in this browser only')
      await click(button(footer as HTMLElement, 'Disconnect'))
      expect(button(root, 'Stay connected'), page).toBeDefined()
      expect(root.textContent, page).not.toContain('Keep it')
    }
  })

  it('name a token saved before the account was ever checked (a v1.5.0 upgrade) plainly: no bare "@", no guessed token kind, no "Disconnect @?"', async () => {
    for (const page of ['popup', 'options'] as const) {
      const root = await mount(page, { login: '', scopes: null, checkedAt: 0 })
      expect(root.querySelector('.rgp-acct-name')?.textContent, page).toBe('Token saved')
      expect(root.querySelector('.rgp-acct-meta')?.textContent, page).toBe(
        'Account not checked yet',
      )
      expect(root.querySelector('.rgp-acct-avatar')?.textContent, page).toBe('?')
      await click(button(root.querySelector('.rgp-acct-footer') as HTMLElement, 'Disconnect'))
      expect(root.querySelector('.rgp-confirm-title')?.textContent, page).toBe(
        'Disconnect this token?',
      )
    }
  })

  it('leave "checked …" out of the account row when the token has no check time, and keep it when it has one', async () => {
    for (const page of ['popup', 'options'] as const) {
      for (const [info, kind] of [
        [{ login: 'example-user', scopes: null, checkedAt: 0 }, 'Fine-grained token'],
        [{ login: 'example-user', scopes: ['repo'], checkedAt: 0 }, 'Classic token'],
      ] as const) {
        const root = await mount(page, info)
        const meta = root.querySelector('.rgp-acct-meta')!
        expect(meta.textContent, `${page} ${kind}`).toBe(kind)
      }
      const root = await mount(page, {
        ...CONNECTED,
        scopes: null,
        checkedAt: Date.now() - 120_000,
      })
      expect(root.querySelector('.rgp-acct-meta')?.textContent, page).toBe(
        'Fine-grained token · checked 2m ago',
      )
    }
  })

  it('turn off spell check and autofill on the token field, revealed or not', async () => {
    for (const page of ['popup', 'options'] as const) {
      const root = await mount(page, null)
      const { input } = field(root)
      expect(input.getAttribute('spellcheck'), page).toBe('false')
      expect(input.getAttribute('autocomplete'), page).toBe('off')
      await click(named(root, 'Show token')[0])
      expect(field(root).input.type, page).toBe('text')
      expect(field(root).input.getAttribute('spellcheck'), page).toBe('false')
      expect(field(root).input.getAttribute('autocomplete'), page).toBe('off')
    }
  })

  it('put the status title under the page heading: h2 on the popup, h3 on the setup page', async () => {
    for (const [page, tag] of [
      ['popup', 'H2'],
      ['options', 'H3'],
    ] as const) {
      const root = await mount(page, CONNECTED)
      const title = root.querySelector('[role="status"] section h2, [role="status"] section h3')
      expect(title?.tagName, page).toBe(tag)
      expect(title?.textContent, page).toBe('Connected as @example-user')
    }
  })

  it('hand the theme provider the system colour mode', async () => {
    for (const page of ['popup', 'options'] as const) {
      const root = await mount(page, null)
      expect(root.querySelector('[data-color-mode]')?.getAttribute('data-color-mode')).toBe('auto')
    }
  })
})
