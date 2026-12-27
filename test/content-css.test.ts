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
  it('anchors the command bar to the left edge, not the centre', () => {
    expect(css).not.toMatch(/translateX\(-50%\)/)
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
