# Refined GitHub Projects

<p align="center">
  <strong>Bulk-edit GitHub Projects from the table you are already looking at.</strong>
</p>

<p align="center">
  <a href="https://github.com/fathiraz/refined-github-projects/releases"><img src="https://img.shields.io/github/v/release/fathiraz/refined-github-projects?style=for-the-badge" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue?style=for-the-badge" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/bun-000000?style=for-the-badge&logo=bun&logoColor=white" alt="bun" />
  <!-- COVERAGE_BADGE_START --><img src="https://img.shields.io/badge/coverage-96.76%25-brightgreen?style=for-the-badge" alt="Coverage" /><!-- COVERAGE_BADGE_END -->
</p>

<p align="center">
  <em>Inspired by <a href="https://github.com/refined-github/refined-github">refined-github</a> — the gold standard for browser extensions that fix what GitHub won't.<br/>
  ⚡ 90% built with multiple AI agents. By fathiraz. · <a href="https://fathiraz.github.io/refined-github-projects/">Website &amp; docs</a> · <a href="CHANGELOG.md">Changelog</a></em>
</p>

Refined GitHub Projects v2 adds an adaptive Primer React selection bar and command palette (matching GitHub's light and dark themes) directly inside the GitHub Projects V2 table view. Tick rows, pick what to change, see what it will write, then apply. Writes go out one at a time with your own token. There is no backend.

<p align="center">
  <img src="docs/images/demo.gif" alt="Refined GitHub Projects v2.0 walkthrough showing row selection, Cmd+K command palette, staged multi-field diff, 500 ms queue, Duplicate with links, and End sprint" width="100%" />
  <br/>
  <sub><a href="docs/images/demo.mp4">Watch / download MP4 (1280×800)</a> · <a href="docs/images/demo.gif">Direct GIF</a></sub>
</p>

<p align="center">
  <img src="docs/images/bar-palette.png" alt="Two rows ticked in a project table, with the selection bar and the field list open" width="100%" />
</p>

Click **Edit fields**, **Mark as**, **Rename**, or **More** on the selection bar — or click the search box / press `⌘K` — to run bulk actions and stage field edits:

<p align="center">
  <img src="docs/images/field-preview.png" alt="A staged Estimate edit reading Estimate → 5 on 2 items, with an Apply to 2 items button" width="100%" />
</p>

Every write runs through one queue card with live progress:

<p align="center">
  <img src="docs/images/queue-card.png" alt="The queue card mid-run, Bulk update, 3 items" width="412" />
</p>

## Features

- **Select** a row, a whole group, or every loaded issue row. Pull requests, drafts and items you cannot read get no checkbox. Once every loaded issue row is ticked, the bar offers **Select all N in this project**, which also takes in pull requests.
- **Edit fields** on every selected item: any text, number, date, single-select or iteration field, plus title, description, a comment, assignees, labels, issue type, parent, blocked by and blocking. Issue type, parent, blocked by and blocking apply to issues only, and the bar says how many selected pull requests will be skipped.
- **Mark** the selection: close (completed or not planned), reopen, lock (with a reason), unlock, pin, unpin.
- **Rename titles** with find and replace (literal or regex), prefix, suffix or a template (`{n}`, `{title}`, `{number}`, `{date}`), with a preview of each new title.
- **Move items (reorder)** to the top, the bottom, or before or after an item you pick.
- **Share out between people (random assign)** across people you pick: balanced, random or round-robin, with a preview of each share.
- **Transfer issues** to another repository of the same owner. Pull requests and items already there are listed as skipped.
- **Duplicate with links (deep duplicate)** one item with its description, assignees, labels, issue type and project fields, and optionally its parent and blocked-by or blocking links.
- **Remove from project (delete)** after a confirm step. The issues themselves stay.
- **Export CSV** of the selected items.
- **Sprint.** The Sprint button in the project header, or the Sprint row at `⌘K`, shows the active sprint's progress, per-project settings and End sprint, which moves the open items to a later iteration you pick.
- **New issue with project fields.** Stage a value for each editable field in GitHub's New issue dialog (also reachable from **More → New issue**); staged fields apply once the issue exists.
- **Row hover card** with an issue's fields, labels, assignees, parent, sub-issues and blocked-by or blocking links.
- **Queue card** with progress, a rate-limit countdown, **Stop**, **Try again**, **Copy errors**, and **Copy failed items**, plus a quick **Reload** button on completion.

## Keyboard shortcuts

`⌘` is `Ctrl` on Windows and Linux. Chords do nothing while you type in a field of the page, `⌘K` included, so GitHub's own keys keep working there; the bar's own input is the exception, where the `⌘` combos still work. Combos with `⇧` need at least one selected row. Bare keys need a selected row too, can be turned off in extension options, and do nothing while you type in a field or hold `⇧` or `Alt`. `⌘⇧⌫` and `⌘⇧V` also do nothing inside a text field, `⌘A` is not taken there, and no shortcut opens anything while the token nudge is showing.

| Keys | Does |
|------|------|
| `⌘K` | Open the palette. Needs no selection. |
| `⌘A` | Select every loaded issue row. |
| `Esc` | Go back to the field list, from any focus inside the palette; from the field list, close the palette; with no palette open, clear the selection. |
| `⌘⇧E`, `⌘⇧B`, `⌘⇧K`, `E` | Open the field list |
| `⌘⇧R`, `R` | Open Rename titles |
| `⌘⇧J`, `O` | Open Reorder items |
| `⌘⇧A`, `A` | Open Random assign |
| `⌘⇧X`, `⌘⇧O`, `⌘⇧F`, `C`, `P`, `M` | Open Mark (close, reopen, pin, lock) |
| `⌘⇧L`, `L` | Open the Lock step |
| `⌘⇧M`, `T` | Open Transfer issues |
| `⌘⇧D`, `D` | Open Deep duplicate, with exactly one item selected |
| `⌘⇧V` | Export CSV |
| `⌘⇧⌫`, `Delete`, `D` | Open the Delete confirm step (`D` does this only with two or more items selected) |

## Where it fits

### Why not just `gh` or an AI agent?

`gh` and the GitHub API can do every write this extension does, and an AI agent can drive them for you.
Use them for automation: scheduled sprint rollovers, cross-project changes, scripts you keep in a repo.

Use Refined GitHub Projects for hands-on work in the table you are looking at:

- **Select by sight.** Tick rows or whole groups in your current filtered, grouped view. No query, no item ids.
- **See it before it happens.** Field edits, renames, assignments, deletes and transfers show what they will write and to how many items before you apply. Delete and transfer act only on the items you reviewed. Mark and Reorder act on the click, and the queue card shows each write.
- **Safe by default.** One write at a time, and it waits out GitHub's `Retry-After`. Stop halts queued writes; Try again re-sends only what failed.
- **Fast and free.** A few keystrokes. No prompt, no terminal, no AI tokens.
- **Private.** Your token stays in the extension. Your board never goes to an AI provider or a server.

## Install

<p align="center">
  <a href="https://chromewebstore.google.com/detail/refined-github-projects/ljkfilkmedkcpckabpeeiacjefhnlplg">
    <img src="docs/images/chrome-webstore.png" alt="Available in the Chrome Web Store" height="58" />
  </a>
  &nbsp;&nbsp;&nbsp;
  <a href="https://addons.mozilla.org/en-US/firefox/addon/refined-github-projects/">
    <img src="docs/images/firefox-addon.svg" alt="Get the Add-on for Firefox" height="58" />
  </a>
</p>

| Browser | Install |
|---------|---------|
| Chrome (Manifest V3) | [Chrome Web Store](https://chromewebstore.google.com/detail/refined-github-projects/ljkfilkmedkcpckabpeeiacjefhnlplg) |
| Firefox (Manifest V2) | [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/refined-github-projects/) |
| Edge (Manifest V3) | Download the Edge zip from [Releases](https://github.com/fathiraz/refined-github-projects/releases) and extract it. Open `edge://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the folder. |

### Add your token

1. [Create a classic token](https://github.com/settings/tokens/new?scopes=project,read:org,repo&description=Refined+GitHub+Projects). The link ticks the three scopes below and names the token.
2. Click the extension icon (the setup page also opens on first install), paste the token and click **Save token**.

| Scope | Why |
|-------|-----|
| `project` | Write to project items and fields |
| `read:org` | Read organization projects |
| `repo` | Edit issues, labels and assignees |

The token is stored on your device, in the extension's own storage. See [PRIVACY.md](PRIVACY.md).

### Install with an AI agent

Paste this into your coding agent:

```text
Install Refined GitHub Projects in the user's browser.
Chrome: https://chromewebstore.google.com/detail/refined-github-projects/ljkfilkmedkcpckabpeeiacjefhnlplg
Firefox: https://addons.mozilla.org/en-US/firefox/addon/refined-github-projects/
Edge: download the Edge zip from https://github.com/fathiraz/refined-github-projects/releases,
extract it, then load it unpacked at edge://extensions with Developer mode on.
Then tell the user to create a token with the project, read:org and repo scopes and paste it
into the extension under "Save token". Never ask them to share the token with you.
```

## Architecture

```text
page (content script)  --message-->  background worker  --fetch + token-->  api.github.com
```

- **The background owns the token and every request.** The content script never calls GitHub. It sends a message, and the background worker's `fetch` to `api.github.com/graphql` is the only call to GitHub. The token never reaches the page.
- **Light DOM.** The bar, palette, queue card and hover card mount once, in one React root on the page, styled with Primer. Two `MutationObserver`s re-mount the parts that live inside GitHub's own markup when GitHub re-renders it: one the row, group and header checkboxes and the Sprint button, the other the staged-fields section of the New issue dialog.
- **One write at a time, 500 ms apart.** Every write goes through one queue (`enqueueWrites`). A rate limit pauses it for GitHub's `Retry-After`, and a request that hangs for 30 seconds fails that item instead of freezing the queue. After Stop, nothing more is sent, but a request already in flight still completes.
- **No telemetry.** No analytics, no crash reports, no server of ours.

## Development

```bash
bun install
bun run dev            # WXT dev server with hot reload
bun run test           # vitest
bun run typecheck
bun run build:chrome   # dist/chrome-mv3
bun run build:firefox  # dist/firefox-mv2
bun run build:edge     # dist/edge-mv3
```

Load the build folder at `chrome://extensions` or `edge://extensions`, or load the Firefox build at `about:debugging`. [CONTRIBUTING.md](CONTRIBUTING.md) covers the layout and the rules for writes.

## Test coverage

<!-- COVERAGE_REPORT_START -->

![Code Coverage](https://img.shields.io/badge/Code%20Coverage-97%25-success?style=flat)

Package | Line Rate | Branch Rate | Health
-------- | --------- | ----------- | ------
main | 97% | 94% | ✔
**Summary** | **97%** (999 / 1027) | **94%** (873 / 933) | ✔

<!-- COVERAGE_REPORT_END -->

## License

MIT © [fathiraz](https://github.com/fathiraz). Built on [WXT](https://wxt.dev/), [Primer](https://primer.style/) and [TanStack](https://tanstack.com/).
