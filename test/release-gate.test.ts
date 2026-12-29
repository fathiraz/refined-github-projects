import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The release gate: one test per parity row of the build, CI and release files. Each reads the
 * real file and pins a line a reviewer would notice missing. Nothing here talks to GitHub or a
 * store, so what only a run can show (store submission, Pages, release-please, the Cursor review)
 * is read from the workflow text and checked live by the owner.
 */

const text = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')
/** The trimmed lines of a file, so a pin is an exact line and not a substring of a comment. */
const lines = (path: string) =>
  text(path)
    .split('\n')
    .map((l) => l.trim())

/** The lines of one job in a workflow, from its header to the next job. */
function job(path: string, name: string): string[] {
  const all = text(path).split('\n')
  const start = all.indexOf(`  ${name}:`)
  expect(start, `${path} has no job ${name}`).toBeGreaterThan(-1)
  const next = all.findIndex((l, i) => i > start && /^ {2}\S.*:$/.test(l))
  return all.slice(start, next === -1 ? undefined : next).map((l) => l.trim())
}

/** Asserts each line is present, and that they appear in this order. */
function inOrder(all: string[], ...wanted: string[]) {
  const at = wanted.map((w) => all.indexOf(w))
  wanted.forEach((w, i) => expect(at[i], `missing line: ${w}`).toBeGreaterThan(-1))
  expect(at, `out of order: ${wanted.join(' -> ')}`).toEqual([...at].sort((a, b) => a - b))
}

/** v1 ran on pnpm and Node; every workflow and script of v2 runs on bun. */
function runsOnBun(path: string) {
  expect(text(path), `${path} still names a v1 tool`).not.toMatch(/pnpm|setup-node|\bnpm\b/)
}

const pkg = JSON.parse(text('package.json')) as { scripts: Record<string, string> }
const WXT = text('wxt.config.ts')

describe('release gate', () => {
  it('the chrome build: build and build:chrome write the MV3 build to dist and zip:chrome packs the store zip', () => {
    expect(pkg.scripts.build).toBe('wxt build')
    expect(pkg.scripts['build:chrome']).toBe('wxt build -b chrome')
    expect(pkg.scripts['zip:chrome']).toBe('wxt zip -b chrome')
    // WXT builds Chrome as MV3 into <outDir>/chrome-mv3 unless the config overrides it.
    expect(WXT).toContain("outDir: 'dist'")
    expect(WXT).not.toContain('manifestVersion')
    // The store zip the release uploads is the one this script writes.
    expect(lines('.github/workflows/release.yml')).toContain('run: bun run zip:chrome')
  })

  it('the firefox build: build:firefox and zip:firefox give a gecko-id manifest with no data collection and a sources zip', () => {
    expect(pkg.scripts['build:firefox']).toBe('wxt build -b firefox')
    expect(pkg.scripts['zip:firefox']).toBe('wxt zip -b firefox')
    // The gecko block is the firefox side of the ternary and the other side is empty, so swapping
    // the branches (the gecko id on every browser but Firefox) fails here.
    const gecko = /browser === 'firefox'\s*\? \{([\s\S]*?)\}\s*: \{\}\)/.exec(WXT)
    expect(
      gecko,
      'the firefox side of the manifest ternary holds the gecko block and the other side is {}',
    ).not.toBeNull()
    expect(gecko![1]).toContain('browser_specific_settings')
    expect(gecko![1]).toContain("id: 'refined-github-projects@example.com',")
    expect(gecko![1]).toContain("data_collection_permissions: { required: ['none'] },")
    // `wxt zip -b firefox` also writes the sources zip; the release keeps it and sends it to review.
    const release = lines('.github/workflows/release.yml')
    expect(release).toContain('run: bun run zip:firefox')
    expect(release).toContain('dist/*-sources.zip')
    expect(release).toContain('--firefox-sources-zip dist/*-sources.zip')
  })

  it('the edge build: build:edge and zip:edge give the Chromium build that Edge users take from Releases', () => {
    expect(pkg.scripts['build:edge']).toBe('wxt build -b edge')
    expect(pkg.scripts['zip:edge']).toBe('wxt zip -b edge')
    expect(lines('.github/workflows/release.yml')).toContain('run: bun run zip:edge')
    // Edge has no store listing, so the README sends users to the zip the release attaches.
    expect(text('README.md')).toContain(
      'Download the Edge zip from [Releases](https://github.com/fathiraz/refined-github-projects/releases)',
    )
  })

  it('CI installs from the frozen lockfile, tests, type-checks and builds all three browsers on every push and pull request', () => {
    const ci = lines('.github/workflows/ci.yml')
    expect(ci).toContain('on: [push, pull_request]')
    expect(ci).toContain('uses: oven-sh/setup-bun@v2')
    // The whole run block, so one command cannot go missing or move unnoticed.
    expect(ci.slice(ci.indexOf('run: |') + 1).filter(Boolean)).toEqual([
      'set -euo pipefail',
      'bun install --frozen-lockfile',
      'bun run test',
      'bun run typecheck',
      'bun run build:chrome',
      'bun run build:firefox',
      'bun run build:edge',
    ])
    runsOnBun('.github/workflows/ci.yml')

    // CONTRIBUTING names the commands CI runs, so the sentence cannot drift from ci.yml again.
    const sentence = /^CI runs .*$/m.exec(text('CONTRIBUTING.md'))?.[0] ?? ''
    for (const cmd of ci.filter((l) => l.startsWith('bun run '))) {
      expect(sentence, `CONTRIBUTING.md must say CI runs ${cmd}`).toContain(`\`${cmd}\``)
    }
    expect(sentence).not.toContain('`bun run build`')
  })

  it('coverage on main runs the tests with coverage and rewrites the README badge and summary block', () => {
    const coverage = lines('.github/workflows/coverage.yml')
    const push = coverage.slice(coverage.indexOf('push:'), coverage.indexOf('permissions:'))
    expect(push).toContain('branches: [main]')
    expect(coverage).not.toContain('pull_request:')
    // The commit that rewrites README.md must not start the workflow again.
    expect(push).toContain("- 'README.md'")
    inOrder(
      coverage,
      'run: bun install --frozen-lockfile',
      'run: bun run test:coverage',
      'uses: irongut/CodeCoverageSummary@v1.3.0',
      'run: bun scripts/update-coverage-badge.mjs --from-markdown code-coverage-results.md',
      'uses: stefanzweifel/git-auto-commit-action@v7',
    )
    expect(coverage.join('\n')).not.toContain('secrets.TOKEN')
    expect(coverage).toContain('filename: coverage/cobertura-coverage.xml')
    expect(coverage).toContain('output: both')
    expect(coverage).toContain('file_pattern: README.md')
    runsOnBun('.github/workflows/coverage.yml')
    runsOnBun('scripts/update-coverage-badge.mjs')

    // The two files the workflow reads come from the vitest reporters.
    expect(text('vitest.config.ts')).toContain(
      "reporter: ['text', 'lcov', 'cobertura', 'json-summary']",
    )
    expect(pkg.scripts['test:coverage']).toBe('vitest run --coverage')

    // The script, run on a copy of the real README with synthetic numbers, swaps both blocks.
    const root = mkdtempSync(join(tmpdir(), 'rgp-coverage-'))
    try {
      mkdirSync(join(root, 'scripts'))
      mkdirSync(join(root, 'coverage'))
      cpSync(
        resolve(process.cwd(), 'scripts/update-coverage-badge.mjs'),
        join(root, 'scripts/update-coverage-badge.mjs'),
      )
      cpSync(resolve(process.cwd(), 'README.md'), join(root, 'README.md'))
      const pct = (n: number) => ({ pct: n })
      writeFileSync(
        join(root, 'coverage/coverage-summary.json'),
        JSON.stringify({
          total: { statements: pct(91.25), branches: pct(60), functions: pct(70), lines: pct(80) },
        }),
      )
      writeFileSync(join(root, 'results.md'), 'Summary row for the test | 91.25%\n')
      execFileSync(
        process.execPath,
        ['scripts/update-coverage-badge.mjs', '--from-markdown', 'results.md'],
        {
          cwd: root,
        },
      )
      const readme = readFileSync(join(root, 'README.md'), 'utf8')
      expect(readme).toContain('coverage-91.25%25-brightgreen')
      expect(readme).toMatch(
        /<!-- COVERAGE_REPORT_START -->\n\nSummary row for the test \| 91\.25%\n\n<!-- COVERAGE_REPORT_END -->/,
      )
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('the dev and quality scripts: dev, typecheck, lint, lint:fix, format, format:check, test, test:watch and test:coverage', () => {
    expect(pkg.scripts).toMatchObject({
      dev: 'wxt',
      typecheck: 'tsc --noEmit',
      lint: 'eslint src/',
      'lint:fix': 'eslint src/ --fix',
      format: "prettier --write 'src/**/*.{ts,tsx}'",
      'format:check': "prettier --check 'src/**/*.{ts,tsx}'",
      test: 'vitest run',
      'test:watch': 'vitest',
      'test:coverage': 'vitest run --coverage',
    })
    // CONTRIBUTING and CI both name the scripts they rely on.
    for (const cmd of ['bun run dev', 'bun run test', 'bun run typecheck', 'bun run lint']) {
      expect(text('CONTRIBUTING.md')).toContain(cmd)
    }
    expect(lines('.github/workflows/ci.yml')).toEqual(
      expect.arrayContaining(['bun run test', 'bun run typecheck']),
    )
  })

  it('the issue templates: a bug report with steps, environment, project URL and console errors, and a feature request', () => {
    expect(readdirSync(resolve(process.cwd(), '.github/ISSUE_TEMPLATE')).sort()).toEqual([
      'bug_report.md',
      'feature_request.md',
    ])
    const bug = lines('.github/ISSUE_TEMPLATE/bug_report.md')
    expect(bug).toEqual(expect.arrayContaining(['name: Bug report', 'labels: bug']))
    inOrder(
      bug,
      '## Description',
      '## Steps to Reproduce',
      '## Expected vs Actual Behavior',
      '## Environment',
      '## GitHub URL',
      '## Console Errors',
    )
    expect(bug).toContain('- Browser + version:')
    expect(bug.some((l) => l.startsWith('- Extension version'))).toBe(true)

    const feature = lines('.github/ISSUE_TEMPLATE/feature_request.md')
    expect(feature).toEqual(
      expect.arrayContaining(['name: Feature request', 'labels: enhancement']),
    )
    inOrder(
      feature,
      '## Problem',
      '## Jira / Linear Equivalent (if applicable)',
      '## Proposed Solution',
      '## Alternatives Considered',
    )
  })

  it('the manifest asks only for storage and GitHub hosts and keeps the name, description, popup and five icons', () => {
    expect(WXT).toContain("name: 'Refined GitHub Projects',")
    expect(WXT).toContain(
      "'GitHub Projects, but the way it should work. Bulk edit, close, delete, and deep duplicate items — all from the table.',",
    )
    expect(WXT).toContain("permissions: ['storage'],")
    expect(WXT).toContain("host_permissions: ['https://api.github.com/*', 'https://github.com/*'],")
    // Nothing else may widen what the extension can reach.
    for (const key of [
      'optional_permissions',
      'optional_host_permissions',
      'externally_connectable',
      'content_security_policy',
    ]) {
      expect(WXT, `wxt.config.ts must not set ${key}`).not.toContain(key)
    }
    expect(WXT.match(/\bpermissions:/g)).toHaveLength(1)
    expect(WXT.match(/\bhost_permissions:/g)).toHaveLength(1)

    // The popup action with the toolbar icon at all five sizes, as v1 declared it.
    const action = /\baction: \{([\s\S]*?)\n {4}\},/.exec(WXT)?.[1] ?? ''
    expect(action).toContain("default_popup: 'popup.html',")
    for (const size of [16, 32, 48, 96, 128]) {
      expect(action, `action.default_icon ${size}`).toContain(`'${size}': 'icon/${size}.png',`)
    }
    expect(existsSync(resolve(process.cwd(), 'src/entries/popup/index.html'))).toBe(true)
    expect(WXT).toContain("publicDir: 'static'")
    for (const size of [16, 32, 48, 96, 128]) {
      expect(existsSync(resolve(process.cwd(), `static/icon/${size}.png`)), `icon ${size}`).toBe(
        true,
      )
    }
  })

  it('pages deploy publishes docs to GitHub Pages when docs change on main', () => {
    const pages = lines('.github/workflows/pages.yml')
    inOrder(pages, 'push:', 'branches: [main]', 'paths:', "- 'docs/**'", 'permissions:')
    expect(pages).toEqual(
      expect.arrayContaining(['pages: write', 'id-token: write', 'name: github-pages']),
    )
    inOrder(
      pages,
      'uses: actions/upload-pages-artifact@v5',
      'path: docs/',
      'uses: actions/deploy-pages@v5',
    )
    expect(existsSync(resolve(process.cwd(), 'docs/index.html'))).toBe(true)
  })

  it('the PR review workflow reviews a ready same-repo pull request and posts a summary and at most six inline comments', () => {
    const pr = lines('.github/workflows/pr.yml')
    expect(pr).toContain('types: [opened, ready_for_review]')
    expect(pr).toContain('pull-requests: write')
    // Same repository only and never a draft; a fork's code never runs with the write token.
    expect(pr).toContain(
      'if: ${{ github.event.pull_request.head.repo.full_name == github.repository && !github.event.pull_request.draft }}',
    )
    expect(text('.github/workflows/pr.yml')).not.toContain('pull_request_target')
    // The cap is in the prompt and enforced again where the comments are collected.
    expect(pr).toContain('- Use at most 6 inline comments.')
    expect(pr).toContain('if len(filtered_comments) >= 6:')
    // The summary is the review body; the inline comments ride on it.
    expect(pr).toContain('"## Cursor auto review",')
    expect(pr).toContain('review_request["comments"] = review_comments')
    // Secrets by name only.
    expect(pr).toContain('CURSOR_API_KEY: ${{ secrets.CURSOR_API_KEY }}')
    expect(pr).toContain('GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}')
    runsOnBun('.github/workflows/pr.yml')
  })

  it('release-please opens release pull requests from main that bump the version and write CHANGELOG.md', () => {
    const rp = lines('.github/workflows/release-please.yml')
    inOrder(rp, 'push:', 'branches:', '- main', 'workflow_dispatch:', 'uses: googleapis/release-please-action@v5')
    expect(job('.github/workflows/release-please.yml', 'release-please')).toContain(
      "if: ${{ github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main' }}",
    )
    expect(rp).toEqual(
      expect.arrayContaining([
        'release-type: node',
        'contents: write',
        'issues: write',
        'pull-requests: write',
        'uses: ./.github/workflows/release.yml',
        "if: ${{ needs.release-please.outputs.release_created == 'true' }}",
        'secrets: inherit',
      ]),
    )
    expect(rp.join('\n')).not.toContain('secrets.TOKEN')
    // The node type bumps package.json's version and appends to CHANGELOG.md.
    expect(JSON.parse(text('package.json')).version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(lines('CHANGELOG.md')[0]).toBe('# Changelog')
    expect(lines('CHANGELOG.md')).toContain(
      '## [1.5.0](https://github.com/fathiraz/refined-github-projects/compare/v1.4.0...v1.5.0) (2026-07-24)',
    )
  })

  it('the release zips: publishing a release type-checks, builds the chrome, firefox and edge zips and attaches them', () => {
    const release = lines('.github/workflows/release.yml')
    inOrder(
      release,
      'release:',
      'types: [published]',
      'workflow_call:',
      'workflow_dispatch:',
      'jobs:',
    )
    runsOnBun('.github/workflows/release.yml')

    const build = job('.github/workflows/release.yml', 'build')
    inOrder(
      build,
      "if: ${{ github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main' }}",
      'run: bun install --frozen-lockfile',
      'run: bun run typecheck',
      'run: bun run zip:chrome',
      'run: bun run zip:firefox',
      'run: bun run zip:edge',
      'name: release-zips',
    )
    // The release-zips upload step, and only it, so the store-zips step's identical line cannot
    // satisfy the check.
    const upload = build.slice(build.indexOf('name: release-zips') - 2)
    const uploadStep = upload.slice(0, upload.indexOf('- name: Upload store submission artifacts'))
    expect(uploadStep).toEqual(
      expect.arrayContaining([
        'uses: actions/upload-artifact@v7',
        'path: dist/refined-github-projects-*.zip',
        'if-no-files-found: error',
      ]),
    )

    // Only this job gets write access, and it attaches the zips the build job uploaded.
    const attach = job('.github/workflows/release.yml', 'upload-release-assets')
    expect(attach).toEqual(
      expect.arrayContaining([
        'needs: build',
        "if: ${{ github.event_name != 'workflow_dispatch' || inputs.tag_name }}",
        'contents: write',
        'name: release-zips',
        'uses: softprops/action-gh-release@v3',
        'tag_name: ${{ inputs.tag_name || github.ref_name }}',
        'files: release-zips/*.zip',
      ]),
    )
    expect(release.filter((l) => l === 'contents: write')).toHaveLength(1)
  })

  it('store submission sends the chrome zip to the Chrome Web Store and the firefox zip with its sources zip to Firefox Add-ons', () => {
    const file = '.github/workflows/release.yml'
    const stores = job(file, 'build')
    expect(stores).toEqual(
      expect.arrayContaining([
        'name: store-zips',
        'dist/*-chrome.zip',
        'dist/*-firefox.zip',
        'dist/*-sources.zip',
      ]),
    )

    const chrome = job(file, 'submit-chrome')
    expect(chrome).toEqual(
      expect.arrayContaining([
        'needs: build',
        "if: ${{ github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main' }}",
        'id-token: write',
        'name: store-zips',
        'uses: google-github-actions/auth@v3',
        'workload_identity_provider: ${{ secrets.GCP_WORKLOAD_IDENTITY_PROVIDER }}',
        'service_account: ${{ secrets.GCP_SERVICE_ACCOUNT }}',
        'token_format: access_token',
        'access_token_scopes: https://www.googleapis.com/auth/chromewebstore',
        'bunx publish-extension \\',
        '--chrome-zip dist/*-chrome.zip',
        "DRY_RUN: ${{ github.event_name == 'workflow_dispatch' && !inputs.tag_name }}",
        'CHROME_API_VERSION: v2',
        'CHROME_PUBLISHER_ID: ${{ secrets.CHROME_PUBLISHER_ID }}',
        'CHROME_EXTENSION_ID: ${{ secrets.CHROME_EXTENSION_ID }}',
        'CHROME_SERVICE_ACCOUNT_ACCESS_TOKEN: ${{ steps.gcp_auth.outputs.access_token }}',
      ]),
    )
    expect(chrome.join('\n')).not.toContain('firefox')
    expect(chrome.join('\n')).not.toMatch(
      /CHROME_(?:CLIENT|REFRESH_TOKEN|SERVICE_ACCOUNT_PRIVATE_KEY)/,
    )

    const firefox = job(file, 'submit-firefox')
    expect(firefox).toEqual(
      expect.arrayContaining([
        'needs: build',
        "if: ${{ github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main' }}",
        'name: store-zips',
        'bunx publish-extension \\',
        '--firefox-zip dist/*-firefox.zip \\',
        '--firefox-sources-zip dist/*-sources.zip',
        "DRY_RUN: ${{ github.event_name == 'workflow_dispatch' && !inputs.tag_name }}",
        'FIREFOX_EXTENSION_ID: ${{ secrets.FIREFOX_EXTENSION_ID }}',
        'FIREFOX_JWT_ISSUER: ${{ secrets.FIREFOX_JWT_ISSUER }}',
        'FIREFOX_JWT_SECRET: ${{ secrets.FIREFOX_JWT_SECRET }}',
      ]),
    )
    expect(firefox.join('\n')).not.toContain('chrome')

    // Every stored credential/identity is read from secrets; none is written into the file.
    const secretLines = [...chrome, ...firefox].filter((l) =>
      /^(?:CHROME_PUBLISHER_ID|CHROME_EXTENSION_ID|FIREFOX_\w+|workload_identity_provider|service_account):/.test(
        l,
      ),
    )
    expect(secretLines).toHaveLength(7)
    for (const l of secretLines) expect(l).toMatch(/^[\w_]+: \$\{\{ secrets\.\w+ \}\}$/)
  })

  it('the token is kept only in extension storage and nothing relays it or sends telemetry', () => {
    // test/docs.test.ts already pins the fetch site, who reads patStorage, the storage keys, the
    // permissions and every host literal. This adds what it does not: no synced storage, the token
    // leaves its owner only as the input of validateToken, and the manifest is built by one file.
    const source = (readdirSync(resolve(process.cwd(), 'src'), { recursive: true }) as string[])
      .map(String)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'))
      .map((f) => ({ file: `src/${f}`, code: text(`src/${f}`) }))
    // A partial scan would let the checks below inspect almost nothing: the files they are about
    // must be in it.
    expect(source.map((s) => s.file)).toEqual(
      expect.arrayContaining([
        'src/lib/gql.ts',
        'src/lib/storage.ts',
        'src/entries/background.ts',
        'src/entries/content/index.tsx',
      ]),
    )

    // `sync:` would copy the token to the browser account, `managed:` and `session:` are not "local".
    for (const { file, code } of source) {
      expect(
        code.match(/['"`](?:sync|managed|session):|storage\.(?:sync|managed|session)\b/)?.[0],
        `${file} stores outside storage.local`,
      ).toBeUndefined()
    }
    // The Authorization header is built in one place, so the token is sent to one request.
    expect(
      source.filter(({ code }) => /\bBearer\b|\bAuthorization\b/.test(code)).map((f) => f.file),
    ).toEqual(['src/lib/gql.ts'])

    // No reply carries the token back: the only `token` in the message map is validateToken's input.
    const messages = text('src/lib/messages.ts')
    const protocol = messages.slice(messages.indexOf('export interface ProtocolMap'))
    expect(protocol.match(/\btoken\b/g)).toHaveLength(1)
    expect(protocol).toContain('validateToken(input: { token: string }): GqlResult<TokenInfo>')
    const info = messages.slice(
      messages.indexOf('export interface TokenInfo'),
      messages.indexOf('export interface ProtocolMap'),
    )
    expect(info).not.toMatch(/\btoken\b/)

    // The token's key stays in extension storage (docs.test.ts bans localStorage).
    expect(text('src/lib/storage.ts')).toContain(
      "export const patStorage = storage.defineItem<string | null>('local:pat'",
    )

    // The manifest can reach exactly the two GitHub hosts: the host_permissions list, and the
    // pages the content script matches.
    const hosts = /host_permissions: \[([^\]]*)\]/.exec(WXT)?.[1] ?? ''
    expect(hosts.split(',').map((h) => h.trim().replace(/^'|'$/g, ''))).toEqual([
      'https://api.github.com/*',
      'https://github.com/*',
    ])
    for (const m of text('src/entries/content/index.tsx')
      .match(/matches: \[([^\]]*)\]/)![1]
      .split(',')) {
      expect(m.trim()).toMatch(/^'https:\/\/github\.com\//)
    }
    expect(text('PRIVACY.md')).toMatch(/There is \*\*no proxy\*\*, \*\*no relay\*\*/)
  })
})
