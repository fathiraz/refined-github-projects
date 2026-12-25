import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The parity gate: rebuild/v2 must do everything main does, or the owner must have cut it on a
 * recorded date. `test/parity.md` is the matrix; this file decides whether it can be trusted.
 *
 * Two reviewed constants anchor it. INVENTORY lists every feature id, so a row cannot be dropped
 * to make the gate pass. APPROVED_CUTS maps an id to the day the owner approved cutting it, so
 * nothing is cut on the author's say-so. A `present` proof must name a test title that exists;
 * whether that test truly exercises the feature is what review is for.
 */

/** id -> the day the owner approved cutting it. */
const APPROVED_CUTS: Readonly<Record<string, string>> = {
  'undo-after-close': '2026-12-23',
  'concurrent-queue-cards': '2026-12-23',
  'run-survives-reload': '2026-12-23',
  'queue-copy-details': '2026-12-23',
  'onboarding-tour': '2026-12-23',
  'demo-tour-stubs': '2026-12-23',
  'debug-logger': '2026-12-23',
  'issue-side-panel-card': '2026-12-23',
  'drag-drop-reorder': '2026-12-23',
  'bulk-milestone-edit': '2026-12-23',
  'markdown-preview': '2026-12-23',
  'relationship-clear-all': '2026-12-23',
  'reorder-recents': '2026-12-23',
  'clear-selection-button': '2026-12-23',
  'link-click-clears-selection': '2026-12-23',
  'help-overlay': '2026-12-23',
  'bar-focus-chords': '2026-12-23',
  'bar-focus-shortcut': '2026-12-23',
  'pr-row-selection': '2026-12-23',
  'transfer-all-repos-toggle': '2026-12-23',
  'sprint-track-start': '2026-12-23',
  'sprint-scope-added': '2026-12-23',
  'sprint-filter-injection': '2026-12-23',
  'sprint-group-header-widget': '2026-12-24',
  'sprint-status-bar-button': '2026-12-24',
  'safari-build': '2026-12-23',
  'check-manifest-script': '2026-12-23',
  'duplicate-section-editing': '2026-12-23',
  'relationship-conflict-validation': '2026-12-25',
  'relationship-search-reference': '2026-12-25',
  'relationship-search-recent': '2026-12-25',
  'edit-progress-detail-text': '2026-12-25',
  'edit-parent-clear': '2026-12-25',
  'duplicate-per-field-selection': '2026-12-25',
  'create-issue-staged-count-badge': '2026-12-25',
  'create-issue-unstage-field': '2026-12-25',
  'create-issue-apply-without-row': '2026-12-25',
  'pat-error-categories': '2026-12-25',
  'injected-ui-error-boundary': '2026-12-25',
  'publish-scripts': '2026-12-25',
}

/** Every feature id test/parity.md must carry, no more and no fewer. */
const INVENTORY: readonly string[] = [
  'add-item-row-not-group',
  'assignee-picker-avatar',
  'bar-a11y-landmark',
  'bar-appears-on-selection',
  'bar-focus-chords',
  'bar-focus-shortcut',
  'bar-selection-count',
  'bare-keys-skip-text-fields',
  'bulk-close',
  'bulk-delete',
  'bulk-lock',
  'bulk-milestone-edit',
  'bulk-pin',
  'bulk-reopen',
  'bulk-transfer',
  'bulk-unlock',
  'bulk-unpin',
  'check-firefox',
  'check-manifest-script',
  'check-transfer-live',
  'checkbox-click-isolated',
  'checkbox-tri-state',
  'checkboxes-remount-on-rerender',
  'chord-close-combo',
  'chord-deep-duplicate-combo',
  'chord-delete-combo',
  'chord-delete-d-multi',
  'chord-delete-plain',
  'chord-edit-fields',
  'chord-export-csv-combo',
  'chord-lock-combo',
  'chord-pin-combo',
  'chord-quick-duplicate',
  'chord-quick-edit',
  'chord-random-assign-combo',
  'chord-rename',
  'chord-reopen-combo',
  'chord-reorder',
  'chord-transfer-combo',
  'chords-need-selection',
  'chrome-build',
  'ci-pipeline',
  'clear-selection-button',
  'close-reason-not-planned',
  'concurrent-queue-cards',
  'content-script-url-scope',
  'contributing-guide',
  'coverage-badge',
  'create-issue-apply-fields',
  'create-issue-apply-on-create-only',
  'create-issue-apply-without-row',
  'create-issue-create-more',
  'create-issue-failure-feedback',
  'create-issue-field-pickers',
  'create-issue-keyboard-submit',
  'create-issue-section-mount',
  'create-issue-staged-count-badge',
  'create-issue-staged-survive-rerender',
  'create-issue-unstage-field',
  'debug-logger',
  'delete-clears-selection',
  'delete-confirm-modal',
  'delete-focus-safe-default',
  'delete-irreversible-warning',
  'delete-menu-entry',
  'delete-preview-titles',
  'delete-queue-labels',
  'delete-scope-notice',
  'delete-typed-confirm',
  'demo-tour-stubs',
  'dev-and-quality-scripts',
  'docs-landing-page',
  'draft-and-redacted-items',
  'draft-rows-no-checkbox',
  'drag-drop-reorder',
  'duplicate-blocked-by-blocking',
  'duplicate-create-issue',
  'duplicate-create-more',
  'duplicate-defaults',
  'duplicate-edit-description',
  'duplicate-escape-keeps-selection',
  'duplicate-field-values',
  'duplicate-issue-type',
  'duplicate-load-error-state',
  'duplicate-parent-link',
  'duplicate-per-field-selection',
  'duplicate-relationships-default-off',
  'duplicate-section-editing',
  'duplicate-toggle-off-skips-writes',
  'edge-build',
  'edit-apply-error-feedback',
  'edit-assignees',
  'edit-blocked-by-add',
  'edit-blocking-add',
  'edit-body',
  'edit-comment',
  'edit-date-field',
  'edit-dependency-remove',
  'edit-fields-bar-entry',
  'edit-issue-type',
  'edit-iteration',
  'edit-iteration-dates',
  'edit-labels',
  'edit-meta-picker-search',
  'edit-multi-value-pick',
  'edit-number-field',
  'edit-parent-clear',
  'edit-parent-set',
  'edit-progress-detail-text',
  'edit-single-select',
  'edit-text-field',
  'edit-title',
  'escape-clears-selection',
  'escape-leaves-open-dialog',
  'export-csv',
  'export-csv-cell-quoting',
  'export-csv-columns',
  'export-csv-filename',
  'export-csv-menu-entry',
  'field-picker-alpha-order',
  'field-picker-editable-only',
  'field-picker-empty-state',
  'field-picker-filter',
  'field-picker-recent-three',
  'field-picker-sections',
  'firefox-build',
  'first-install-opens-options',
  'group-checkbox',
  'group-checkbox-covers-later-rows',
  'group-header-detection',
  'group-item-ids',
  'header-select-all-checkbox',
  'help-overlay',
  'injected-ui-error-boundary',
  'issue-side-panel-card',
  'issue-templates',
  'link-click-clears-selection',
  'lock-reason',
  'lock-without-reason',
  'manifest-permissions-metadata',
  'mark-click-enqueues-writes',
  'mark-menu-entry',
  'mark-menu-sections',
  'mark-row-chord-hints',
  'mark-status-counts',
  'mark-status-counts-from-table',
  'mark-status-hide-empty',
  'mark-status-unknown-fallback',
  'markdown-preview',
  'multi-repo-identity',
  'multi-repo-identity-in-steps',
  'native-checkbox-hidden',
  'onboarding-tour',
  'open-actions-menu-shortcut',
  'options-page-in-tab',
  'overflow-duplicate-only-at-one',
  'overflow-menu',
  'pages-deploy',
  'palette-dismiss-click-outside',
  'pat-error-categories',
  'pat-generate-link',
  'popup-fixed-width-layout',
  'popup-header-and-footer',
  'popup-open-full-setup',
  'popup-options-system-theme',
  'pr-draft-rows-not-group-headers',
  'pr-review-workflow',
  'pr-row-selection',
  'privacy-policy',
  'publish-scripts',
  'queue-auto-dismiss-clean',
  'queue-cancel-no-resend',
  'queue-cancel-run',
  'queue-card-aria-live',
  'queue-card-names-the-verb',
  'queue-card-phases',
  'queue-card-title-plural',
  'queue-complete-reload-prompt',
  'queue-continues-after-failure',
  'queue-copy-details',
  'queue-copy-error-log',
  'queue-copy-failed-items',
  'queue-failure-not-rate-limited',
  'queue-failures-list',
  'queue-failures-persist',
  'queue-progress-counters',
  'queue-progress-percent',
  'queue-rate-limit-countdown',
  'queue-rate-limit-deadline-across-writes',
  'queue-refetch-after-run',
  'queue-retry-failed',
  'queue-status-line',
  'queue-unload-guard',
  'queue-write-pacing',
  'random-assign',
  'random-assign-apply-previewed',
  'random-assign-balanced',
  'random-assign-chord-a',
  'random-assign-menu-entry',
  'random-assign-pick-assignees',
  'random-assign-preserve-existing',
  'random-assign-preview',
  'random-assign-pure-random',
  'random-assign-queue-labels',
  'random-assign-replaces-existing',
  'random-assign-round-robin',
  'random-assign-shuffle',
  'random-assign-strategy-picker',
  'rate-limit-403-exhausted',
  'rate-limit-403-retry-after',
  'rate-limit-429-backoff',
  'rate-limit-auto-retry',
  'rate-limit-retry-after',
  'readme-architecture-claims',
  'readme-install-pat-guide',
  'relationship-clear-all',
  'relationship-conflict-validation',
  'relationship-pr-skip',
  'relationship-pr-skip-notice',
  'relationship-search-recent',
  'relationship-search-reference',
  'relationship-search-title',
  'relationship-self-reference-guard',
  'release-please',
  'release-zips',
  'rename-apply-disabled-when-unchanged',
  'rename-apply-writes',
  'rename-number-suffix',
  'rename-prefix-suffix',
  'rename-preview-rows',
  'rename-regex-error',
  'rename-replace-case-sensitive',
  'rename-replace-literal',
  'rename-replace-regex',
  'rename-template',
  'rename-template-token-chips',
  'reorder-bottom',
  'reorder-custom-position',
  'reorder-moves-only-selected',
  'reorder-recents',
  'reorder-target-picker',
  'reorder-top',
  'request-timeout-30s',
  'required-scopes-list',
  'reused-row-identity',
  'row-checkbox',
  'row-hovercard-assignees',
  'row-hovercard-blocked-by',
  'row-hovercard-blocking',
  'row-hovercard-closes-on-reuse',
  'row-hovercard-data-cache',
  'row-hovercard-error-state',
  'row-hovercard-fields',
  'row-hovercard-issues-only',
  'row-hovercard-labels',
  'row-hovercard-loading-state',
  'row-hovercard-open',
  'row-hovercard-parent',
  'row-hovercard-reduced-motion',
  'row-hovercard-sub-issues',
  'row-hovercard-title-state',
  'run-survives-reload',
  'safari-build',
  'select-all-shortcut',
  'select-all-skips-text-fields',
  'selected-row-highlight',
  'selection-batch-update',
  'selection-clears-on-project-change',
  'sprint-active-detection',
  'sprint-date-range-inclusive',
  'sprint-done-classification',
  'sprint-end-includes-drafts',
  'sprint-end-move-open-items',
  'sprint-end-nothing-to-move',
  'sprint-end-single-flight',
  'sprint-end-target-picker',
  'sprint-exclusion-rules',
  'sprint-filter-injection',
  'sprint-group-header-widget',
  'sprint-no-active-message',
  'sprint-not-configured-prompt',
  'sprint-not-started-option',
  'sprint-panel-surface',
  'sprint-points-field',
  'sprint-progress-header',
  'sprint-progress-issue-counts',
  'sprint-scope-added',
  'sprint-settings-advanced-summary',
  'sprint-settings-done-condition',
  'sprint-settings-iteration-field',
  'sprint-settings-per-project',
  'sprint-status-bar-button',
  'sprint-track-start',
  'store-submission',
  'sw-wake-retry',
  'token-connected-status',
  'token-form-states',
  'token-no-relay-or-telemetry',
  'token-nudge-no-token',
  'token-rejected-feedback',
  'token-reveal-toggle',
  'token-status-unverifiable',
  'token-stays-local',
  'token-validate-and-save',
  'transfer-all-repos-toggle',
  'transfer-chord-t',
  'transfer-clears-selection',
  'transfer-confirm-label',
  'transfer-confirm-modal',
  'transfer-consequence-panel',
  'transfer-eligible-subset-only',
  'transfer-menu-entry',
  'transfer-owner-scope-default',
  'transfer-preflight-warning',
  'transfer-queue-labels',
  'transfer-recent-destinations',
  'transfer-repo-ineligible-disabled',
  'transfer-repo-picker',
  'transfer-skip-pull-request',
  'transfer-skip-same-repo',
  'transfer-skip-unresolved',
  'typing-target-select-and-aria',
  'undo-after-close',
]

type Ctx = {
  inventory: readonly string[]
  cuts: Readonly<Record<string, string>>
  /** Test titles in a test file, or null when the file does not exist. */
  titles: (file: string) => string[] | null
}

const HEADER = ['id', 'feature', 'main evidence', 'status', 'proof']

const tableLines = (md: string) => md.split('\n').filter((l) => l.trim().startsWith('|'))

const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim())

const rowsOf = (md: string) =>
  tableLines(md)
    .slice(2)
    .map(cellsOf)
    .map(([id, , , status, proof]) => ({ id, status, proof }))

const isRealDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** Titles of it(), test() and describe() calls (also `.skipIf(x)('title')` and `.each(xs)('title')`). */
const titlesIn = (source: string): string[] =>
  [...source.matchAll(/(?:\b(?:it|test|describe)(?:\.\w+)?|\))\(\s*(['"`])((?:(?!\1).)*)\1/g)].map(
    (m) => m[2],
  )

function proofProblems(at: string, id: string, status: string, proof: string, ctx: Ctx) {
  if (status === 'present') {
    const manual = /^manual: .+ \((\d{4}-\d{2}-\d{2}) pass\)$/.exec(proof)
    if (manual) return isRealDate(manual[1]) ? [] : [`${at}: manual proof date is not a real date`]
    const test = /^(test\/[\w.-]+\.test\.ts)::(.+)$/.exec(proof)
    if (!test) {
      return [
        `${at}: present proof must be test/<file>.test.ts::<title> or manual: <check> (<YYYY-MM-DD> pass)`,
      ]
    }
    const titles = ctx.titles(test[1])
    if (!titles) return [`${at}: proof file does not exist: ${test[1]}`]
    return titles.some((t) => t.includes(test[2]))
      ? []
      : [`${at}: no test title in ${test[1]} contains "${test[2]}"`]
  }
  if (status === 'missing') {
    return /^PR (?:\d|1[0-3])$/.test(proof) ? [] : [`${at}: missing proof must be "PR <0-13>"`]
  }
  const cut = /^cut (\d{4}-\d{2}-\d{2})$/.exec(status)
  if (!cut) return [`${at}: status must be present, missing or cut YYYY-MM-DD, got "${status}"`]
  const out: string[] = []
  if (!isRealDate(cut[1])) out.push(`${at}: cut date is not a real date`)
  if (ctx.cuts[id] === undefined) out.push(`${at}: ${id} has no owner-approved cut`)
  else if (ctx.cuts[id] !== cut[1])
    out.push(`${at}: approved cut date is ${ctx.cuts[id]}, not ${cut[1]}`)
  if (!/^cut: \S/.test(proof)) out.push(`${at}: cut proof must be "cut: <reason>"`)
  return out
}

/** Everything wrong with a matrix; an empty list means it can be trusted. */
function problems(md: string, ctx: Ctx): string[] {
  const lines = tableLines(md)
  if (lines.length < 2) return ['no table found']
  const out: string[] = []
  if (cellsOf(lines[0]).join('|') !== HEADER.join('|'))
    out.push(`header must be: ${HEADER.join(' | ')}`)
  if (!cellsOf(lines[1]).every((c) => /^:?-{3,}:?$/.test(c)))
    out.push('second line must be the separator row')
  const seen = new Set<string>()
  lines.slice(2).forEach((line, i) => {
    const cells = cellsOf(line)
    const at = `row ${i + 1} (${cells[0]})`
    if (cells.length !== HEADER.length) {
      out.push(`${at}: expected ${HEADER.length} cells, got ${cells.length}`)
      return
    }
    const [id, feature, evidence, status, proof] = cells
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) out.push(`${at}: id must be kebab-case`)
    if (seen.has(id)) out.push(`${at}: duplicate id`)
    seen.add(id)
    if (!feature) out.push(`${at}: feature is empty`)
    if (!evidence) out.push(`${at}: main evidence is empty`)
    out.push(...proofProblems(at, id, status, proof, ctx))
  })
  for (const id of ctx.inventory) if (!seen.has(id)) out.push(`inventory id has no row: ${id}`)
  for (const id of seen)
    if (!ctx.inventory.includes(id)) out.push(`row id is not in INVENTORY: ${id}`)
  return out
}

describe('parity validator', () => {
  const table = (...rows: string[]) =>
    ['| id | feature | main evidence | status | proof |', '|---|---|---|---|---|', ...rows].join(
      '\n',
    )
  const ALPHA = '| alpha | Alpha. | a.ts:1 | present | test/alpha.test.ts::does the thing |'
  const BETA = '| beta | Beta. | b.ts:1 | cut 2026-12-23 | cut: not advertised |'
  const ctx: Ctx = {
    inventory: ['alpha', 'beta'],
    cuts: { beta: '2026-12-23' },
    titles: (f) => (f === 'test/alpha.test.ts' ? ['alpha does the thing here'] : null),
  }
  const flags = (md: string, over: Partial<Ctx> = {}) =>
    problems(md, { ...ctx, ...over }).join('\n')

  it('accepts a complete, well-formed table', () => {
    expect(problems(table(ALPHA, BETA), ctx)).toEqual([])
  })

  it('rejects a table that omits an inventory feature', () => {
    expect(flags(table(ALPHA))).toContain('inventory id has no row: beta')
  })

  it('rejects a row whose id is not in the inventory', () => {
    const gamma = '| gamma | Gamma. | g.ts:1 | missing | PR 3 |'
    expect(flags(table(ALPHA, BETA, gamma))).toContain('row id is not in INVENTORY: gamma')
  })

  it('rejects a duplicate id', () => {
    expect(flags(table(ALPHA, ALPHA, BETA))).toContain('duplicate id')
  })

  it('rejects a cut dated differently from the approval', () => {
    expect(flags(table(ALPHA, BETA.replace('2026-12-23', '2026-12-25')))).toContain(
      'approved cut date is 2026-12-23, not 2026-12-25',
    )
  })

  it('rejects a cut the owner never approved', () => {
    expect(flags(table(ALPHA, BETA), { cuts: {} })).toContain('has no owner-approved cut')
  })

  it('rejects a cut without a reason', () => {
    expect(flags(table(ALPHA, BETA.replace('cut: not advertised', 'cut:')))).toContain(
      'cut proof must be "cut: <reason>"',
    )
  })

  it('rejects a status outside the grammar', () => {
    expect(flags(table(ALPHA.replace('present', 'partial'), BETA))).toContain('status must be')
  })

  it('rejects a bare file name as proof of a present feature', () => {
    expect(flags(table(ALPHA.replace('::does the thing', ''), BETA))).toContain(
      'present proof must be test/<file>.test.ts::<title>',
    )
  })

  it('rejects a proof title that no test in the file has', () => {
    expect(flags(table(ALPHA.replace('does the thing', 'does another thing'), BETA))).toContain(
      'no test title in test/alpha.test.ts contains "does another thing"',
    )
  })

  it('rejects a proof file that does not exist', () => {
    expect(flags(table(ALPHA.replace('alpha.test', 'ghost.test'), BETA))).toContain(
      'proof file does not exist: test/ghost.test.ts',
    )
  })

  it('rejects a manual proof without a date and a pass', () => {
    expect(
      flags(table(ALPHA.replace('test/alpha.test.ts::does the thing', 'manual: clicked it'), BETA)),
    ).toContain('present proof must be')
  })

  it('accepts a dated manual proof', () => {
    const manual = ALPHA.replace(
      'test/alpha.test.ts::does the thing',
      'manual: ticked a group (2026-12-24 pass)',
    )
    expect(problems(table(manual, BETA), ctx)).toEqual([])
  })

  it('rejects a missing feature that names no roadmap PR', () => {
    expect(
      flags(
        table(
          ALPHA.replace('present | test/alpha.test.ts::does the thing', 'missing | soon'),
          BETA,
        ),
      ),
    ).toContain('missing proof must be "PR <0-13>"')
  })

  it('rejects a row with the wrong number of cells', () => {
    expect(flags(table(ALPHA + ' extra |', BETA))).toContain('expected 5 cells, got 6')
  })

  it('reads test titles written with skipIf, each and template literals', () => {
    const src =
      "it('a b', x)\ndescribe(`c d`, x)\nit.skipIf(env)('e f', x)\nit.each([1])('g %s', x)"
    expect(titlesIn(src)).toEqual(['a b', 'c d', 'e f', 'g %s'])
  })
})

describe('parity matrix (test/parity.md)', () => {
  const md = readFileSync(resolve(process.cwd(), 'test/parity.md'), 'utf8')
  const real: Ctx = {
    inventory: INVENTORY,
    cuts: APPROVED_CUTS,
    titles: (file) => {
      const path = resolve(process.cwd(), file)
      return existsSync(path) ? titlesIn(readFileSync(path, 'utf8')) : null
    },
  }

  it('parity table is well-formed', () => {
    expect(problems(md, real)).toEqual([])
  })

  it('every approved cut is a feature in the inventory', () => {
    expect(Object.keys(APPROVED_CUTS).filter((id) => !INVENTORY.includes(id))).toEqual([])
  })

  // Runs on pull requests into main, so it turns #65 red until every feature is present or cut.
  // It is skipped on push builds and on the stacked PRs, which are not into main.
  it.skipIf(process.env.GITHUB_BASE_REF !== 'main')('parity: no feature is missing', () => {
    expect(
      rowsOf(md)
        .filter((r) => r.status === 'missing')
        .map((r) => r.id),
    ).toEqual([])
  })

  it('no .test.tsx hides under test/', () => {
    const stray = readdirSync(resolve(process.cwd(), 'test'), { recursive: true })
      .map(String)
      .filter((f) => f.endsWith('.test.tsx'))
    expect(stray).toEqual([])
  })
})
