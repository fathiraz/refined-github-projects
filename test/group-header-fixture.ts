/** A group header row as GitHub renders it (captured live 2026-12-26): the collapse button is
 *  named by a tooltip span through `aria-labelledby`, the name sits in a SanitizedHtml span, and
 *  the count, its visually hidden copy, the estimate and (for an iteration) the dates follow. */
let seq = 0
export function realGroupHeader(
  name: string,
  {
    collapsed = false,
    count = 6,
    dates = true,
  }: { collapsed?: boolean; count?: number; dates?: boolean } = {},
): string {
  const n = ++seq
  return `<div role="row"><div role="cell">
    <button aria-labelledby="_r_c${n}_"></button>
    <span id="_r_c${n}_" class="prc-TooltipV2-Tooltip-abc" aria-hidden="true">${collapsed ? 'Expand' : 'Collapse'} group ${name}</span>
    <span class="SanitizedHtml__7dBItS prc-Text-Text-abc">${name}</span>
    <span class="AggregateLabels__x prc-Counter-abc" aria-hidden="true">${count}</span>
    <span class="prc-VisuallyHidden-abc">(</span><span class="prc-VisuallyHidden-abc">${count}</span><span class="prc-VisuallyHidden-abc">)</span>
    <span class="AggregateLabels__x Label__y prc-Label-abc">Estimate</span><span>:</span><span>5</span>
    ${dates ? '<time>Sep 16</time> <span>-</span> <time>Sep 29</time>' : ''}
    <button aria-haspopup="true" aria-expanded="false" aria-labelledby="_r_a${n}_" id="_r_b${n}_"></button>
    <span id="_r_a${n}_" class="prc-TooltipV2-Tooltip-abc" aria-hidden="true">Actions for group: ${name}</span>
  </div></div>`
}
