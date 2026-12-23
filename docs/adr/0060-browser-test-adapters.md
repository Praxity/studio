# 0060: Browser test adapters

## Status

Accepted. Records test-adapter decisions; no executable code change. Browser editor cases are retired as of 2026-11-22. Their rationale remains below; Read, review and inspection cases remain current.

## Context

Browser tests need native engine behaviour while controlling races at external boundaries.

## Decision

### e2e/browser-editor/accessibility.spec.ts

- `test`: Prepare before listening: browser projects must not rewrite each other's active lesson.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

### e2e/browser-editor/canvas-accessibility-review.spec.ts

- `geometry`: One browser task measures both boxes; a save reply cannot split the observation.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.
- `finishRefresh`: Focus blur closes the field; keep Read Updating across the pointer gesture.
  Author-panel pointer blur waits for activation so flow shrink cannot move its target.

### e2e/browser-editor/canvas-flow.spec.ts

- `openField`: The product's body ResizeObserver was registered first. Read its chosen flow layout,
  before later caret reveal or the author's own scrolling changes these inputs.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.
- `moved`: One layout snapshot avoids mixing Firefox viewport reads from different frames.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.
- `builds`: Chromium's closed native figure name is empty. Screen-reader acceptance is checked
  separately.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

### e2e/browser-editor/canvas-prose.spec.ts

- `[kindIndex, text, code, message]`: Captured artifact URLs are immutable. Wait for the saved-page
  revision before reload.
- `initial`: Outside readers can see T1's capture gap until settlement, see "Durable file journal
  (T1)" in docs/context/architecture.md.

### e2e/browser-editor/canvas-read-pending.spec.ts

- The pointer-navigation test: Native context menus and Windows Firefox autoscroll consume the next
  pointer click.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

### e2e/browser-editor/canvas-recovery.spec.ts

- `edit`: Fulfilled document fixtures have no remote IP; Chromium otherwise blocks loopback assets.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.
- `project`: Playwright routing doesn't expose browser-added Fetch Metadata.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

### e2e/browser-editor/canvas-refresh-review.spec.ts

- `projectWith`: Playwright routing doesn't expose browser-added Fetch Metadata.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.
- `failed`: Read focus through the native getter; Playwright's own check may see the clobbered name.

### e2e/browser-editor/canvas-refresh.spec.ts

- `buttons`: WebKit's locator engine itself uses the clobbered method. Read through the native API.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

### e2e/browser-editor/canvas-reveal.spec.ts

- `bottom`: Use whole pixels so native window-scroll rounding cannot consume the 8px gap.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

### e2e/browser-editor/canvas-text.spec.ts

- `response`: Fulfilled document fixtures lack an IP address for Chromium's loopback check.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.
- `projected`: Fulfilled document fixtures lack an IP address for Chromium's loopback check.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.
- `paragraphId`: Redirect-chain routing is engine-specific; navigate directly after admission for
  the fixture.

### e2e/browser-editor/canvas.spec.ts

- `referrers`: Route interception applies to the first URL of a redirect chain. Admit first, then
  navigate to the captured document so the hostile response is exercised.
- `old`: A fresh navigation retains tab-scoped storage without Firefox's same-document reload race.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

### e2e/browser-editor/global-setup.ts

- `drainRoutes`: Route handlers can still need Studio after the test's final assertion.
- `startJourney`: Retain the build and authored test files as evidence; never copy the ready URL to
  disk.

### e2e/browser-editor/playwright.config.ts

- `defineConfig`: CI's default dot reporter prints failures only at the end, so a step timeout hid
  them.

### e2e/browser-editor/review-composer.spec.ts

- `duplicate`: Without Web Locks each tab persists its own copy; Duplicate tab copies that store.
- `[key, raw]`: A browser's Duplicate tab copies sessionStorage, not the shared localStorage.
  Restore the real tab-only snapshot after the first tab acknowledges.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

Sources: the named symbols and their comments at commit
`bed54f6109aa4ae868c981f53233a5ee9c5afdd7`, with the corresponding
interface tests in `apps/cli/src/` and browser and tooling tests in
`apps/cli/e2e/` and `apps/cli/scripts/`. Paths above are relative
to `apps/cli/`. These records preserve the existing rationale; they do
not establish new platform guarantees.

## Consequences

Changes to these owners must preserve the recorded admission, lifecycle and
platform constraints. Keep checks at their owning interfaces when refactoring.
