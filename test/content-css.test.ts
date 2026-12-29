import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * No layout engine here, so these guard the invariants a screenshot would
 * otherwise have to catch: the bar is centred at the bottom without a transform, and
 * every animation the file declares is switched off under reduced motion
 * (AGENTS.md §4 — the guard must cover the whole element, not one property).
 */
const css = readFileSync(resolve(process.cwd(), 'src/entries/content/style.css'), 'utf8')

/** The file declares more than one `@media (prefers-reduced-motion: reduce)`
 *  block, so slicing from the first occurrence to end-of-file (the old
 *  approach) would silently swallow any real CSS that follows it. This pulls
 *  out every such block's own body via a balanced-brace scan and concatenates
 *  them, so a selector only counts as "guarded" if it's actually inside one. */
function reducedMotionBodies(source: string): string {
  const marker = '@media (prefers-reduced-motion: reduce)'
  const bodies: string[] = []
  let searchFrom = 0
  for (;;) {
    const start = source.indexOf(marker, searchFrom)
    if (start === -1) break
    const openBrace = source.indexOf('{', start)
    let depth = 1
    let i = openBrace + 1
    while (depth > 0 && i < source.length) {
      if (source[i] === '{') depth++
      else if (source[i] === '}') depth--
      i++
    }
    bodies.push(source.slice(openBrace + 1, i - 1))
    searchFrom = i
  }
  return bodies.join('\n')
}

describe('content overlay css', () => {
  it('centres the command bar with auto margins, never a transform', () => {
    expect(css).not.toMatch(/translateX\(-50%\)/)
    const bar = rulesFor('.rgp-bar')
    for (const decl of ['left: 0', 'right: 0', 'margin-inline: auto', 'width: 660px']) expect(bar).toContain(decl)
    expect(bar).not.toContain('transform')
  })

  it('stacks the queue card above the bar while both show, still at the right edge', () => {
    // Clamped: the bar's height includes an open step, and a tall one must not push the card off
    // the top. The cap is the window less the card's tallest (300px) and its 16px edge, no lower.
    const stacked = rulesFor('body:has(.rgp-bar) .rgp-queue')
    expect(stacked).toContain(
      'bottom: min(calc(var(--rgp-bar-h, 64px) + 26px), calc(100vh - 300px - 16px))',
    )
    expect(stacked).not.toContain('45vh')
    expect(css).not.toMatch(/bottom:\s*84px/)
    expect(rulesFor('.rgp-queue')).toContain('right: 16px')
  })

  it('wraps the bar rows and lets the search field take its own line when narrow', () => {
    expect(rulesFor('.rgp-bar-row')).toContain('flex-wrap: wrap')
    const field = rulesFor('.rgp-bar-field')
    for (const decl of [
      'flex: 1 1 180px',
      'min-width: 0',
      'border: 1px solid var(--control-borderColor-rest)',
      'border-radius: var(--borderRadius-medium)',
      'min-height: var(--control-small-size)',
    ])
      expect(field).toContain(decl)
    expect(css).not.toMatch(/\.rgp-bar-(selected|divider)\b/)
  })

  it('caps the bar so it never overhangs a narrow window', () => {
    expect(css).toMatch(/max-width:\s*calc\(100vw - 36px\)/)
  })

  it('switches off every animated element under reduced motion', () => {
    const reduced = reducedMotionBodies(css)
    // Strip comments first so a selector capture never drags a preceding
    // `/* ... */` note along with it.
    const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
    const animated = [...noComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /(animation|transition):\s*(?!none)/.test(body))
      .map(([, selector]) => selector.trim())

    expect(animated.length).toBeGreaterThan(0)
    for (const selector of animated) expect(reduced).toContain(selector)
  })
})

/** The declarations of every rule whose selector list includes `selector` (comments stripped). */
function rulesFor(selector: string): string {
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return [...noComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, sel]) => sel.split(',').some((s) => s.trim() === selector))
    .map(([, , body]) => body)
    .join('\n')
}

describe('foundations css', () => {
  it('draws the checkbox border at 3:1 contrast with the Primer control token', () => {
    expect(rulesFor('.rgp-cb')).toContain('border: 1px solid var(--control-borderColor-emphasis)')
  })

  it("sets rename's Find label like the other field labels: 12px, semibold, muted, with a 2px margin under Primer's 4px label gap", () => {
    const label = rulesFor('.rgp-rename-find label')
    expect(label).toContain('font-size: 12px')
    expect(label).toContain('font-weight: 600')
    expect(label).toContain('margin-bottom: 2px')
    expect(label).toContain('color: var(--fgColor-muted)')
  })

  it("rings the bar's search field when the input inside it has focus", () => {
    expect(rulesFor('.rgp-bar-field:focus-within')).toContain('var(--focus-outlineColor)')
  })

  it("lets the bar's search input fill the field's height, a press target of at least 24px", () => {
    expect(rulesFor('.rgp-bar-input')).toContain('align-self: stretch')
    const field = rulesFor('.rgp-bar-field')
    expect(field).toContain('min-height: var(--control-small-size)')
    expect(field).toContain('padding: 1px 8px')
  })

  it("keeps a 1px gap around wrapped chips and the bar's search input at 24px or more on its own line", () => {
    expect(rulesFor('.rgp-bar-field')).toContain('padding: 1px 8px')
    expect(rulesFor('.rgp-bar-field')).not.toContain('padding: 0 8px')
    expect(rulesFor('.rgp-bar-input')).toContain('min-height: 24px')
  })

  it('grows the checkbox press target to 24px without growing the box', () => {
    expect(rulesFor('.rgp-cb::before')).toContain('inset: -6px')
  })

  it('keeps at least 6px left margin on group slots so the 24px hit target clears the expand button', () => {
    expect(rulesFor('.rgp-slot')).toContain('margin-left: 6px')
    expect(rulesFor('.rgp-slot-group')).not.toContain('margin-left: 4px')
  })

  it('rings the palette row, chip-open, create-issue row and duplicate checkbox on keyboard focus', () => {
    // A palette row is Primer's ActionList item: the ring it draws on keyboard focus ships in
    // Primer's own stylesheet, which the content script bundles.
    // This reads Primer's stylesheet in node_modules (written against @primer/react 38.38.0), not
    // the shipped content.css: the unit suite runs before any build, so it cannot check the build.
    // It guards against a Primer upgrade that drops the ring rule. The shipped ring was measured
    // live on a Shift+Tab-focused row: 2px solid, --focus-outlineColor.
    const dir = resolve(process.cwd(), 'node_modules/@primer/react/dist/ActionList')
    const primer = readdirSync(dir)
      .filter((f) => /^ActionList-.*\.css$/.test(f))
      .map((f) => readFileSync(resolve(dir, f), 'utf8'))
      .join('\n')
    expect(primer).toMatch(
      /\.prc-ActionList-ActionListItem-[\w-]+:not\([^)]*\):focus-visible\{[^}]*outline:2px solid var\(--focus-outline-color,var\(--focus-outlineColor\b/,
    )
    // A duplicate row is Primer's Checkbox: the ring it draws on keyboard focus likewise ships in
    // Primer's own stylesheet.
    const cbDir = resolve(process.cwd(), 'node_modules/@primer/react/dist/Checkbox')
    const checkbox = readdirSync(cbDir)
      .filter((f) => /^Checkbox-.*\.css$/.test(f))
      .map((f) => readFileSync(resolve(cbDir, f), 'utf8'))
      .join('\n')
    expect(checkbox).toMatch(
      /\.prc-Checkbox-Checkbox-[\w-]+:focus-visible[^{]*\{[^}]*outline:2px solid var\(--focus-outline-color,var\(--focus-outlineColor\b/,
    )
    for (const cls of ['.rgp-chip-open', '.rgp-ci-row']) {
      expect(rulesFor(`${cls}:focus-visible`), cls).toContain('var(--focus-outlineColor)')
    }
  })

  it('folds every reduced-motion guard into one block', () => {
    expect(css.match(/@media \(prefers-reduced-motion: reduce\)/g)).toHaveLength(1)
  })

  it('uses no raw colour: every colour is a Primer custom property', () => {
    const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(noComments).not.toMatch(/:[^;{}]*#[0-9a-fA-F]{3,8}\b/)
    expect(noComments).not.toMatch(/\b(?:rgba?|hsla?)\(/)
  })

  it('sets no text below 12px', () => {
    const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
    const sizes = [...noComments.matchAll(/font(?:-size)?:[^;{}]*?(\d+(?:\.\d+)?)px/g)].map((m) =>
      Number(m[1]),
    )
    expect(sizes.length).toBeGreaterThan(0)
    expect(sizes.filter((px) => px < 12)).toEqual([])
  })

  it("sizes the palette to the bar's width and leaves no per-step width variable", () => {
    expect(css).not.toContain('--rgp-palette-w')
    expect(rulesFor('.rgp-palette')).toMatch(/width:\s*100%/)
    expect(rulesFor('.rgp-palette')).toContain('box-sizing: border-box')
    expect(rulesFor('.rgp-palette')).toContain('max-width: calc(100vw - 16px)')
  })

  it('raises the bar and palette with the overlay background and floating shadow', () => {
    for (const cls of ['.rgp-bar', '.rgp-palette']) {
      expect(rulesFor(cls), cls).toMatch(/background:\s*var\(--overlay-bgColor[,)]/)
      expect(rulesFor(cls), cls).toContain('box-shadow: var(--shadow-floating-large)')
    }
  })
})

describe('live queue css', () => {
  it('caps the card so it never overhangs a narrow window', () => {
    expect(css).toMatch(/width:\s*min\(380px,\s*100vw - 40px\)/)
  })

  it('gives each queue phase its own colour treatment', () => {
    for (const phase of ['paused', 'partial', 'done']) {
      expect(css).toContain(`.rgp-queue-${phase}`)
    }
  })
})

describe('queue card and chip css on Primer parts', () => {
  it('wraps long failure titles and messages instead of overflowing the card', () => {
    for (const sel of ['.rgp-queue-failures li', '.rgp-queue-failures li span']) {
      expect(rulesFor(sel), sel).toContain('overflow-wrap: anywhere')
    }
    expect(rulesFor('.rgp-queue-error')).not.toContain('white-space: nowrap')
  })

  it('keeps the failures list capped so the card stays within 300px', () => {
    expect(rulesFor('.rgp-queue-failures')).toContain('max-height: 132px')
  })

  it('draws no spinner, rail or pulse of its own, and no rename tab: Primer draws them', () => {
    for (const gone of ['rgp-queue-spinner', 'rgp-queue-pulse', 'rgp-rail', 'rgp-spin', 'rgp-pulse', 'rgp-rename-tab', 'rgp-queue-x'])
      expect(css, gone).not.toContain(gone)
  })

  it('switches Primer\'s spinner off under reduced motion, and wins over its own rule', () => {
    expect(reducedMotionBodies(css)).toMatch(/\.rgp-queue-head \.rgp-queue-busy[^{}]*\{[^{}]*animation:\s*none/)
  })

  it('lets only the queue card\'s own status parts carry a phase colour, never a button', () => {
    // Every selector in style.css whose rule sets an attention or success colour must end in
    // one of these. Title and count tint (paused amber, partial amber) is intentional and
    // pre-existing; the contract is that no tint reaches a button or anything else.
    const allowed = [
      /\.rgp-queue-head > svg$/,
      /\.rgp-queue-head \.rgp-queue-busy$/,
      /\.rgp-queue-title$/,
      /\.rgp-queue-count$/,
      /\.rgp-queue-callout$/, // the rate-limit text, an amber box of its own
      /^\.rgp-sprint-days\[data-tone='attention'\]$/, // not the queue card: the sprint-days chip
    ]
    const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
    const tinted = [...noComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /color:\s*var\(--fgColor-(attention|success)\)/.test(body))
      .flatMap(([, sel]) => sel.split(','))
      .map((s) => s.trim())
    expect(tinted.length).toBeGreaterThan(0)
    for (const sel of tinted) {
      expect(
        allowed.some((ok) => ok.test(sel)),
        sel,
      ).toBe(true)
      expect(sel, sel).not.toMatch(/button\s+svg/)
    }
  })

  it('gives the chip remove button a 24px target', () => {
    const x = rulesFor('.rgp-chip-x')
    expect(x).toContain('min-width: 24px')
    expect(x).toContain('min-height: 24px')
  })
})
