# Source accessibility audit boundaries

## Status

Accepted. Existing behaviour recorded during comment removal.

## Context

Source checks provide author guidance without rendering the course. Their results must preserve source privacy and must not imply browser or assistive-technology conformance.

## Decision

- `apps/cli/src/main/accessibility/checker.ts`, `checkCourseAccessibility`: Accessibility checker for Praxity courses. Performs fast, browser-free checks on authored pages, blocks, assets, and design tokens. Rendered-output and assistive-technology testing are separate evidence and are never inferred from silence here.
- `apps/cli/src/main/accessibility/checker.ts`, `checkBlockAccessibility`: Cast to string, legacy block types (mcq, narrative, etc.) may still exist in persisted course data even though they're removed from BlockType.
- `apps/cli/src/main/accessibility/checker.ts`, `checkLinkTextInHtml`: Not every block's content is HTML: a self-check's is its structured prompt.
- `apps/cli/src/main/accessibility/checker.ts`, `checkConsecutiveHeadings`: Flag two consecutive headings with no body content between them. Intentionally walks only top-level blocks (not deep), containers like tabs/accordion provide semantic separation, so headings inside them are in a different visual context.
- `apps/cli/src/main/accessibility/gif-flash-detector.ts`, `MAX_GIF_ANALYSIS_BYTES`: Per-GIF live storage: four RGBA canvases, the largest decoded frame and interlace scratch, parser estimate and fixed LZW tables. Frames decode serially.
- `apps/cli/src/main/accessibility/gif-flash-detector.ts`, `MAX_FRAME_WORK_PIXELS`: The historical source comment records a review measurement of 5.7 seconds for 26 million frame pixels. The 200-million-pixel work ceiling bounds pathological files and loop replay; its original estimate was roughly 44 seconds at that measured rate. This is historical motivation, not a new benchmark. MAX_FRAMES also bounds tiny-frame metadata/sample work.
- `apps/cli/src/main/accessibility/gif-flash-detector.ts`, `analyzeGifFlashes`: Conservative WCAG 2.3.1 warning heuristic, not a conformance measurement. It composites GIF disposal frames and flags four general-luminance flashes in any one-second window when opposing >=0.10 luminance changes overlap at least 25% of sampled asset pixels. It does not implement the red-flash formula or the rendered 10-degree visual-field area, and can miss background-dependent transparency, sub-25%-of-asset flashes, and files above the safety caps. Export blocks detected threshold exceedances as a precaution; this does not establish conformance for animations the heuristic does not flag.
- `apps/cli/src/main/accessibility/gif-flash-detector.ts`, `analyzeGifFlashes`: A complete flash must have both transitions inside the window.
- `apps/cli/src/main/accessibility/gif-flash-detector.ts`, `findFlashingGifSources`: Serial reads/decode keep one GIF working set live; each GIF has its own budget.
- `apps/cli/src/main/accessibility/retrieval-sheet-advice.ts`, `checkRetrievalSheetAccessibility`: Author review only; issues contain locations and fixed copy, never authored excerpts.
- `apps/cli/src/main/accessibility/retrieval-sheet-advice.ts`, `checkRetrievalSheetAccessibility`: Grammar owns blanks, limits and malformed source. Never add advice to a refusal.
- `apps/cli/src/main/accessibility/retrieval-sheet-advice.ts`, `checkRetrievalSheetAccessibility`: The source read can include several pages. Only audit activities on this page.
- `apps/cli/src/main/accessibility/self-check-advice.ts`, `SelfCheckAuditSource`: Editor identities may differ from a fresh source read's transient IDs.
- `apps/cli/src/main/accessibility/self-check-advice.ts`, `maxModelWords`: Review guidance for this comparison task, not authored limits or WCAG failures.
- `apps/cli/src/main/accessibility/self-check-advice.ts`, `checkSelfCheckAccessibility`: Author-only advice. Full Content stays here; results contain codes and locations.
- `apps/cli/src/main/accessibility/self-check-advice.ts`, `checkSelfCheckAccessibility`: A single read may supply several pages. Audit only this page's activities.
- `apps/cli/src/main/accessibility/write-distractors-advice.ts`, `checkWriteDistractorsAccessibility`: Grammar owns quality checks and bounds. Check carries only their fixed copy and locations.
- `apps/cli/src/main/accessibility/write-distractors-advice.ts`, `checkWriteDistractorsAccessibility`: Whitelist numeric bounds, never forward arbitrary diagnostic arguments or source.
- `apps/cli/src/main/accessibility/write-distractors-advice.ts`, `checkWriteDistractorsAccessibility`: Limits and duplicate labels remain publication-refusing grammar errors; only author-option equality is review advice.

## Consequences

Preserve these constraints when changing this area. Sources are the named symbols and their explanatory comments at commit bed54f6, before this comment-only change. The [testing strategy](../context/testing-strategy.md) separates structural checker coverage from rendered output and manual accessibility evidence.
