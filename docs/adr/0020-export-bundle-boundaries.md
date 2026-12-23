# 0020: Export bundle boundaries

## Status

Accepted. Records existing behaviour without changing executable code. The runtime-format entries, added on 2026-12-23, are new behaviour.

## Context

Exported courses run in browsers and LMS frames with different loading, focus and storage constraints. These rules preserve the reasons recorded beside the implementation before comment removal.

## Decision

- Keep pLimit local to asset resolution to avoid adding dependency-resolution requirements to standalone packages. Governed code: `packages/export-pipeline/src/asset-resolver.ts`, `pLimit`.

- Remove an export temp dir reliably. The previous `fs.remove(dir).catch(()=>{})` silently swallowed transient EBUSY/ENOTEMPTY errors from async file-handle release, leaking `praxity-export-*` dirs into the OS temp dir on every export. Native fs.rm with retries handles the transient case; a persistent failure is logged (not fatal; a leaked temp dir must not fail an otherwise-good export). Governed code: `packages/export-pipeline/src/build.ts`, `removeTempDir`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- LOM headers refer to license.txt; never replace an incomplete prepared set silently. Governed code: `packages/export-pipeline/src/build.ts`, `loadSchemaFiles`.

- Every file a viewer manifest references, relative to the assets directory with forward slashes. Copy and verify through this list so a new asset field (as `resume` was) cannot be missed by one consumer. Governed code: `packages/export-pipeline/src/bundle-viewer.ts`, `viewerManifestAssetPaths`.

- Copied legal text contributes to prepared runtime notices and their cache key. Governed code: `packages/export-pipeline/src/bundle-viewer.ts`, `collectSourceFiles`.

- Conservative input inventory, never an entry registry. Include literal data and test-named code too, so moving a bundled input cannot silently retain old assets. Governed code: `packages/export-pipeline/src/bundle-viewer.ts`, `patternSourceFiles`.

- In the island JavaScript build, treat component CSS imports as empty so they do not keep unrelated block modules alive in the island graph or emit duplicate CSS bundles. Governed code: `packages/export-pipeline/src/bundle-viewer.ts`, `bundleViewer`.

- Both launch modes use the self-check-classic.ts core. The ESM wrapper statically imports its IIFE bundle. Governed code: `packages/export-pipeline/src/bundle-viewer.ts`, `bundleViewer`.

- Keep the self-check support closure free of shared chunks retaining unrelated island exports. Governed code: `packages/export-pipeline/src/bundle-viewer.ts`, `bundleViewer`.

- A new entry in the shared split graph changes existing chunk fingerprints. Keep retrieval independent so courses without sheets retain exact assets. Governed code: `packages/export-pipeline/src/bundle-viewer.ts`, `bundleViewer`.

- Only SCORM hosts import the shared classic asset. Other hosts and the shell retain normal imports, so their output has no SCORM dependency or guard. Governed code: `packages/export-pipeline/src/bundle-viewer.ts`, `bundleViewer`.

- Chromium file:// refuses module imports. Keep the same island entries in classic bundles. Governed code: `packages/export-pipeline/src/bundle-viewer.ts`, `bundleViewer`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- HTML compilation must not load the native bundler to discover this asset name. Governed code: `packages/export-pipeline/src/patterns/write-distractors/assets.ts`, `WRITE_DISTRACTORS_STYLESHEET`.

- A nested {type:"module"} file sets module scope, not package ownership. Governed code: `packages/export-pipeline/src/third-party-notices.ts`, `readPackageNotice`.

- Copied presentation needs MIT attribution even without an upstream JS import. Governed code: `packages/export-pipeline/src/third-party-notices.ts`, `collectRuntimeNotices`.

- The `runtime` package puts the pages in `site/` and `course.json` beside it, so a host can serve one folder whole without publishing the answer key. Governed code: `packages/export-pipeline/src/build.ts`, `deployCourseArtifact`.

- `course.json` takes choice wording, option IDs and right answers from the same compiled facts the pages carry, so the host compares the IDs a page saves. Options keep the author's order, because the compiled facts sort them by ID. Governed code: `packages/export-pipeline/src/runtime-course.ts`, `runtimeCourse`.

- `version` in `course.json` is a hash of the finished `site/` files, not the artifact revision. The artifact revision leaves out the host script and the course home address, so two different sites could share it and a host that keeps one folder per version would overwrite a live one. Governed code: `packages/export-pipeline/src/build.ts`, `deployCourseArtifact`.

- ID checks run only for the `runtime` format, so a course that other formats accept keeps exporting. Governed code: `packages/export-pipeline/src/runtime-course.ts`, `runtimeCourse`.

- The `standalone` and `runtime` hosts share one local implementation and save progress in the browser. Governed code: `packages/export-pipeline/template/src/hosts/local-host.ts`, `initializeLocalHost`.

- Each `runtime` page carries `course.json`'s `version` in its deployment settings, so an answer from a page opened before a new version is installed names the wording the learner saw. It is written after the hash is taken, since a file cannot hold its own hash. Governed code: `packages/export-pipeline/src/build.ts`, `versionRuntimeSite`.

- A `runtime` page saves work and unsent answers in the browser under the learner its server named in the page, and sends that name with each answer. The server can then refuse an answer when someone else has signed in, and an unsent answer waits for the learner who gave it. A sign-in that ends early means someone signed out, perhaps to let another person use the computer, so the page drops the answer given after that instead of keeping it under the first learner's name. Governed code: `packages/export-pipeline/template/src/hosts/runtime.ts`, `initializeRuntimeHost`.

- The last learner to open a `runtime` page is recorded in the browser, and a page opened for someone else loads again when it sees a different name. The server's refusal alone isn't enough. It can be lost when the page closes or goes offline, which would leave the second person's answer waiting under the first one's name, and written answers never reach the server to be refused. Governed code: `packages/export-pipeline/template/src/hosts/page-learner.ts`, `followPageLearner`.

- Browsers refill a page's fields when someone presses Back, even when the server sent a new page for a different learner. Chromium skips a field with `autocomplete="off"`. WebKit ignores that on a `textarea` or `select` and looks at its form, so one without a form joins a hidden form. Firefox keeps nothing for a page served `no-store`. Governed code: `packages/export-pipeline/template/src/hosts/page-learner.ts`, `keepInputsOutOfHistory`.

- The sign-in notices are native modal dialogs. Each page layout stacks its own bars and panels, and only the browser's top layer is above all of them. Governed code: `packages/export-pipeline/template/src/hosts/runtime-answers.ts`, `signInNotice`.

- An answer is stored before it is first sent, because a page can close before any reply. Each has its own storage key, so two tabs can't overwrite each other's answers, and its own ID, so the server can ignore a second copy. Governed code: `packages/export-pipeline/template/src/hosts/runtime-answers.ts`, `sendRuntimeAnswers`.

- A learner can type before the page has read their saved answer. The first read joins the two instead of choosing one: the saved answer, a blank line, then the typed text. If either is empty or both are the same, the box holds one copy. Self-check and write the wrong options share this rule. Only typing counts. The script that marks it runs before the box exists, so text without a mark was put back by the browser after Back or a reload, and the saved answer replaces it. If the learner types on top of text that was put back and matches the saved answer, that is an edit of the saved answer, so nothing is joined. The box is never locked while the page waits, so a script that never arrives does not stop the learner writing. Governed code: `packages/shared-blocks/src/early-answer.ts`, `joinEarlyAnswer`; `packages/shared-blocks/src/self-check-session.ts`, `initializeEntry`; `packages/shared-blocks/src/write-distractors-state.ts`, `reduceWriteDistractors`.

- Write the wrong options does not join when the saved answer was already compared with the right answer, or when the joined text would pass the length limit. It keeps the stored work unchanged and shows both texts for copying. Joining would change an answer the learner has already rated. Governed code: `packages/shared-blocks/src/write-distractors-state.ts`, `reduceWriteDistractors`.

- The document owner tells the learner what happened to the saved answer, beside the box, in the box's description and in the page's live region. The notice that an answer may still be loading waits one second, so a normal load shows nothing. When a deferred script, an activity script or private storage support fails, or the LMS refuses to start, the notice says an earlier answer may be saved and new typing will not be. These strings stay in JavaScript, so page HTML does not change. Governed code: `packages/export-pipeline/template/src/self-check-document.ts`, `savedAnswer`.

- A SCORM course opened in its own window can take up to a second to find the LMS. Activities wait for that, because an answer box that starts first opens empty and its next save replaces the stored answer. If the LMS is found but refuses to start, activities open anyway and nothing is saved. Governed code: `packages/export-pipeline/template/src/hosts/course-host.ts`, `initializeCourseHost`.

- The first read waits until an input method finishes its composition, because changing a box's value cancels the composition and loses its text. Governed code: `packages/export-pipeline/template/src/self-check-document.ts`, `composed`.

## Consequences

Preserve these constraints when changing the named owners. A replacement needs the same output, failure handling and platform coverage.

Source: the named source files at commit bed54f6, before this cleanup. SCORM requirements are indexed in [SCORM and xAPI standards](../context/scorm-xapi-standards.md); delivery and accessibility decisions are recorded in [published output runtime](../context/published-output-runtime.md).
