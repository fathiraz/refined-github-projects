import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { chordFor, type KeyboardEventLike } from '@/lib/chords'
import type { Step } from '@/lib/command-bar'
import { PAT_URL, REQUIRED_SCOPES } from '@/lib/scopes'

/**
 * The docs are claims about the code, so they are tested like code: every image and local link
 * resolves, every command is a real script, nothing advertises a cut feature or a v1 behaviour,
 * and PRIVACY.md says only what the source does. One test per parity row of the docs.
 */

const text = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')
const README = text('README.md')
const CONTRIBUTING = text('CONTRIBUTING.md')
const PRIVACY = text('PRIVACY.md')
const INDEX = text('docs/index.html').replaceAll('&amp;', '&')

const CHROME_STORE =
  'https://chromewebstore.google.com/detail/refined-github-projects/ljkfilkmedkcpckabpeeiacjefhnlplg'
const FIREFOX_ADDONS = 'https://addons.mozilla.org/en-US/firefox/addon/refined-github-projects/'
const RELEASES = 'https://github.com/fathiraz/refined-github-projects/releases'

const WHY_NOT_GH = `### Why not just \`gh\` or an AI agent?

\`gh\` and the GitHub API can do every write this extension does, and an AI agent can drive them for you.
Use them for automation: scheduled sprint rollovers, cross-project changes, scripts you keep in a repo.

Use Refined GitHub Projects for hands-on work in the table you are looking at:

- **Select by sight.** Tick rows or whole groups in your current filtered, grouped view. No query, no item ids.
- **See it before it happens.** Every change shows what it will write and to how many items. Delete and transfer act only on the items you reviewed.
- **Safe by default.** One write at a time, and it waits out GitHub's \`Retry-After\`. Cancel stops it; Retry re-sends only what failed.
- **Fast and free.** A few keystrokes. No prompt, no terminal, no AI tokens.
- **Private.** Your token stays in the extension. Your board never goes to an AI provider or a server.`

/** What v1 said and v2 does not do. Each hit is judged in context, so a word v2 really uses
 *  ("group", "Sprint") is not on this list. */
const V1_ONLY: readonly [RegExp, string][] = [
  [/widget/i, 'Sprint is a button in the header actions row, not a widget'],
  [/group[- ]header|task completion|task counter/i, 'sprint group-header counters were cut'],
  [/shadow\s*(?:dom|root)|csui/i, 'the injected UI is light DOM'],
  [/pnpm|react 18/i, 'v2 builds with bun and runs React 19'],
  [/\b1\s?s\b|1 second|sleep\(1000\)|1000\s?ms/i, 'writes are 500 ms apart'],
  [/admin/i, 'delete makes no claim about admin rights'],
  [/safari|\barc\b|\bzen\b/i, 'only Chrome, Edge and Firefox are tested'],
  [/\btour\b|\bdebug\b|\bdrag|milestone|markdown preview|\bundo\b|dry[- ]run/i, 'cut features'],
  [/wizard/i, 'v2 edits in the palette, not a wizard'],
  [
    /every loaded row/i,
    'pull requests and drafts get no checkbox, so select-all covers issue rows',
  ],
  [
    /never leaves your machine/i,
    'the token is stored on the device and sent only to api.github.com',
  ],
]

/** Local files a document points at through src, href or a Markdown link that do not exist. */
function missingTargets(path: string): string[] {
  const doc = text(path).replaceAll('&amp;', '&')
  const base = dirname(resolve(process.cwd(), path))
  return [...doc.matchAll(/\b(?:src|href)="([^"]+)"/g), ...doc.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((ref) => !/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(ref))
    .map((ref) => ref.split(/[#?]/)[0])
    .filter((ref) => ref && !existsSync(resolve(base, ref)))
}

const scripts = Object.keys(JSON.parse(text('package.json')).scripts as Record<string, string>)

/** Every `bun run <name>` a document tells the reader to type. */
const bunScripts = (doc: string) => [...doc.matchAll(/bun run ([\w:-]+)/g)].map((m) => m[1])

const sourceFiles = (readdirSync(resolve(process.cwd(), 'src'), { recursive: true }) as string[])
  .map(String)
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => ({ file: `src/${f}`, code: text(`src/${f}`) }))

describe('docs', () => {
  it('the README installs from both stores, names the three token scopes and shows the bun commands', () => {
    const order = [
      'docs/images/bar-palette.png',
      '## Features',
      '## Keyboard shortcuts',
      '### Why not just `gh` or an AI agent?',
      '## Install',
      '## Architecture',
      '## Development',
    ].map((marker) => README.indexOf(marker))
    expect(order.every((at) => at >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)

    for (const img of ['bar-palette.png', 'field-preview.png', 'queue-card.png']) {
      expect(README).toContain(`docs/images/${img}`)
    }
    for (const badge of ['chrome-webstore.png', 'firefox-addon.svg']) {
      expect(README.slice(README.indexOf('## Install'))).toContain(`docs/images/${badge}`)
    }
    expect(missingTargets('README.md')).toEqual([])
    expect(README).not.toContain('src/assets/images')

    expect(README).toContain(CHROME_STORE)
    expect(README).toContain(FIREFOX_ADDONS)
    expect(README).toContain(RELEASES)
    for (const { scope } of REQUIRED_SCOPES) expect(README).toContain(`\`${scope}\``)
    expect(README).toContain(PAT_URL)

    for (const cmd of [
      'bun install',
      'bun run dev',
      'bun run test',
      'bun run build:chrome',
      'bun run build:firefox',
      'bun run build:edge',
    ]) {
      expect(README).toContain(cmd)
    }
    expect(bunScripts(README).filter((s) => !scripts.includes(s))).toEqual([])

    expect(README).toContain(WHY_NOT_GH)
    expect(README).toContain('⚡ 90% built with multiple AI agents. By fathiraz.')
    expect(README).toContain('img.shields.io/github/v/release/fathiraz/refined-github-projects')
    expect(README).toMatch(/img\.shields\.io\/badge\/[^"]*bun/i)
    expect(README).toMatch(/<!-- COVERAGE_BADGE_START -->.*<!-- COVERAGE_BADGE_END -->/s)
  })

  it('the docs claim no cut feature and no v1 behaviour, and the README states the v2 architecture', () => {
    const docs = { 'README.md': README, 'CONTRIBUTING.md': CONTRIBUTING, 'docs/index.html': INDEX }
    for (const [name, doc] of Object.entries(docs)) {
      for (const [pattern, why] of V1_ONLY) {
        expect(doc.match(pattern)?.[0], `${name} matches ${pattern}: ${why}`).toBeUndefined()
      }
    }

    const architecture = README.slice(
      README.indexOf('## Architecture'),
      README.indexOf('## Development'),
    )
    // One distinctive phrase per bullet, so deleting a bullet (or its claim) fails the test.
    for (const phrase of [
      'The background owns the token and every request.',
      'The content script never calls GitHub.',
      'is the only call to GitHub',
      '**Light DOM.**',
      'One write at a time, 500 ms apart.',
      '`enqueueWrites`',
      "pauses it for GitHub's `Retry-After`",
      'a request that hangs for 30 seconds fails that item instead of freezing the queue',
      'After Cancel, nothing more is sent.',
      '**No telemetry.**',
      'no server of ours',
    ]) {
      expect(architecture, phrase).toContain(phrase)
    }
    expect(architecture).toContain('api.github.com')

    // Select and select-all claim issue rows only, and name the bar's real escape hatch.
    expect(README).toContain('every loaded issue row')
    expect(README).toContain('Select all N in this project')
    expect(text('src/ui/selection-bar.tsx')).toContain('in this project')
  })

  it('the README shortcut table matches what chordFor does', () => {
    const section = README.slice(
      README.indexOf('## Keyboard shortcuts'),
      README.indexOf('## Where it fits'),
    )
    expect(section).toContain('`⌘⇧⌫` and `⌘⇧V` also do nothing inside a text field')
    expect(section).toContain('`⌘A` is not taken there')
    expect(section).toContain('while the token nudge is showing')
    // The chord listener is off until a token is usable.
    expect(text('src/ui/selection-bar.tsx')).toContain("if (gate !== 'ok') return")

    const actions: [RegExp, Step['kind'] | null][] = [
      [/^(?:Select|Close)/, null],
      [/palette|field list/i, 'root'],
      [/Mark/, 'mark'],
      [/Lock/, 'lock'],
      [/Rename/, 'rename'],
      [/Reorder/, 'reorder'],
      [/Random assign/, 'assign'],
      [/Transfer/, 'transfer'],
      [/Deep duplicate/, 'duplicate'],
      [/Export/, 'export'],
      [/Delete/, 'delete'],
    ]
    const ev = (token: string): KeyboardEventLike => {
      const raw = token.replace(/[⌘⇧]/g, '')
      const key = raw === '⌫' ? 'Backspace' : raw.length === 1 ? raw.toLowerCase() : raw
      return {
        key,
        metaKey: token.includes('⌘'),
        ctrlKey: false,
        shiftKey: token.includes('⇧'),
        altKey: false,
        inInput: false,
      }
    }
    const kindOf = (e: KeyboardEventLike, count: number) => chordFor(e, count)?.kind ?? null

    const rows = section
      .split('\n')
      .filter((line) => line.startsWith('| `'))
      .map((line) =>
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim()),
      )
    expect(rows.length).toBeGreaterThanOrEqual(12)

    for (const [keys, action] of rows) {
      const match = actions.find(([re]) => re.test(action))
      expect(match, `no step for "${action}"`).toBeDefined()
      const kind = match![1]
      // A single item is what Deep duplicate takes; every other row is checked at three.
      const count = kind === 'duplicate' ? 1 : 3
      for (const [, token] of keys.matchAll(/`([^`]+)`/g)) {
        const e = ev(token)
        const at = `${token} (${action})`
        expect(kindOf(e, count), at).toBe(kind)
        if (kind === null) continue
        if (e.metaKey) {
          expect(kindOf({ ...e, metaKey: false, ctrlKey: true }, count), `Ctrl ${at}`).toBe(kind)
        }
        if (e.shiftKey) {
          expect(kindOf(e, 0), `${at} with nothing selected`).toBeNull()
          // Combos fire from the bar's own input, except two that are text-editing keys.
          const typing = kindOf({ ...e, inInput: true }, count)
          expect(typing, `${at} in a text field`).toBe(['⌘⇧⌫', '⌘⇧V'].includes(token) ? null : kind)
        } else if (e.metaKey) {
          expect(kindOf(e, 0), `${at} with nothing selected`).toBe(kind)
        } else {
          expect(kindOf(e, 0), `${at} with nothing selected`).toBeNull()
          expect(kindOf({ ...e, shiftKey: true }, count), `${at} with Shift`).toBeNull()
          expect(kindOf({ ...e, altKey: true }, count), `${at} with Alt`).toBeNull()
          expect(kindOf({ ...e, inInput: true }, count), `${at} in a text field`).toBeNull()
        }
      }
    }

    // The one key that means two things depends on how many items are selected.
    const d = ev('D')
    expect(kindOf(d, 1)).toBe('duplicate')
    expect(kindOf(d, 2)).toBe('delete')
    expect(kindOf(ev('⌘⇧D'), 2)).toBeNull()
  })

  it('CONTRIBUTING gives the bun commands, the source layout, enqueueWrites pacing and the parity steps', () => {
    for (const cmd of ['bun install', 'bun run dev', 'bun run test', 'bun run typecheck']) {
      expect(CONTRIBUTING).toContain(cmd)
    }
    expect(CONTRIBUTING).toMatch(/bun run build:(?:chrome|firefox|edge)/)
    expect(bunScripts(CONTRIBUTING).filter((s) => !scripts.includes(s))).toEqual([])
    expect(CONTRIBUTING).not.toMatch(/pnpm|sleep\(1000\)|lib\/queue\.ts|entrypoints\//)

    for (const dir of ['src/lib', 'src/ui', 'src/entries']) {
      expect(CONTRIBUTING).toContain(dir)
      expect(existsSync(resolve(process.cwd(), dir))).toBe(true)
    }

    expect(CONTRIBUTING).toContain('enqueueWrites')
    expect(CONTRIBUTING).toContain('src/lib/write-queue.ts')
    expect(text('src/lib/write-queue.ts')).toContain('export function enqueueWrites')
    expect(CONTRIBUTING).toContain('500 ms')
    expect(CONTRIBUTING).toContain('Promise.all')

    expect(CONTRIBUTING).toContain('test/parity.md')
    expect(CONTRIBUTING).toContain('`present`')
    expect(CONTRIBUTING).toContain('test/<file>.test.ts::<part of a test title>')
    expect(CONTRIBUTING).toContain('APPROVED_CUTS')
  })

  it('PRIVACY.md matches what the code does', () => {
    // It claims: nothing collected, the token only in extension storage, only api.github.com
    // called, no analytics. Each claim is read off the source and the manifest.
    expect(PRIVACY).toMatch(/collects \*\*zero\*\* user data/)
    expect(PRIVACY).toMatch(/storage\.local/)
    expect(PRIVACY).toContain('api.github.com')
    expect(PRIVACY).toMatch(/no proxy/i)
    expect(PRIVACY).toMatch(/analytics/i)
    expect(PRIVACY).toMatch(/telemetry/i)

    // One network call site, and it is GitHub's GraphQL endpoint.
    const callers = sourceFiles.filter(({ code }) => /\bfetch\(/.test(code)).map((f) => f.file)
    expect(callers).toEqual(['src/lib/gql.ts'])
    expect(text('src/lib/gql.ts')).toContain("fetch('https://api.github.com/graphql'")
    for (const { file, code } of sourceFiles) {
      expect(
        code.match(
          /XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage/,
        )?.[0],
        `${file} must not reach another origin or store anywhere but extension storage`,
      ).toBeUndefined()
    }

    // The token lives in extension storage and is read only by the background and its fetch.
    expect(text('src/lib/storage.ts')).toContain("'local:pat'")
    expect(
      sourceFiles
        .filter(({ code }) => code.includes('patStorage'))
        .map((f) => f.file)
        .sort(),
    ).toEqual(['src/entries/background.ts', 'src/lib/gql.ts', 'src/lib/storage.ts'])

    // The manifest asks for extension storage and GitHub hosts, nothing else.
    const manifest = text('wxt.config.ts')
    expect(manifest).toContain("permissions: ['storage']")
    expect(manifest).toContain(
      "host_permissions: ['https://api.github.com/*', 'https://github.com/*']",
    )

    // Avatars are the one other thing the browser loads; the policy has to say so.
    if (sourceFiles.some(({ code }) => /<Avatar[^>]*\ssrc=/.test(code))) {
      expect(PRIVACY).toContain('avatars.githubusercontent.com')
    }
  })

  it('the landing page lists the real browsers, scopes and features', () => {
    expect(missingTargets('docs/index.html')).toEqual([])
    const anchors = [...INDEX.matchAll(/href="#([^"]+)"/g)].map((m) => m[1])
    for (const id of anchors) expect(INDEX, `no #${id} section`).toContain(`id="${id}"`)

    const browsers = [
      ...INDEX.matchAll(/class="lp-browser[^"]*"><span class="lp-browser-dot"><\/span>(\w+)/g),
    ].map((m) => m[1])
    expect(browsers).toEqual(['Chrome', 'Edge', 'Firefox'])

    for (const { scope } of REQUIRED_SCOPES) expect(INDEX).toContain(`<code>${scope}</code>`)
    expect(INDEX).toContain(PAT_URL)
    expect(INDEX).toContain(CHROME_STORE)
    expect(INDEX).toContain(FIREFOX_ADDONS)
    expect(INDEX).toContain(RELEASES)

    for (const feature of [
      /Edit fields/i,
      /Deep duplicate/i,
      /Sprint/,
      /Transfer/i,
      /Mark/,
      /Rename/i,
      /CSV/,
      /Delete/i,
      /500 ms/,
    ]) {
      expect(INDEX).toMatch(feature)
    }
  })
})
