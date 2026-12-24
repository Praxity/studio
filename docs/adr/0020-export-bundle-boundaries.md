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

- An answer is stored before it is first sent, because a page can close before any reply. Each has its own storage key, so two tabs can't overwrite each other's answers, and its own ID, so the server can ignore a second copy. Governed code: `packages/export-pipeline/template/src/hosts/runtime-answers.ts`, `sendRuntimeEvents`.

- A `runtime` page tells its host that a learner wrote an answer in a self-check or write the wrong options, and never sends the text, its length or the learner's own rating. The host can then count who answered while the words stay on the device. Only a page served to a named learner sends this, so only there does the note about where answers are kept say so. The sign-in notices stay closed for this event: they are about answers sent to the host, and one of them can't be closed, which would keep the learner from the comparison and from words that storage refused. Governed code: `packages/export-pipeline/template/src/hosts/runtime-answers.ts`, `sendRuntimeEvents`; `packages/shared-blocks/src/i18n/written-answer-notice.ts`, `withWrittenAnswerNotice`.

- The answer boxes in self-check and write the wrong options can't be edited until the page has read the learner's saved answer. A head script locks them while the page is still being parsed, so no typing can come before the read and nothing has to be joined or replaced afterwards. Typing is not told apart from text the browser put back after Back or a reload, because a page can't do that reliably in every browser. Text put back is dropped when an answer is stored, even text that storage had refused, and kept as a draft when none is stored. A page the browser kept in memory keeps its text. Governed code: `packages/export-pipeline/template/src/answer-lock.ts`, `createAnswerLock`.

- A locked box never stays locked. It opens for good 20 seconds after the page is parsed, or at once when a script its activity needs fails to load. A script used by one activity opens only that activity. From then on nothing typed is saved, a script that arrives late attaches to nothing, and the stored answer is intact on the next visit. In write the wrong options, the learner's own Retry button may still load a failed draft script. If both a stored answer and new typing exist then, the page shows both and replaces neither. Governed code: `packages/export-pipeline/template/src/answer-lock.ts`, `createAnswerLock`; `packages/export-pipeline/src/patterns/write-distractors/enhance.ts`, `attachWriteDistractors`.

- Each box opens when its own answer has been read. In write the wrong options, an answer the learner has already compared needs a second script before it can be shown, so its box stays closed until then, while the page's other boxes open. If that script fails or takes more than 20 seconds, the box opens with the stored text beside it, and new typing replaces nothing. A learner waiting in that box hears that the earlier answer is shown, or why it could not go back in the box and is kept below. The notice that an answer may be saved is left out, because the stored text is on the page. Governed code: `packages/export-pipeline/template/src/answer-lock.ts`, `createAnswerLock`; `packages/export-pipeline/src/patterns/write-distractors/enhance.ts`, `attachWriteDistractors`.

- When nothing is stored, a write the wrong options box opens at once and the first letter asks for the script that keeps drafts. If that script takes more than 1.2 seconds, the activity says that the latest work is not saved, until the script arrives and stores it. That covers words the browser put back, and never an empty box. The box stays open, because closing it would interrupt the learner. Governed code: `packages/export-pipeline/src/patterns/write-distractors/enhance.ts`, `attachWriteDistractors`.

- When a learner reopens a page, focus moves to its heading so that a screen reader says where they are. It stays put if they are already in a field, because moving it would take them out of their answer. Governed code: `packages/export-pipeline/template/src/components/scorm-resume-focus.ts`, `focusScormResumePage`.

- The lock tells the learner what is happening beside the box, in the box's description and in the page's live region. The line that says a saved answer is being checked waits 1.2 seconds, or appears at once if the learner enters the locked box, so a normal load shows nothing and nothing moves. "The answer box is ready." is announced only to a learner who is in that box. When the box opens for good, the notice says an earlier answer may be saved and new typing will not be. These strings stay in JavaScript, so page HTML does not change. Governed code: `packages/export-pipeline/template/src/answer-lock.ts`, `createAnswerLock`; `packages/shared-blocks/src/i18n/self-check-host-strings.ts`, `savedAnswerStrings`.

- A SCORM course opened in its own window can take up to a second to find the LMS. Activities wait for that, because an answer box that starts first opens empty and its next save replaces the stored answer. If the LMS is found but refuses to start, activities open anyway and nothing is saved. Governed code: `packages/export-pipeline/template/src/hosts/course-host.ts`, `initializeCourseHost`.

- When a script that an answer activity needs fails, or takes more than 20 seconds, a sentence above that activity says that answers may not be saved and that the learner may not be able to continue, and asks them to copy their text and reload. It covers questions, question groups, ratings, checklists and signatures. The loader, the host, the LMS support script and the rules script affect every such activity on the page. The page shell shows it, because the shell still runs when those scripts don't. All of its code is in the shell (about 1.6 KiB gzip on every page). A part loaded only after a failure would need the connection that has just failed. The sentence is in the page's flow, because a bar fixed to the window would cover text at 320 px or 200% text size, and a line at the top is missed by a learner who has scrolled past it. It is announced once, when the activity is visible, never takes focus, and goes away silently if the script arrives. It isn't announced when an activity the learner can see shows its own message about a saved answer. Both use the page's one live region, often at the same moment, so the second would replace the first before a screen reader reads it. The activity's message is more exact and also asks the learner to keep a copy and reload. The page's sentence still stands above the other activities. An activity on a hidden slide doesn't silence it, because that activity keeps its message beside its box. Until the slides start, no slide is hidden. A sentence silenced this way isn't announced later. In a course opened as a file, Chromium refuses the scripts of questions, checklists and signatures, so the sentence shows there too. A question group gets one sentence, above the group, because its questions share one submission. A closed session, or an LMS that refuses to start one, doesn't bring the sentence up, because reloading wouldn't help. A script that failed still does. Self-check and write the wrong options keep their own messages, except when the script that locks their boxes is missing. Rules, required activities, the slides' own list and self-checks can each hold Next. One sentence that is true in every case replaces detecting them, which took code in several scripts and still missed cases. Next stays off, because the author asked for the activity to be done first. Governed code: `packages/export-pipeline/template/src/load-notice.ts`, `installLoadNotice`; `packages/export-pipeline/template/src/island-bootstrap.ts`; `packages/export-pipeline/template/src/hosts/course-host.ts`, `run`.

- When the script for tabs fails, or takes more than 20 seconds, the page shell replaces the tab list with each tab's label above its text, as in the course's reading view. Tabs hide text that the learner needs, and nothing in them can be lost, so they show the text instead of the page notice. Tabs that already work don't change. The text stays shown if the script arrives late, because folding it up would take away what the learner is reading. The loader's failure does the same. So does the host's, but only on a page where activities wait for the host. The script that a self-check needs to start does so too, because without it no tabs start on a page with a self-check. The tabs are then marked as loaded, because rules don't count an answer inside an activity that hasn't loaded. If focus was on a tab, it moves to that tab's label. A saved-answer message inside a closed tab doesn't silence the page notice, and one in text shown this way does. In a course opened as a file, Chromium refuses the script for tabs, so the text shows there too. Governed code: `packages/export-pipeline/template/src/load-notice.ts`, `installLoadNotice`; `packages/export-pipeline/template/src/tabs-text.ts`, `showTabsText`.

- On a page with a required self-check, Next opens when the self-check and the page's rules are ready, even if another activity's file failed. A failed activity that is itself required still holds Next through its own check. If the rules file fails, Next stays closed, because opening it could skip a condition the author set. It then shows the page notice's sentence and a Retry that reloads the page, since a browser may not fetch a failed module again. Governed code: `packages/export-pipeline/template/src/island-bootstrap.ts`; `packages/export-pipeline/template/src/self-check-runtime.ts`, `syncGate`.

- The code that explains a closed Next is in the self-check's own script. When that script fails, or takes more than 20 seconds, Next stays closed. On the self-check's page, its answer box asks the learner to reload. On a page that only waits for a self-check on an earlier page, the page notice's sentence stands at the end of the page's content, just before the page navigation. The bar that holds Next can stay at the bottom of the window while that sentence is out of view, so each press on the closed Next moves focus to the sentence and scrolls it into view. Focus doesn't move when the page loads. That page shows it too when the script that starts self-checks fails, because Next stays closed then as well, and when the loader or the host fails. In those two cases no script stops the link, so Next opens the next page without the author's condition. It is announced once. Governed code: `packages/export-pipeline/template/src/load-notice.ts`, `installLoadNotice` and `focusPageEndNotice`; `packages/export-pipeline/template/src/course-shell.ts`, `installKeyboardNavigation`.

- Browsers put typed text back in a box after a reload. If nothing was saved for that self-check, the text stays in the box, and Check adopts and saves it. It isn't saved before that, because the learner now at the page may not be the one who typed it. A saved answer still replaces it. Governed code: `packages/export-pipeline/template/src/islands/island-self-check.ts`, `onCheck`.

- A lesson finishes only when the learner selects Next on its last page, or Finish at the end of a module deck. A swipe and an arrow key press the same Next. The page records which lesson Next was selected in, and the page that opens reports it, because a rule or a required activity can stop Next after it is pressed. So the page the learner lands on doesn't matter, and a rule can send Next past the lesson that follows. A page opened by the browser's Back or Forward never reports a finish. Opening pages, the course menu, a link in the page, time and scrolling never count. A module deck reports its lesson as opened when it shows a slide, because it can first send the learner back to an earlier lesson. Each page carries the course's lessons and their pages for this. Governed code: `packages/export-pipeline/template/src/hosts/runtime-lessons.ts`, `followLessons`.

## Consequences

Preserve these constraints when changing the named owners. A replacement needs the same output, failure handling and platform coverage.

Source: the named source files at commit bed54f6, before this cleanup. SCORM requirements are indexed in [SCORM and xAPI standards](../context/scorm-xapi-standards.md); delivery and accessibility decisions are recorded in [published output runtime](../context/published-output-runtime.md).
