# 0086: Shared rendering conventions

## Status

Accepted. Records existing behavior; no executable change.

## Context

Renderers share identity, spacing, contrast and text conventions across preview and export.

## Decision

### `packages/shared-blocks/src/chart-svg.ts`

- `chartLegend`: Each row is one text run anchored at the centre, so the browser or PDF renderer
  places the real glyphs in any font: entries cannot collide and the row stays centred. A rect
  swatch would need the text measured first, so the swatch is a bullet in the same run. The bullet
  is in every bundled font's Latin set; Typst sets a whole run in a fallback font when one glyph is
  missing, which a square such as U+25A0 triggers.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified. The comment did not identify a Typst version, font files or retained
  rendering fixture for that fallback observation.

- `renderCartesianChartSvg`: Label extents are estimated at the 16-unit base size, since SVG text
  cannot be measured here.

### `packages/shared-blocks/src/child-records.ts`

- `ChildRecord`: A reference into renderer data, including fields such as matchId and itemIds. IDs
  stay unknown until boundary validation, because persisted data is untrusted.

- `visit`: An empty, unauthored back has no record. A supplied backId also denotes an authored empty
  face; populated back content always requires it.

### `packages/shared-blocks/src/color-math.ts`

- `ensureContrast`: Return the closest WCAG-safe version of a foreground by moving only OKLCH
  lightness. Both directions are considered because a mid-tone background can make the direction
  implied by the starting luminance impossible. Black/white are a last-resort gamut fallback.

### `packages/shared-blocks/src/content-density.ts`

- `countWordsInHtml`: Replace tags with spaces to avoid merging adjacent text nodes.

### `packages/shared-blocks/src/i18n/strings.ts`

- `en.scormResumePositionPrefix` and `en.deckResumePositionPrefix`: The resume prefix is its own
  line inside the heading. Layout drops a trailing ordinary space there, and NVDA then reads
  "6:Build"; a non-breaking space survives.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified. `packages/shared-blocks/src/i18n/__tests__/strings.test.ts`,
  "distinguishes page and module visits from actual completion in both locales", pins the
  non-breaking separator strings, not live NVDA speech.

- `fr`: French puts a non-breaking space before a colon; the cue's colon must not wrap alone.

### `packages/shared-blocks/src/lib/external-link-utils.tsx`

- `externalLinkIndicatorHtml`: Insert the generated new-tab indicator only after sanitizeHtml has
  admitted the link's authored content. Provide both the visual icon and screen-reader text so
  learners can know that activation opens another tab; the original rule cites W3C technique G201.

### `packages/shared-blocks/src/lib/file-link-utils.ts`

- `annotateFileLinks`: Run file-link annotation only on sanitized HTML. Add the file type when the
  link text does not already name it, so a screen-reader user navigating by links can identify the
  download before activation. The original rule cites WCAG 2.1 SC 1.4.1 and 2.4.4.

### `packages/shared-blocks/src/math/render-math.ts`

- `html`: Native MathML paints once without requiring the KaTeX HTML stylesheet.

- `renderMath`: Wrap with aria-label so screen readers that don't parse MathML still get a readable
  string. Keep authored source readable if rendering fails, in every course language.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

- `renderMathSpeech`: Generate a human-readable speech string from LaTeX using KaTeX's a11y contrib.
  Returns null if generation fails (invalid LaTeX, etc.). The caller falls back to MathML only.

### `packages/shared-blocks/src/section-gap.ts`

- `sectionGapScale`: Resolve design.sectionGap through sectionGapScale as a reading-scale
  multiplier. Normalize historical pixel values against the 48px default. Preview and export must
  share this owner: independent calculations previously produced different spacing for the same
  stored value.

- `sectionGapCssValue`: Keep reading-rhythm.css in the shared-blocks.css import chain.
  sectionGapCssValue depends on --praxity-space-section; without it the calc declaration is invalid
  and the browser drops it.

### `packages/shared-blocks/src/table-sizing.ts`

- `measure`: Layout widths ignore entrance/ancestor transforms. Allow for integer rounding.

### `packages/shared-blocks/src/themes/resolve-design-tokens.ts`

- `resolveDesignTokens`: Cap dark-mode syntax-role chroma below 0.12 to leave room for sRGB
  rounding; keep the source hue.

### `packages/shared-blocks/src/viewer/MantineIslandProvider.tsx`

- `MantineIslandProvider`: Semantic colors must always be registered: blocks use color="success"
  etc., and an unregistered name makes Mantine variants degenerate (white-on-light badge text,
  caught by axe). Shade 6+ is dark enough for AA text on shade 0.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

### `packages/shared-blocks/src/viewer/completion-effects.ts`

- `createCompletionEffects`: Keep Continue controls focusable with aria-disabled and show one
  blocking reason inside the visible navigation band. A sibling reason became a body grid item;
  hiding the whole navigation removed it in minimal mode. CSS-only proxy reveal left the native
  hidden attribute in place. Navigation must read the engine gate independently of presentation.
  This records the decision dated 2026-10-01; the original comment reported browser checks in three
  engines and no live screen-reader speech check.

### `packages/shared-blocks/src/viewer/glossary-focus-return.ts`

- `rememberGlossaryFocusReturn`: Native new tabs do not consistently restore the originating link in
  Firefox.

  Evidence: `packages/export-pipeline/tests/deck/glossary-return-focus.spec.ts`, `${mode} ${source}
  glossary tab returns focus to its trigger`, checks the return policy.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified. Native Firefox behavior without the recovery helper is not independently
  established by that test.

- `onReturn`: Firefox can reset focus to BODY after the window's return events.

  Evidence: `packages/export-pipeline/tests/deck/glossary-return-focus.spec.ts`, `glossary return
  survives a late BODY reset with ${state} popover`, injects the reset to pin recovery. Evidence:
  the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified. The test does not establish that Firefox generates the reset.

### `packages/shared-blocks/src/viewer/inline-tooltips.ts`

- `hide`: Removing a focused popover fires focusout synchronously in Chromium. Clear ownership
  before removal so dismissal cannot re-enter and lose the trigger.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

- `initInlineTooltips`: Click binds to each trigger, not to body: Chromium exposes an element with a
  click listener as clickable, and every descendant inherits that, so NVDA said "clickable" before
  ordinary course content. Keyboard and hover stay delegated.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified. The deleted comment did not record Chromium/NVDA versions or a speech
  transcript.

### `packages/shared-blocks/src/viewer/navigate-page.ts`

- `pageHref`: Build published page links through pageHref and keep them relative when there is no
  base path. Root-absolute links resolve against the filesystem or site root for file exports and
  subdirectory hosting, where they can miss the exported page.

### `packages/shared-blocks/src/viewer/print-focus-return.ts`

- `capture`: Media entry and beforeprint can both arrive. Keep the first capture: Firefox blurs
  print-hidden controls to BODY between these events.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified. `packages/shared-blocks/src/viewer/print-focus-return.a11y.md` records the
  capture policy and historical Chromium event-order observations, without a Firefox reproduction.

### `packages/shared-blocks/src/viewer/scroll-into-view.ts`

- `scrollElementIntoView`: Native smooth scrolling has no duration control; learner motion must stay
  under 300 ms.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

- `updatePageScrollPadding`: In the `steps` layout the Previous/Next bar's measured height, plus
  the heights of the scroll line and fade the bar draws above itself when they are shown, plus
  `--praxity-scroll-overlay-end` (the review toolbar in review output), goes to
  `--praxity-page-nav-clearance`. That variable is the `scroll-margin-block-end` of content inside
  `#main-content`, and the page's `scroll-padding-block-end` is 0. With scroll padding, Chromium
  scrolled the page when Tab moved focus onto the sticky bar's own Previous and Next links.
  `bottomBar` has the same sticky bar but keeps scroll padding: this was measured for `steps` only.

  The content margin rule has zero specificity, so any component rule that sets
  `scroll-margin-block` or `scroll-margin-block-end` replaces it. Such a rule must add
  `var(--praxity-page-nav-clearance, 0px)`, as the assessment feedback, Retry and Continue rule in
  `packages/shared-blocks/src/blocks/shared-blocks.css` does.

  Evidence, in `packages/export-pipeline/tests/a11y/`:
  - `steps-layout.spec.ts`, "tabbing to Back and Next does not scroll the page": with scroll
    padding, Chromium moved `scrollY` from 600 to 1013 at 1280x800 and to 992 at 390x844; with the
    content margin it stays at 600.
  - `steps-layout.spec.ts`, "the last control in the page is not covered by the bar" and the two
    Tab journeys (a link partway through long prose, the last link in an opened accordion): the
    focused control ends above the bar.
  - `sidebar-feedback-visibility.spec.ts`, "T38 review steps bar": feedback, Retry and Continue
    stay clear of the bar, and of the line and fade above it, after Check.
  - `steps-layout.spec.ts`, "Tab to a link sitting just under the fade scrolls it clear": the
    focused link and its focus ring end above the fade.

## Sources

The comments and corresponding implementations in the files named above at commit
`bed54f6109aa4ae868c981f53233a5ee9c5afdd7`. These record the existing rationale;
they are not new platform measurements or a new accessibility conformance claim.

## Consequences

Changes to these owners must preserve the stated behavior or replace this record with
the reason for changing it. Comment removal alone does not establish new browser or
assistive-technology evidence.
