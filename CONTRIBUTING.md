# Contributing to Refined GitHub Projects

## Dev setup

```bash
bun install
bun run dev            # WXT dev server with hot reload
bun run test           # vitest run (use this, not `bun test`)
bun run typecheck      # tsc --noEmit
bun run lint           # eslint src/
bun run build:chrome   # dist/chrome-mv3
bun run build:firefox  # dist/firefox-mv2
bun run build:edge     # dist/edge-mv3
```

CI runs `bun run test`, `bun run typecheck`, `bun run build:chrome`, `bun run build:firefox` and `bun run build:edge` on every push and pull request.

## Layout

- `src/entries`: the extension's entry points. `background.ts` is the service worker, `content/` mounts the UI into the project table, `popup/` and `options/` are the token setup.
- `src/lib`: logic with no UI. Pure planners (`*-plan.ts`), the GraphQL documents (`github.ts`), the single `fetch` (`gql.ts`), the write queue (`write-queue.ts`), the stores (`*-store.ts`) and the table DOM helpers (`project-table-dom.ts`).
- `src/ui`: React components. Most steps are `*-step.tsx`; the field step is `field-editor.tsx` and Deep duplicate is the dialog in `duplicate-dialog.tsx`. The `Step` union that lists them is in `src/lib/command-bar.ts`.
- `test/*.test.ts`: vitest, in a happy-dom environment. Test data is synthetic: `example-org/example-repo` and `ghp_EXAMPLE0000`. Never use a real token.

## Pull request rules

1. `bun run test` and `bun run typecheck` pass before you submit.
2. **No `Promise.all()` for mutations.** Every GitHub write goes through `enqueueWrites` in `src/lib/write-queue.ts`: one at a time, 500 ms apart, with `Retry-After` honoured.
3. **Content scripts never call GitHub.** The background worker owns the token and every `fetch`. Reach it with a message: add the entry to the `ProtocolMap` in `src/lib/messages.ts` and an `onMessage` handler in `src/entries/background.ts`.
4. **Light DOM only.** Anchor injected UI to ARIA roles and stable attributes, not to CSS class names, and re-mount it idempotently. Use Primer components and Primer CSS custom properties; there is no `sx` prop or `Box`.
5. **Delete and transfer act on the snapshot the user reviewed.** An empty plan never reaches `enqueueWrites`.
6. Commit with a conventional message (`feat:`, `fix:`, `docs:`, `test:`).

> [!CAUTION]
> **Rate-limit safety is non-negotiable.** GitHub can answer concurrent mutations with a
> secondary rate limit or a 403 abuse alert, and may block a token that keeps going.
> Never bypass the queue or its 500 ms pacing.

## The parity matrix

`test/parity.md` has one row per feature of the previous major version, each `present`, `missing` or `cut YYYY-MM-DD`. Change a row in the same pull request that makes it true:

1. Write the test in `test/<file>.test.ts`.
2. Set the row's status to `present` and its proof to `test/<file>.test.ts::<part of a test title>`, or `manual: <check> (<YYYY-MM-DD> pass)` for what only a live board can show.
3. Run `bun run test`. `test/parity.test.ts` fails if the proof names a test that does not exist.

A `cut` needs the owner's approval first, recorded in `APPROVED_CUTS` in `test/parity.test.ts`. Keep the pipe character out of cells.

## Code style

- TypeScript strict; no `any` where avoidable.
- Plain `async`/`await`. Handle errors explicitly and never swallow them; errors cross the background boundary as data, not as thrown `Error`s.
- Match the surrounding code, and add no runtime dependency without discussing it first.
