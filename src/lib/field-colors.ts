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
