# 0043: Export test bundle budgets

## Status

Accepted. Records existing size allowances; no budget change.

## Context

Bundle budgets were raised as working features added code. The owner required size optimisation after functional work, with measured headroom rather than a cap that blocks the feature. Earlier measurements explain the current literals; they are not new limits.

## Decision

In `packages/export-pipeline/src/__tests__/bundle-viewer.test.ts`:

- `HOST_GZIP_BUDGETS` retains these measured gzip bytes and allowances: standalone 13,274 plus 1 KiB; Electron preview 16,572 plus 1 KiB; xAPI 16,908 plus 1 KiB after #76; SCORM 1.2 24,121 plus 2 KiB; SCORM 2004 15,968 plus 2 KiB. Round allowances up to 256 bytes. The SCORM allowances follow the owner's 2026-10-24 decision in #42.
- `LOGIC_INITIAL_RAW_CEILING` retains the owner's 2026-10-11 allowance for learner-state lifetime handling. `NAV_INITIAL_GZIP_CEILING` retains the 2026-10-16 allowance after reporting-destination types changed minified names and moved the measured gzip size from 12,287 to 12,288 bytes. On 2026-12-15 the loader and navigation closure measured 13,338 gzip bytes after the loader learned to load the page progress island eagerly and optionally and to skip it on file launches (27 bytes); main measured 13,311 against the 13,312 ceiling, so the ceiling rose by one 256-byte step to 13,568 (13.25 KiB). After the loader moved the progress download outside the readiness batch, the closure measured 13,332 gzip bytes the same day, still over the old ceiling, so the step stays.
- `budgets the entire highlight initial JS closure with default navigation` measures page and deck output separately. Earlier page/deck measurements were 43,137/135,602 and 39,577/131,639 gzip bytes, with earlier caps of 36,864/129,024. Recovery measured 138,176 for the deck; group rollback measured 44,590 for the page; activation measured 48,487/141,555. These received 1 KiB, rounded up to 256 bytes. The later 142,663-byte deck measurement and 49,741-byte page measurement after SCORM commit refusal received 2 KiB under the owner's size rule.
- `budgets the full distractor no-gesture closure and each support variant` keeps its full dependency closure. The existing closure includes `@noble/hashes`.
- `removes old generated islands but preserves hand-maintained files` also checks CSS and initial-load budgets. Its `viewerCss`, `deckCss` and `session` assertions own the following measurements, respectively. Shared CSS measured 31,871 gzip bytes on 2026-10-19 and keeps its 33,024 cap. Deck focus rings measured 2,845; the outcome-owner refactor measured 2,480. Download generators remain packaged for offline use but count only after a download gesture.
- In `removes old generated islands but preserves hand-maintained files`, the `islandFiles` loop's `island-rating` branch owns the reflection-journal and rating allowance. The rating owner measured 4,217 raw bytes and its closure 16,636 on 2026-10-18, after an 18 KiB allowance was approved on 2026-10-17.
- In that same test, the `islandFiles` loop's `island-page-progress` branch owns the page progress allowance. The island is built without code splitting, like highlight, so its closure holds only what it uses. Its closure measured 18,058 raw bytes on 2026-12-15; most of it is the progress rule's current-answer readers, including the `@noble/hashes` signature check, and the Self-check lifetime helpers. Adding 1 KiB and rounding up to 256 bytes gives 19,200 bytes (18.75 KiB). The review fixes the same day (local ticks, merged saves, the live bar check) brought it to 18,977 raw bytes, inside the cap. The final review fixes (latest-event readings, the rendered-box and full-scroll end rules, skipping launches without a learner) brought it to 19,234 bytes, 34 over, so the cap rose by one 256-byte step to 19,456 bytes (19 KiB). The outline marks (painting page rows, lesson rows and the Steps strip, moved from the navigation island) brought it to 20,031 bytes, 575 over, so the cap rose by three 256-byte steps to 20,224 bytes (19.75 KiB). Painting pages without tracking facts and repainting after a back-forward cache restore brought it to 20,210 bytes, inside the cap. From the same change the island loads on every page that shows the course outline. A sidebar page that loaded no script before now carries the page config and the loader tag: about 15,100 raw and 4,450 gzip bytes more HTML per page (measured on a three-page sidebar course with the top bar and reading support off), plus the cached loader (2,578 gzip) and island (8,068 gzip). No byte cap covers page HTML, so none changed.
- In that same test, the `islandFiles` loop's `island-highlight` branch owns the focus-restoration and submission-timer allowances. Focus restoration moved 25,209 to 27,750 raw bytes; add 1 KiB and round up to 256 bytes without changing full page/deck caps. Submission timer cleanup in #78 measured 26,257 raw bytes; the current assertion caps this closure at 28,928 bytes.
- That test's `logicBytes` assertion uses `LOGIC_INITIAL_RAW_CEILING`. Check scrolling with shared outcomes measured 30,343 raw bytes; adding 1 KiB and rounding up to 256 bytes gives the current 30,976-byte ceiling.
- That test's `narrationGzipBytes` and `assessmentGzipBytes` assertions own the recovery-related measurements of 82,156 and 256,599 gzip bytes in the narration and assessment island closures. Adding 1 KiB and rounding up to 256 bytes gives the current strict upper bounds of 83,200 and 257,792 bytes.
- `isolatedViewerSources` uses a separate package-layout copy so hash tests cannot race live builds. Workspace symlinks resolve to the original repository; compare their inputs to corresponding copies in the isolated tree. The SCORM 2004 test adapter retains Moodle's 64,000-character suspend-data limit.

In `packages/export-pipeline/src/__tests__/html-gen.test.ts`, `adds optional course CSS only when used and stays within its incremental budget` shares the 31,871-byte measurement and 33,024-byte cap. It separately checks the incremental cost of course decoration.

Source: the comments, budget literals and tests at Studio commit `bed54f6109aa4ae868c981f53233a5ee9c5afdd7`, including the owner dates and public PR references above.

## Consequences

Keep full dependency closures and offline operation when optimising. Deferred optimisation remains backlog work; removing comments does not lower a budget or excuse a failing check.
