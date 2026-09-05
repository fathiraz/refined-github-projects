import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * No layout engine here, so these guard the invariants a screenshot would
 * otherwise have to catch: the bar is anchored bottom-left per mockup 1a, and
 * every animation the file declares is switched off under reduced motion
 * (AGENTS.md §4 — the guard must cover the whole element, not one property).
 */
const css = readFileSync(resolve(process.cwd(), 'src/entries/content/style.css'), 'utf8')

describe('content overlay css', () => {
  it('anchors the command bar to the left edge, not the centre', () => {
    expect(css).not.toMatch(/translateX\(-50%\)/)
  })

  it('caps the bar so it never overhangs a narrow window', () => {
    expect(css).toMatch(/max-width:\s*calc\(100vw - 36px\)/)
  })

  it('switches off every animated element under reduced motion', () => {
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
    const animated = [...css.matchAll(/([.\w-]+)\s*\{([^}]*)\}/g)]
      .filter(([, , body]) => /animation:\s*(?!none)/.test(body))
      .map(([, selector]) => selector)

    expect(animated.length).toBeGreaterThan(0)
    for (const selector of animated) expect(reduced).toContain(selector)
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
