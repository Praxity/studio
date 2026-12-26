# 0022: SCORM session and storage

## Status

Accepted. Records existing behaviour without changing executable code. The view-only decision below, added on 2026-12-17 and extended to courses with a pass mark on 2026-12-25, is new behaviour. So is the SCORM 2004 exit decision of 2026-12-25. So are the decisions on room for course records, refused written answers, failed page visits, compressed progress in every course and the export estimate, added on 2026-12-22 and 2026-12-23, the decisions on reported answers and on saves refused as a page closes, added on 2026-12-24, and the decision on choice questions reported in words, added on 2026-12-25.

## Context

Exported courses run in browsers and LMS frames with different loading, focus and storage constraints. These rules preserve the reasons recorded beside the implementation before comment removal.

## Decision

- Use URL construction to validate activity IRIs. LMS browsers older than Safari 17 and Chrome 120 lack URL.canParse. Governed code: `packages/export-pipeline/src/scorm/activity-id.ts`, `isAbsoluteIri`.

  Evidence: [MDN Browser Compat Data, URL.canParse support](https://github.com/mdn/browser-compat-data/blob/main/api/URL.json) records Safari 17 and Chrome 120 as the first supported versions.

- Shared SCORM API discovery for the runtime bundle and published viewer. LMSs normally expose their API on a parent or opener window rather than on the SCO itself. Keep that traversal in one place so detection cannot drift between runtime initialization and accessibility resume handling. Governed code: `packages/export-pipeline/src/scorm/api-discovery.ts`, `findWindowProperty`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Discover only the API required by the package. LMS compatibility aliases do not identify the package version and cannot substitute for its required API. Governed code: `packages/export-pipeline/src/scorm/api-discovery.ts`, `findScormApi`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- SCORM has no attempt identifier. Keep an opaque token in its existing custom state, shared across documents and resume; it contains no block data or flags. Both adapters share this owner without adding it to the session support bundle. Governed code: `packages/export-pipeline/src/scorm/api/device-attempt.ts`, `deviceAttemptId`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- An explicit launch without registration cannot inherit a previous attempt. Governed code: `packages/export-pipeline/src/scorm/api/device-attempt.ts`, `resolveLaunchAttempt`.

- Resolve against the LMS each time: other document adapters can append objectives. Governed code: `packages/export-pipeline/src/scorm/api/objective-slots.ts`, `writeObjectiveId`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- An unknown slot could own this id. Never guess and overwrite another group. Governed code: `packages/export-pipeline/src/scorm/api/objective-slots.ts`, `writeObjectiveId`.

- LMS pages served over HTTP lack randomUUID, but still expose getRandomValues. Governed code: `packages/export-pipeline/src/scorm/api/runtime-uuid.ts`, `runtimeUuid`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- SCORM 1.2's 101 is a general exception, not proof of an active session. Governed code: `packages/export-pipeline/src/scorm/api/scorm12.ts`, `initialize`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Set initial status to "incomplete" if the LMS hasn't already set a terminal status. Without this, SCORM Cloud auto-marks the registration as COMPLETED when the session terminates without an explicit status. Unreadable progress must also stay incomplete to avoid that default. Governed code: `packages/export-pipeline/src/scorm/api/scorm12.ts`, `initialize`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- A failed or thrown Finish leaves LMS state uncertain. Close before calling it. Governed code: `packages/export-pipeline/src/scorm/api/scorm12.ts`, `terminate`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Suspend history can include refused rows; prefer the LMS's accepted count. Governed code: `packages/export-pipeline/src/scorm/api/scorm12.ts`, `trackInteraction`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- ADL 1.2 choice tokens are single characters; performance permits readable labels. Governed code: `packages/export-pipeline/src/scorm/api/scorm12.ts`, `trackInteraction`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Report match, order, categorize, matrix, hotspot and fill-blank answers in the learner's words, as free text. The typed SCORM 2004 formats hold short identifiers, so a report showed IDs or positions, and Moodle refused answers whose identifiers held hyphens or numbered more than 36. Use `other` in SCORM 2004, `performance` in SCORM 1.2, and `other` or `long-fill-in` in xAPI. Choice questions keep their readable identifiers. Replace line breaks with spaces in SCORM 2004 only, where Moodle refuses them. The text is for reading: saved answers keep IDs, and nothing parses the report. Governed code: `packages/shared-blocks/src/assessment-response.ts`, `assessmentAnswerText`; `packages/export-pipeline/src/scorm/interaction-response.ts`, `isWordedAnswer`; `packages/export-pipeline/src/scorm/api/scorm2004.ts`, `learnerResponse`.

  Evidence: SCORM 2004 4th Edition RTE 4.2.9.2; SCORM 1.2 RTE 3.4.4; Moodle 5.3 `mod/scorm/datamodels/scorm_13.js`, run in Node on 2026-12-24.

- Report a choice question in the words of its options when its identifiers would mislead a teacher: two options share one, an option has none, a label holds a non-Latin letter, or a label starts with a number, or a LaTeX command, that has a sign before it (minus, plus-minus or comparison), or with a number that has a decimal mark. A comma counts as a decimal mark except in English, where it separates thousands. A label such as `2.2 Contrast` can't be told apart from a decimal, so it is reported in words too. Only a number at the start counts: searching the whole label kept changing ordinary answers such as "10 $-20 $" and still missed others. The accepted cost is that a sign or decimal later in a label is lost, as in "x = -3", reported as `x-3`, unless two options share an identifier. A slug turned "-10 °C" into `10-c`, and "5 > 3" and "5 < 3" into `5-3` and `5-3-2`. Decide from all the options, so one question takes one form whatever the learner picks. Send the words as `other` in SCORM 2004, where a `choice` response holds identifiers only; the accepted cost is that an LMS that charts only `choice` leaves these questions out. Other choice questions keep their identifiers, so reports with answers from an earlier package stay comparable. A multiple-answer question whose shortened options don't all fit keeps its identifiers, because no selection may be lost. Position lists and the hexadecimal form for very long SCORM 1.2 questions don't change. xAPI keeps identifiers, because each statement lists the options' labels. When labels in any answer look the same once shortened, add their authored positions, unless that would push the answer past the limit. A lost answer is worse than two labels that look alike. Governed code: `packages/shared-blocks/src/assessment-choice.ts`, `choiceInteractionReport`; `packages/shared-blocks/src/assessment-response.ts`, `choiceAnswerText` and `labelNames`; `packages/export-pipeline/src/scorm/api/scorm2004.ts`, `scormInteractionType`.

  Evidence: SCORM 2004 4th Edition RTE 4.1.1.7 and 4.2.9.2; SCORM 1.2 RTE 3.4.4.

- A page can complete before an assessment submits in the same save. Transfer status after its score; Cornerstone locks transcript score at completion. Governed code: `packages/export-pipeline/src/scorm/api/scorm12.ts`, `flushCompletion`.

- In the Pages layout, commit on arrival when that visit completes a course without a pass mark. Mobile browsers fire no `pagehide` or `beforeunload` when a learner switches apps and then closes the browser, so a completion held for departure can be lost after the page has said "Course complete". Other visits send no commit on arrival. Courses with a pass mark, including `completionMethod: "quiz"`, keep waiting, because an early completion can lock the transcript score. The next decision makes one exception, after a save refused as a page closed. While a completion has been sent without an accepted Commit, the end page doesn't claim completion. Governed code: `packages/export-pipeline/template/src/hosts/course-host.ts`, `recordVisit`; `packages/export-pipeline/src/scorm/api/session.ts`, `completionUnsaved`.

  Evidence: [MDN, pagehide](https://developer.mozilla.org/en-US/docs/Web/API/Window/pagehide_event).

- A Commit refused during `beforeunload` or `pagehide` doesn't end the launch. Chromium blocks ordinary requests at that point, so Moodle hands the save to `navigator.sendBeacon`, and Chromium holds at most 64 KiB of unfinished beacons. Firefox let the ordinary requests through on page changes. Moodle sends every recorded value each time, about 1.5 KB for a short SCORM 2004 question. The two saves of one departure passed the limit at about 25 questions on a connection with a 100 ms delay, and one save passes it at about 45. The LMS still holds the values, so keep the launch open and remember that it refuses such saves. From then on, in the Pages layout, commit on every arrival, after recording the visit, by an ordinary request. A page that depends on a self-check records its visit later, or not at all while it waits for an earlier one, so it also commits before that. If the page is hidden on arrival, commit once the learner returns to it, because Moodle sends saves from a hidden page as beacons too, and check then whether the course still waits for a result. A deck already commits on every arrival, even when hidden, so there a refusal in a tab the learner left while a deck loaded still ends the launch. The visit that completes a course without a pass mark still commits at once. A refusal on arrival, or at any time while the page is open, still ends the launch. That includes a page that stays open because the learner cancelled leaving, or that returns from the browser's back/forward cache. Each page marks its own window while it closes and clears the mark with a timer, which runs only if the page is still open. Don't keep that mark on the launch record, which the next page shares, and don't read it from the event: in Chromium, `eventPhase` stays 2 after a window event has ended, so every later refusal in the launch counted as closing.

  Exception to the rule above: in that launch only, arrival also sends the completion of a course with a pass mark, once the course meets its completion rule and has a passed or failed result. Waiting for departure would lose the completion, and a large course that ends on a text page would never complete. While a SCORM 2004 course meets its page rule without a result, arrival doesn't commit, so the scored question can still count. A learner who skips that question and ends on a text page then stays incomplete in a course whose closing saves are refused, though the last page can say "Course complete", while a smaller course saves `completed` with success `unknown` on leaving. Until the next answer, visits and the place reached aren't saved either. On an LMS that both refuses saves as pages close and locks the score at completion, a better score from a later retry would no longer count.

  Calculated, not reproduced: if a save first passes 64 KiB on leaving the last page, a pass-mark course can stay incomplete until the learner opens it again. That needs about 44 short questions, a text page at the end and a fast connection. The first refusal can still lose the last visit, its time and unsent text when the learner closes the course at that moment. Keep both departure saves: Moodle reports a queued beacon as saved without knowing the result. Governed code: `packages/export-pipeline/src/scorm/api/session.ts`, `commitScormSession` and `leavingRefused`; `packages/export-pipeline/template/src/hosts/course-host.ts`, `installScormLifecycle`, `__praxityLeaving`, `saveOnArrival` and `recordVisit`.

  Evidence: [Fetch, keepalive limit](https://fetch.spec.whatwg.org/#http-network-or-cache-fetch); Moodle 5.3 `mod/scorm/request.js`, `DoRequest`, and `mod/scorm/datamodels/scorm_13.js`, `StoreData`; Moodle 5.3 runs in Chromium and Firefox on 2026-12-24.

- Persist the attempt across a window close; page navigation only commits. A failed attempt stays suspended so the learner can resume it and retry toward the pass mark. Governed code: `packages/export-pipeline/src/scorm/api/scorm12.ts`, `prepareExit`.

- String() guards against LMS implementations that return numbers. Governed code: `packages/export-pipeline/src/scorm/api/scorm12.ts`, `throwIfError`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- A finished SCORM 2004 course reopens view-only. An LMS can reopen a finished attempt with no saved data and still accept writes, so an ordinary launch would replace the finished record. Decide once per LMS launch, before the first write and before device cleanup: `cmi.mode` is `review` or `browse`, `cmi.credit` is `no-credit`, or `cmi.completion_status` is already `completed`. Keep the decision, true or false, on the shared launch record, so a launch that completes partway keeps saving. Every `cmi.*` write passes through `setLmsValue`, which holds it in page memory during a view-only launch. Commit is skipped. Terminate still runs once on authored Finish. With a pass mark, a view-only launch other than `browse` first sets `cmi.exit` to `suspend` and commits once. RTE section 4.2.8 applies the exit value of each session, and an attempt that an older package ended with `normal` returns its answers only after that write. Private self-check state reads the device record when the LMS supplies the attempt ID, and writes to the same page memory, so that text is on the launch record until the launch ends. Page progress is not recorded. Accepted limits: an answer still due on the last page of a completed course isn't recorded later, and Moodle's own Terminate can reset the stored total time. A course with a pass mark, or with `completionMethod: "quiz"`, keeps recording when the attempt is completed but not passed, except in `browse`. A scored answer can still be due there, and Moodle opens every completed attempt in `review` and accepts its writes. An earlier version opened those attempts view-only too and lost the answer. The runtime defaults to this graded rule, so a caller that omits it can't lose graded answers. Governed code: `packages/export-pipeline/src/scorm/api/scorm2004.ts`, `decideViewOnly`; `packages/export-pipeline/template/src/hosts/scorm2004.ts`, `createScorm2004Runtime`.

  Evidence: SCORM 2004 4th Edition RTE sections 4.2.4, 4.2.6 and 4.2.16; owner decision, 2026-12-16. For Moodle: `mod/scorm/lib.php`, `scorm_check_mode`, and `mod/scorm/datamodels/scorm_13lib.php`, read at 5.3rc2.

- Declare `completionSetByContent="true"` for SCORM 2004 packages without a pass mark. Without it, a sequencing LMS marks an ended activity complete when the content reports no status, which a view-only launch never does. Leave `objectiveSetByContent` out, because it would change the success status these courses get. Packages with a pass mark don't need it: they open view-only on a finished attempt, whose status the LMS already holds, or in a launch that earns no credit. Governed code: `packages/export-pipeline/src/scorm/manifest.ts`, `buildScorm2004Manifest`.

  Evidence: SCORM 2004 4th Edition Sequencing and Navigation section 3.13.2 and End Attempt Process UP.4.

- Terminate failure leaves LMS state uncertain, so no caller may retry. Governed code: `packages/export-pipeline/src/scorm/api/scorm2004.ts`, `terminate`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Keep immediate course decisions, but send status after the save's score and success values. Cornerstone locks transcript score when completion arrives. Governed code: `packages/export-pipeline/src/scorm/api/scorm2004.ts`, `flushCompletion`.

- A SCORM 2004 course with a pass mark, or with `completionMethod: "quiz"`, always exits with `suspend`, finished or not. A suspended exit preserves the attempt's data and yields entry=resume. Any other exit lets the LMS discard it: Moodle then returns nothing, so a passed course reopened blank and new answers replaced the pass. The course has already reported completion, success and score, so suspending doesn't change them. Without a pass mark, a completed attempt still exits with `normal`: the course never reports success, and a sequencing LMS fills it in as satisfied only for an attempt that ends without suspension. SCORM 1.2 keeps its empty exit after completion. Governed code: `packages/export-pipeline/src/scorm/api/scorm2004.ts`, `prepareExit`.

  Evidence: SCORM 2004 4th Edition RTE section 4.2.8; Sequencing and Navigation, End Attempt Process UP.4; Moodle `mod/scorm/datamodels/scorm_13lib.php`, read at 5.3rc2.

- An accepted ID consumes the row, even if a later reporting field fails. Governed code: `packages/export-pipeline/src/scorm/api/scorm2004.ts`, `trackInteraction`.

- RTE 4.1.1.7: a time zone designator requires fractional seconds (at most two digits). Governed code: `packages/export-pipeline/src/scorm/api/scorm2004.ts`, `trackInteraction`.

- ADL uses the last cumulative session time, never the sum of intermediate writes. Governed code: `packages/export-pipeline/src/scorm/api/session-time.ts`, `sessionTime`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- CMITimespan has at most four hour digits. Preserve a valid value at its ceiling. Governed code: `packages/export-pipeline/src/scorm/api/session-time.ts`, `sessionTime`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- SCORM 1.2 RTE 3.3.3: 301; 2004 RTE 3.1.7.2.8: 122. Only "not initialized" proves that a persistent API has started another launch. Governed code: `packages/export-pipeline/src/scorm/api/session.ts`, `resetSessionState`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Non-extensible API objects share the record on the LMS window instead. Governed code: `packages/export-pipeline/src/scorm/api/session.ts`, `storeSessionState`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- ADL SCORM 2004 4th edition RTE 3.1.7.4.1 and 4.2.23 distinguish General Get Failure (301) from an unset suspend value (403). SCORM 1.2 RTE 3.3 / 3.4.4 requires LMSGetLastError to distinguish an empty value from a failed LMSGetValue. Check before another API call. Governed code: `packages/export-pipeline/src/scorm/api/suspend-data-reader.ts`, `read`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- xAPI (Experience API / Tin Can) runtime wrapper. Unlike SCORM 1.2 and 2004, xAPI does not use a window-injected API object. Instead, it sends JSON statements to a Learning Record Store (LRS) via HTTP. The LRS endpoint and authorization credentials are configured at build time. Actor identity is resolved either from LMS launch context (`actorMode: "lms"`) or from build-time config (`actorMode: "manual"`). Local state (bookmarks, visited pages, interactions, suspend data, completion and success) is kept in memory and, when a course ID is given, persisted to localStorage per course and learner, because the xAPI spec does not prescribe a bookmarking or suspend-data mechanism and each course page creates a new runtime. Governed code: `packages/export-pipeline/src/scorm/api/xapi.ts`, `XapiRuntime`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Some LMS frames block Web Storage; even reading the property can throw. Governed code: `packages/export-pipeline/src/scorm/api/xapi.ts`, `browserStorage`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Persist only for an identified learner so two learners never share one saved state. Governed code: `packages/export-pipeline/src/scorm/api/xapi.ts`, `XapiRuntime`.

- POST a statement to the configured LRS endpoint. Failures are logged but never thrown -- the LRS may be unreachable when the learner is offline. Governed code: `packages/export-pipeline/src/scorm/api/xapi.ts`, `sendStatement`.

- xAPI permits 409 for an already-stored statement with the same ID. Governed code: `packages/export-pipeline/src/scorm/api/xapi.ts`, `sendStatement`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- The LMS passes the actor only on the launch URL; later course pages carry it forward in this tab's sessionStorage. Governed code: `packages/export-pipeline/src/scorm/api/xapi.ts`, `resolveLaunchActor`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- xAPI Data 2.4.2.1: the Agent name is optional; mbox identifies the learner. Governed code: `packages/export-pipeline/src/scorm/api/xapi.ts`, `resolveLaunchActor`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Budget the SCORM 2004 localized_string_type smallest permitted maximum separately from its optional language delimiter. Governed code: `packages/export-pipeline/src/scorm/interaction-description.ts`, `interactionDescription`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Omit the argument for unprefixed text; an empty language requests SCORM's default. Governed code: `packages/export-pipeline/src/scorm/interaction-description.ts`, `interactionDescription`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Explicit default language also shields authored delimiter syntax. Governed code: `packages/export-pipeline/src/scorm/interaction-description.ts`, `interactionDescription`.

- Restricted browser contexts can deny the accessor itself. Keep the host operational without persistence so navigation still receives runtime-ready. Governed code: `packages/export-pipeline/src/scorm/local-storage-runtime.ts`, `LocalStorageRuntime`.

- Reads and legacy migration can fail before Initialize. Start a fresh in-memory attempt; failed migration leaves the stored legacy data intact. Governed code: `packages/export-pipeline/src/scorm/local-storage-runtime.ts`, `readState`.

- Learner interaction must remain usable when storage is full or the bounded state serializer rejects an oversized update. Governed code: `packages/export-pipeline/src/scorm/local-storage-runtime.ts`, `updateState`.

- On 2026-12-23 the owner decided that every SCORM 1.2 course compresses a learner's saved progress when it no longer fits. This replaces the decision of 2026-10-03, which kept the compact form to courses with choice questions. Progress stays plain JSON up to 4,096 characters and uses the existing `praxity-evidence-1` form after that. No format was added. Copies exported before 2026-10-24 (#38) can't read the compact form. Run against such a save, they show no progress, save nothing the learner does, and leave the stored progress as it was, so a newer copy opens it again. Copies exported from 2026-10-24 on read it, but in a course without choice questions they save nothing more once plain JSON would pass 4,096 characters. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `serializeScorm12CompactSuspendData`.

- The export estimate measures a full attempt with the runtime's own encoding. Repeated placeholder text compresses far more than a learner's answer, so count an open-text question as a 600-character answer (about 100 words), and a reported self-check as the longest answer it keeps, both in varied letters that compress about as well as English prose. Count matching, sorting and ordering questions and rating grids with their real answers, because their size depends on the number of items, and a sorting answer repeats the text of each item: in the sample courses matching and sorting answers took 171 to 731 characters. Count 120 characters for each other question. Measure the record of each rule that counts once, and each number or true/false variable, as the runtime saves them. When the attempt doesn't fit, name the largest share, which can be less than half: measure again without pages, written answers, self-checks or other questions, and pick the one whose absence saves the most. Governed code: `packages/export-pipeline/src/scorm/scorm12-storage.ts`, `estimateScorm12Storage`.

- In SCORM 1.2, written answers and other block state leave room for the records that let a course complete: every page still in the course and not yet visited, a result for each required or scored question that has none yet, the gates of a Guided course, the record of each rule that counts once, and each number or true/false variable. The runtime saves a rule's record and the variables in one write, so without room for both it would refuse the points along with the record. A written answer also leaves room for its own result, so an answer that saves while the learner types can be submitted. The runtime measures the save with those records added. It refuses block state or variables that would pass 4,096 characters on that measure, unless they need no more room than the save already stored. A number or true/false variable counts the same whatever its value, so a rule can always change it once an answer has filled the storage. A text variable counts at its real length, because no room is kept for text a rule hasn't set yet. If an answer has filled the storage and a rule then sets a text variable for the first time, that write is refused, and so are points added later on the same page. The next page saves points again. Page visits, results, choice submissions and the bookmark are never refused to protect this room; they can use all 4,096 characters. A written answer's own result follows the rule for its answer. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `scorm12CourseRoom`.

- Reserve 120 characters for each result still due, plus 192 for the course, measured on the compressed save. One size works because every result row holds the same fields and compresses well. While the save is still plain JSON, reserve 800 for each result instead: text such as Chinese can take more room compressed than plain, so a save must not grow into a plain size that its results would push past the limit. A save that doesn't leave the plain room is measured compressed. Only the result is reserved for question types other than choice, not their saved state. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `scorm12CourseRoom`.

- If the required results can't fit in an empty save, reserve only pages, gates, counting rules and variables. If those can't fit either, reserve nothing. A save made before this rule can exceed the new allowance; it opens unchanged. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `scorm12CourseRoom`.

- A saved row no longer keeps the learner's answer text. The LMS receives that text in `cmi.interactions.n.student_response` when the learner submits, nothing reads it back from the row, and long choice options filled the room that later page visits need. The field stays, empty, because readers check that it is text. Rows saved earlier keep theirs. The learner's answer itself is in the block state. Governed code: `packages/export-pipeline/src/scorm/api/scorm12.ts`, `trackInteraction`.

- When a written answer cannot be saved on Submit, return it to an editable state with the storage notice, as for a choice. If the learner submits the same text again at least one second later, accept it unsaved, because a required question that can never be saved would otherwise block the page. The pause keeps a double-click, a held Enter key or a group's Submit from locking an answer before the learner has seen the notice. Governed code: `packages/shared-blocks/src/blocks/AssessmentBlock.tsx`, `handleCheck`.

- Keep the element that announces the storage notice in the page from the start and add its text when a save fails. Screen readers can miss a `role="status"` element that arrives with its text. A private choice is the exception: it already has a status element for device saves. Governed code: `packages/shared-blocks/src/blocks/AssessmentBlock.tsx`, `saveNotice`.

- A page visit, bookmark or completion check that fails is logged, and the other two still run. The host records the visit before it announces that the page is ready, so an uncaught failure left the page's questions unloaded and its answers unreported. Governed code: `packages/export-pipeline/src/scorm/tracking.ts`, `trackPageVisit`.

- CRC-32/ISO-HDLC, also used by gzip and ZIP. fflate 0.8.3 has no public CRC export. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `CRC32_TABLE`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Dictionary tokens mirror learner-state signature syntax; update when that format changes. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `EVIDENCE_TOKEN`.

- Dictionary bytes stay outside DEFLATE; only shapes and references are compressed. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `encodeEvidence`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- UTF-8 has no representation for a lone surrogate. Keep tag 5 for valid strings. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `encodeEvidence` and `decodeEvidence`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Allocate from the checked declaration, never the untrusted DEFLATE stream. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `decodeEvidence`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- fflate accepts bytes after DEFLATE's end. A complete stream must need its last byte. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `decodeEvidence`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Removing the last DEFLATE byte normally makes the stream incomplete. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `decodeEvidence`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Tag 5 retains its original, valid UTF-8 meaning. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `encodeEvidence` and `decodeEvidence`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Tag 9 stores UTF-16 code units in big-endian order, including lone surrogates. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `encodeEvidence` and `decodeEvidence`.

- Progress that earlier versions compressed as `praxity-zlib-1` stays readable. Nothing writes that form now. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `parseScorm12SuspendData`.

- Cover unused DEFLATE padding bits as well as changes in decoded data. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `parseScorm12SuspendData`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- One extra byte detects output beyond the declared length without unbounded allocation. fflate does not verify the zlib trailer's Adler-32. Governed code: `packages/export-pipeline/src/scorm/scorm12-suspend-data.ts`, `parseScorm12SuspendData`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Completion follows the page rule; pass/fail follows the score. Runtimes with a separate success status report both. SCORM 1.2 has one status, and "completed" would end the attempt before a result exists, so it stays "incomplete" until the course has a final failure, or passes with the page rule met. Governed code: `packages/export-pipeline/src/scorm/tracking.ts`, `outcome`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Count only visits to pages in the current export, because an LMS can keep saved visits after an author replaces the package. The lower count must not take back a finished course with a pass mark, whose status is written on every check, so a `completed` or `passed` status the LMS holds stands as proof that the page rule was met. The tracker keeps that proof while its page is open, so a wrong retry followed by a right one finishes the course again. Governed code: `packages/export-pipeline/src/scorm/tracking.ts`, `pageRuleMet` and `pageRuleMetOrHeld`.

- A partial authored score would let the LMS judge pass/fail early. Governed code: `packages/export-pipeline/src/scorm/tracking.ts`, `outcome`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- In SCORM 2004, a visit doesn't replace a stored `passed` with `unknown` while no scored answer is saved. An older package, or a second window that saves older data, can leave a passed attempt unfinished without its answers, and opening it would otherwise take the pass away. The rule keeps what the LMS holds and reports nothing new. It covers only attempts with no scored answer saved: once one is saved, the pass is worked out from the saved answers. Setting the attempt back to `completed` was tried and dropped: the state doesn't show whether the learner had opened every page. Governed code: `packages/export-pipeline/src/scorm/api/scorm2004.ts`, `setSuccess`.

  Evidence: Moodle 5.3rc2, 2026-12-25: a passed attempt that was reopened and closed held `incomplete`, `passed`, its score and no answers.

- Success first, so a completion report carries the current result. Governed code: `packages/export-pipeline/src/scorm/tracking.ts`, `outcome`.

  Evidence: the code comment this replaced (commit bed54f6); not independently verified.

- Report a rating as a neutral interaction once the learner has stayed on a value for half a second, or as soon as they touch, click or tab to anything outside it. `pagehide` is too late, because the page's learner session has already ended. Each report makes the LMS commit, so reporting every step of a slider would commit up to ten times. SCORM 2004 uses `likert`. SCORM 1.2 uses `numeric`, because its `likert` answer holds one character and a scale can reach 10. A restored rating is never sent, so reopening a course doesn't add to its record. SCORM 1.2 keeps no copy of the report in suspend data, whose 4,096 characters the saved value already uses, so a rating is reported only when the LMS gives `cmi.interactions._count`. Checklists and signatures stay unreported. Governed code: `packages/export-pipeline/template/src/islands/island-rating.ts`, `enhanceRatingRoot`.

  Evidence: owner decision, 2026-12-22.

## Consequences

Preserve these constraints when changing the named owners. A replacement needs the same output, failure handling and platform coverage.

Source: the named source files at commit bed54f6, before this cleanup. SCORM requirements are indexed in [SCORM and xAPI standards](../context/scorm-xapi-standards.md); delivery and accessibility decisions are recorded in [published output runtime](../context/published-output-runtime.md).
