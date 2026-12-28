/** GitHub returns eight colour names for single-select options. Each maps onto
 *  one Primer semantic family, so the swatch stays theme-correct in light,
 *  dark and high-contrast without a single hex literal in the stylesheet. */
const FAMILY: Record<string, string> = {
  GRAY: 'neutral',
  BLUE: 'accent',
  GREEN: 'success',
  YELLOW: 'attention',
  ORANGE: 'severe',
  RED: 'danger',
  PURPLE: 'done',
  PINK: 'sponsors',
}

/** One dot colour for both representations: GitHub's option enum resolves to a
 *  Primer token, and a label's or issue type's bare API hex resolves to itself.
 *  Doing that here — rather than letting each consumer test which kind it holds
 *  — is why `Chip.color`, the palette dot, the chip dot and the hovercard all
 *  just read one string. The enum names are never six hex digits, so there is
 *  no ambiguity to resolve. */
export function optionSwatch(color: string | null | undefined): string {
  const raw = (color ?? '').replace(/^#/, '')
  if (/^[0-9a-f]{6}$/i.test(raw)) return `#${raw}`
  return `var(--bgColor-${FAMILY[color ?? ''] ?? 'neutral'}-emphasis)`
}

/** A label *pill* needs a foreground too, and a user can pick `ffffff`, so the
 *  text colour has to be computed. Dots use `optionSwatch` above; only the
 *  pills in the label picker need this. */
export function hexSwatch(hex: string): { background: string; color: string } {
  const raw = hex.replace(/^#/, '')
  const n = Number.parseInt(raw, 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  // Rec. 601 luma — the same threshold GitHub itself uses for label text.
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return {
    background: `#${raw}`,
    color: luma > 0.6 ? 'var(--fgColor-black)' : 'var(--fgColor-white)',
  }
}
