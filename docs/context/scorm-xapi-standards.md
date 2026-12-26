# SCORM/xAPI Standards Reference

## SCORM References

ADL is the normative source for SCORM. Rustici/SCORM Cloud is compatibility validation
against an important real LMS/runtime implementation, not official conformance evidence.

| Spec / Resource | URL |
|------|-----|
| ADL SCORM versions and resources | https://www.adlnet.gov/past-projects/scorm/#scorm-versions-and-resources |
| SCORM 2004 4th Edition Technical Specification | Linked from ADL SCORM 2004 4th Edition resources |
| SCORM 2004 4th Edition Testing Requirements / Conformance Requirements Version 1.1 | https://www.adlnet.gov/assets/uploads/SCORM_2004_4ED_v1_1_TR_20090814.pdf |
| SCORM 2004 4th Edition Conformance Test Suite 1.1.1 | Linked from ADL SCORM 2004 4th Edition compatibility testing resources |
| SCORM 2004 4th Edition LMS Test Packages and Sample RTE | Linked from ADL SCORM 2004 4th Edition compatibility testing resources |
| SCORM 2004 4th Edition content examples | ADL Bookmarking, Data Model, Manifest Basics, and Sequencing Essentials examples |
| SCORM 1.2 Technical Specification | Linked from ADL SCORM 1.2 resources |
| SCORM 1.2 Conformance Test Suite 1.2.7 | Linked from ADL SCORM 1.2 resources |
| SCORM 1.2 Sample Run-time Environment and API Wrappers | Linked from ADL SCORM 1.2 resources |
| SCORM 1.2 Content Package Examples | Linked from ADL SCORM 1.2 resources |
| Rustici SCORM Cloud | Target LMS verification and compatibility testing |

See `docs/context/adl-scorm-official-resource-index.md` for the resource intake plan.
See `docs/context/scorm-adl-conformance-exceptions.md` for current official-suite execution exceptions.
See `docs/context/adl-scorm-ui-suite-runbook.md` for the manual browser/Java UI suite evidence procedure.

## Conformance Strategy

- **Conformance evidence:** comes from ADL conformance-suite results for the specific SCORM version.
- **Automated spec checks:** deterministic package/runtime checks derived from ADL CAM/RTE/testing requirements run in normal tests.
- **Compatibility evidence:** SCORM Cloud and local Rustici-driver tests prove practical launch/tracking behavior in a widely used runtime family.
- **Deprecation rule:** do not remove existing Rustici checks until ADL-derived checks are stable and have proven the overlap.

## xAPI References

| Spec | URL |
|------|-----|
| IEEE 9274.1.1 xAPI Base Standard | https://opensource.ieee.org/xapi/xapi-base-standard-documentation |
| Tin Can API Verb Registry | https://registry.tincanapi.com/ |
| xAPI spec version used | 1.0.3 |

### ADL Verb IRIs

The verb identifiers used in `xapi.ts` (`http://adlnet.gov/expapi/verbs/*`) are canonical per the IEEE spec. ADL was dissolved in 2023 and the domain no longer resolves, but the IRIs remain the interoperability standard — every LRS and content tool expects them. Do not change these to alternative URLs.

### Course activity IDs

An xAPI package declares `https://praxity.io/courses/<course id>` in `tincan.xml` and passes that same ID to the runtime in its deployment config. Completion, pass, fail and launch statements use that course ID. Page and interaction IDs are children of it. An LMS launch `activity_id` takes precedence when it is an absolute IRI; the runtime saves it in the tab's `sessionStorage` for later pages that have no launch query. A configured `activityBase` takes precedence over the default ID, and the package declares its existing course ID shape, `<activityBase>/course`. The launch ID takes precedence over `activityBase`. Older packages without the deployment field derive the default ID from their course ID and still honour a configured `activityBase`.

## Code → Spec Mapping

| File | Implements |
|------|-----------|
| `packages/export-pipeline/src/scorm/manifest.ts` | IMS Content Packaging, XSD schema bundling |
| `packages/export-pipeline/src/scorm/api/scorm12.ts` | SCORM 1.2 RTE, CMI data model |
| `packages/export-pipeline/src/scorm/api/scorm2004.ts` | SCORM 2004 RTE, CMI data model |
| `packages/export-pipeline/src/scorm/api/xapi.ts` | IEEE 9274.1.1, ADL verb registry |
| `packages/export-pipeline/src/scorm/tracking.ts` | Completion/scoring logic (Praxity-internal) |
| `packages/shared-blocks/src/tracking.ts` | Injected writer for course outcomes, group objectives and explicit Finish |
| `packages/export-pipeline/src/scorm/tincan-xml.ts` | Tin Can launch file for xAPI packages |

`CourseTracker.outcome()` computes the existing quiz and course pass-mark rules.
The host supplies saved answers for the tracker's finality check and delegates
group objectives and Finish to the tracker. The shared writer also serves End
when only a runtime is installed. It preserves score, success and completion write
order; SCORM adapters still prepare explicit completion before their final
commit. `scripts/check-source-owners.mjs` rejects outcome writes outside this writer,
and calls to `writeCourseOutcome` outside CourseTracker and the writer module.
`finishRuntimeCourse` owns the runtime-only End exception in that module.

Choice history preserves the last submitted verdict in these ordinary rules.
New attempt and draft edits retain it; a new submission replaces it, including
pass-to-fail changes. History does not suppress reporting, objectives or Finish.
Saved member and group evidence uses the same short signature in every format.

## CMI Data Model Elements Used

### SCORM 1.2
- `cmi.core.lesson_status` — completion/pass-fail
- `cmi.core.score.raw/min/max` — numeric scoring
- `cmi.core.lesson_location` — bookmarking
- `cmi.core.exit` — suspend incomplete or failed attempts; empty exit after completed or passed
- `cmi.core.session_time` — cumulative wall time for the communication session
- `cmi.suspend_data` — JSON state, or the same state losslessly compressed when plain JSON would not fit, capped at 4,096 characters on every write. `scorm/scorm12-storage.ts` estimates a full attempt with the same codec at export, and Publish and the CLI warn when it may not fit. Written answers and other block state must leave room for the pages, required results, Guided gates and counting rules still to be recorded, and for number and true/false variables (ADR 0022). SCORM 1.2 choice submissions save state and the interaction row together; failed writes preserve previous bytes and allow retry. Compressed saves require canonical Base64, matching declared decoded length, zlib checksum and decoded/compressed CRC-32 values. Unreadable saves remain untouched and grant no current credit. All LMS-bound assessments retain editable drafts with the storage notice; tab recovery is scoped to course, learner and original damaged bytes. Completion and score writes, including explicit Finish completion, are suppressed while held. Other hosts retain their existing behavior after failed state writes.
- `cmi.interactions.N.*` — interaction tracking
- `cmi.objectives.N.*` — objective tracking

### SCORM 2004
- `cmi.mode`, `cmi.credit`: read at launch to decide whether the course opens view-only
- `cmi.completion_status` — completion state
- `cmi.success_status` — pass/fail
- `cmi.score.raw/min/max/scaled` — scoring with scaled [-1, 1]
- `cmi.location` — bookmark
- `cmi.exit` — with a pass mark, always `suspend`, so the LMS keeps the attempt's data for the next launch; without one, `suspend` until completed, then `normal`
- `cmi.session_time` — cumulative wall time for the communication session
- `cmi.suspend_data` — JSON state blob
- `cmi.interactions.N.*` — interaction tracking (uses `learner_response`)
- `cmi.objectives.N.*` — objective tracking with `success_status`

### xAPI Verbs Used
- `initialized` — course launch
- `attempted` — interaction attempt
- `completed` — course completion
- `passed` / `failed` — pass/fail status
- `answered` — question response
- `experienced` — page visit

## Objective reporting

Objective writes address groups by id in both SCORM versions. Each write reads
`cmi.objectives._count` and every saved id, reuses the first matching slot, and
appends only for a new id. Reading afresh covers reloads and other document
adapters. Existing duplicate ids from older SCORM 1.2 submissions remain intact;
new results use their first slot. An unreadable, empty or malformed count, an
unreadable or empty saved id, or a refused id write skips the objective result.
The next submission retries lookup. Objective reporting stays best effort and
never replaces another group's result by guessing a slot.

## Readable interaction reports

Assessment response events carry the authored stem as decoded plain text. Empty
stems use the assessment group's title, then the page title. SCORM 2004 writes
that text to `cmi.interactions.n.description`, collapses whitespace and limits it
to 250 Unicode characters, ending at a word boundary with an ellipsis. A validated
`{lang=<course language>}` prefix precedes the literal text. ADL RTE 4.1.1.6
excludes this delimiter from the SPM. If language is absent or malformed, the
explicit default `{lang=en}` keeps authored syntax literal. Rejected reporting
writes warn once with the rejected element through the runtime diagnostic path.
Each later reporting field is attempted independently, retaining the accepted row
and submitted answer in suspend history. Later answers, scoring and completion continue.
Group completion events use the group title. xAPI keeps the complete plain-text
description in the question's language, without SCORM's 250-character limit.
Interaction IDs remain the block IDs.

The assessment renderer reports choices as lowercase label slugs, at most 250
characters each, with numeric suffixes for collisions within the question.
Multi-select responses join those identifiers with `[,]`. Internal option IDs
still own scoring and saved answer state. No correct-response patterns are
currently written.

SCORM reports a choice question in the words of its options when slugs would mislead:
two options share a slug (also after the SCORM 1.2 cut), an option has none, a label holds
a non-Latin letter, or a label starts with a number, or a LaTeX command, that has a sign
before it (minus, plus-minus or comparison), or with a number that has a decimal mark. A comma counts as a decimal mark except in
English lessons. A sign or decimal later in a label, as in `x = -3`, doesn't count.
`choiceInteractionReport` decides this from all the options, so every answer to a question
takes the same form. `choiceAnswerText` writes the words, joined with ` | `, and
the response event carries `answerInWords`. SCORM 2004 then uses type `other`, because a
`choice` response holds identifiers only; SCORM 1.2 keeps `performance`. A
multiple-answer question keeps its slugs if its options, each cut to 12 characters, exceed
the limit, because a cut answer could lose a selection. "I don't know" is worded too in a
question reported in words. xAPI keeps slugs, because its statement lists every option's label.

Match, order, categorize, matrix, hotspot and fill-blank answers are reported in the
words the learner saw, joined with ` | `. `assessmentAnswerText` in
`packages/shared-blocks/src/assessment-response.ts` writes that text for all three
formats. The [question reference](../prax-format/reference/blocks-assessments.md#answers-in-the-lms-report)
shows an example of each. The learner's saved answer still holds IDs, and nothing reads
the reported text back, so a course exported again opens attempts started with the
earlier export.

| Question | SCORM 1.2 type | SCORM 2004 type | xAPI `interactionType` |
|---|---|---|---|
| match, order, categorize, matrix, hotspot | `performance` | `other` | `other` |
| fill-blank | `fill-in` | `long-fill-in` | `long-fill-in` |

`other` is the free-format type in SCORM 2004 (RTE 4.2.9.2). SCORM 1.2 has no such type;
its `performance` response is free text of up to 255 characters (RTE 3.4.4). The typed
alternatives, `matching`, `sequencing` and `likert`, hold short identifiers only, and Moodle
refuses more than 36 of them. A SCORM 2004 choice answer with more than 36 selections
is also sent as `other`.

An answer text holds at most 250 characters in SCORM 1.2 and 3,900 in SCORM 2004; xAPI
has no limit. When a text is too long, every label is shortened equally, down to 12
characters. If it is still too long, the end is cut. Each cut shows `…`. Labels that
repeat within a question, or look the same once shortened, get their authored position, as in `Valve (2)`. Labels
that only look the same once shortened go without it when it would push the answer past the
limit. A label with no text is reported as its position, or as `Hotspot 4` for a spot.
Free-response answers are cut at the same limits without a mark.

Moodle refuses a SCORM 2004 response that contains a line break. The SCORM 2004 adapter
replaces each one with a space in the report. The learner's saved answer keeps its paragraphs, and
SCORM 1.2 and xAPI reports keep them too.

In SCORM 2004 reports, the adapter replaces hyphens in choice slugs with
underscores for [Moodle's short identifier check](https://github.com/moodle/moodle/blob/MOODLE_503_STABLE/public/mod/scorm/datamodels/scorm_13.js#L80-L119).
Group summaries use type `other` and include a percentage only when the group has a score.

A rating is reported as a neutral answer holding the number chosen, counted from
1. SCORM 2004 uses `likert`, and its description ends with the scale, such as
`(1–5)`. SCORM 1.2 uses `numeric`, because its `likert` answer holds one character
and a scale can reach 10. SCORM 1.2 saves no copy of the report in suspend data
and needs `cmi.interactions._count` to report a rating.

SCORM 1.2 reports these readable choice strings as `performance`, within the
255-character CMIFeedback limit, including separators. The renderer budgets tokens
against all options in the question, preserving stable, unique identifiers as the
selected subset changes. When readable tokens cannot fit, it reports one-based
positions separated by commas. If that list exceeds 255 characters, `positions-hex:`
introduces a hexadecimal bitmap, four option positions per digit, low bit first.
Responses that cannot fit even this representation fail explicitly. The adapter
never truncates choice selections. Other response types keep their existing cap.
Its normative `choice` response
format permits only one character per option, so it cannot carry readable label
slugs. SCORM 1.2 has no interaction description field. See the ADL-authored
[SCORM 1.2 RTE](https://lms.technology/for/scorm/1.2/standards/SCORM_1.2_RunTimeEnv.pdf),
sections 3.4.4 and 3.4.5, and the ADL-authored
[SCORM 2004 RTE](https://lms.technology/for/scorm/2004/4th_edition/standards/SCORM_2004_4ED_v1_1_RTE_20090814.pdf),
sections 4.1.1.7 and 4.2.9.

## API discovery

The deployment chooses the SCORM version. A 1.2 package searches only for `API`;
a 2004 package searches only for `API_1484_11`. Both globals may exist as LMS
compatibility aliases, so their presence never chooses or changes the package
version. Hosts and resume-entry reads use the same version-specific discovery.
The course shell and Guided deck consume the host's confirmed resume arrival
without detecting a version again.

When the required API is absent, the host preserves its local-storage fallback.
This keeps the course readable outside an LMS but does not report progress to an
LMS or establish SCORM conformance. It never substitutes the other SCORM API.

The normative API names come from the ADL-authored
[SCORM 1.2 RTE](https://lms.technology/for/scorm/1.2/standards/SCORM_1.2_RunTimeEnv.pdf),
sections 3.3.5.1 and 3.3.6.1, and
[SCORM 2004 4th Edition RTE](https://lms.technology/for/scorm/2004/4th_edition/standards/SCORM_2004_4ED_v1_1_RTE_20090814.pdf),
sections 3.2.1 and 3.3.1. Neither specification authorizes replacing a package's
API with the other version. The existing traversal checks the opener before the
current window's parent chain. This differs from the parent-first order required
by 2004 section 3.3.1; the version-selection correction preserves that traversal.

## Session time

The launch record stores the time of Initialize. Every commit, including document
exits and explicit finish, writes elapsed wall time from that start. Pages documents,
Guided module documents, reload and cached-page returns share the clock. Only the
confirmed new launch starts another clock. Time in hidden documents or breaks stays
included. SCORM 2004 allows the SCO to choose whether breaks count; neither version
requires an inactivity deduction. A new launch excludes the gap between launches.

SCORM 1.2 writes `cmi.core.session_time` as `HHHH:MM:SS.SS`, capped at
`9999:59:59.99`. SCORM 2004 writes `cmi.session_time` as an ISO 8601 duration
with at most two fractional second digits. Both truncate elapsed milliseconds to
hundredths. Neither adapter writes the read-only total time. A rejected session-time
write prevents that commit and leaves explicit finish retryable.

ADL's [SCORM 1.2 RTE](https://lms.technology/for/scorm/1.2/standards/SCORM_1.2_RunTimeEnv.pdf),
section 3.4.4, core session_time and total_time, and the
[SCORM 2004 4th Edition RTE](https://lms.technology/for/scorm/2004/4th_edition/standards/SCORM_2004_4ED_v1_1_RTE_20090814.pdf),
sections 4.1.1.7, 4.2.21 and 4.2.25, define these formats and accumulation rules.
The LMS uses the last cumulative value for the session, so intermediate writes
must not send per-document deltas. A [view-only launch](#view-only-reopening-in-scorm-2004)
writes no session time.

## Exit and resume

One exported course is one SCO, including its HTML pages and module decks. Initialize
once per communication session. The adapters share the launch record by API identity
on the API object. Later documents sharing that record skip Initialize. A bare
`index.html` redirect retains an open record if a mandatory status read still finds
a live session. After that read, error 301 on 1.2 or 122 on 2004 proves that an LMS
has reset its persistent API object, so the next page initializes a fresh session.
Other errors do not prove a new launch. Closed records are replaced as before.
ADL's [SCORM 1.2 RTE](https://lms.technology/for/scorm/1.2/standards/SCORM_1.2_RunTimeEnv.pdf),
section 3.3.3, defines 301 for a call before LMSInitialize. The ADL-authored
[2004 RTE](https://upload.aura-software.com/files/20191008081839-de8fbb595231f8557780f59e3a0ae316f2a2abbf/SCORM_RunTimeEnv.pdf),
section 3.1.7.2.8, defines 122 for that read.
An index route with a mapped `praxity-page` target retains the session,
including native GET forms. Internal navigation, bookmark resolution and page or
slide alias redirects also retain it.

The record is content-owned bookkeeping, not an LMS requirement. An API-identity
WeakMap on an accessible LMS parent or opener supplies the fallback when the API
object rejects the record property. Document-local windows cannot own this store.
If every shared store rejects bookkeeping, initialization fails before an LMS call.
The shared record carries closure and the course success policy across documents,
including utility pages that carry no pass-mark configuration. A glossary can join
an active SCORM launch, but cannot start one, move its bookmark or count as a visit.
Published SCORM hosts load the shared classic support asset before initialization.
It transports these existing owners without changing the API-identity record.
The initialization fallback accepts SCORM 2004 error 103. SCORM 1.2 error 101 is a general exception,
so accepting it also requires a successful read of `cmi.core.lesson_status`.

### View-only reopening in SCORM 2004

A SCORM 2004 course opens view-only when any of these is true at launch:

- `cmi.mode` is `review` or `browse`.
- `cmi.credit` is `no-credit`.
- `cmi.completion_status` is already `completed`.

A course with a pass mark, or with legacy `completionMethod: "quiz"`, has one exception.
When the attempt is `completed` but `cmi.success_status` isn't `passed`, it opens
view-only in `browse` alone. A scored answer can still be due there, and Moodle opens
every completed attempt in `review`, passed or not, and accepts its writes.

An unfinished attempt can hold a pass without the answers behind it. Packages exported
before this rule left that state when a learner reopened a passed course, and a second
window that saves older data can leave it too. A visit then reports no result, but it
doesn't replace `passed` with `unknown` while no scored answer is saved. The attempt stays
unfinished and keeps recording. New scored answers count and can lower the score. After the
first one, optional scored questions included, success is `unknown` until every question
behind the pass mark is answered again.

The runtime decides once per LMS launch, after Initialize and before its first write
or any device cleanup. The launch record carries the decision to later documents. A
launch that reaches `completed` partway stays a normal launch, so later answers, time
and exit still save. A new Initialize decides again.

A view-only launch sends no SetValue and no Commit, including on unload and authored
Finish, with one exception. With a pass mark, or with legacy `completionMethod: "quiz"`,
it sets `cmi.exit` to `suspend` and commits once at launch, except in `browse`. An
attempt that an older package ended with `normal` then returns its answers from the next
launch on, and other LMSs keep them after the first review. Authored Finish still calls `Terminate` once. Navigation, answers and retries
work from page memory until the launch ends. Suspend data supplied at launch is
read and shown, never written back. If that data includes the attempt ID, private
self-checks show what the device already holds. Otherwise they open blank, as they do
when Moodle reopens an attempt that ended normally. Either way, changes stay in page memory. The attempt identity, the saved
private answers and the page progress record on the device stay unchanged. Display and
accessibility preferences still save.

Each content page shows one notice, in English or French, that this is a review and
that answers aren't being recorded. Save confirmations, storage notices and truncation
notices don't appear. The end page says "End of course", because completion reads as
`unknown`, and a Guided lesson ends with "End of" and its title instead of "You've finished".

Five limits are accepted:

- Without required knowledge checks, opening the last page completes the course. A learner
  who leaves before answering there gets a view-only course next time, so that answer isn't
  recorded. With a pass mark, this applies after a pass, to questions that aren't scored.
- On authored Finish, Moodle's own `Terminate` resets the stored total time of a reopened
  attempt, although the package sends nothing.
- When an author adds a pass mark to a course that learners finished without one, their next
  launch in Moodle is view-only. Moodle opens it in `review` without its data, so the package
  can't tell it from a passed attempt. The launch after that records scored answers.
- With legacy `completionMethod: "quiz"` and no scored question IDs, one right answer completes
  and passes the course, so the next launch is view-only.
- Moodle's `scorm_13.js` sends only values that differ from those at launch. When an attempt
  opens as `passed` without its answers and the learner earns the pass again in one launch,
  Moodle stores the `unknown` in between but not the final `passed`. Score and completion are
  right, and the next launch stores the pass.

SCORM 1.2, xAPI, HTML exports and local preview are unchanged.

Packages without a pass mark declare `completionSetByContent="true"` in the item's
`imsss:deliveryControls`. Otherwise a sequencing LMS marks the activity complete when
a view-only launch ends without reporting a status. `objectiveSetByContent` is left
out, because it would change the success status these courses get. Packages with a
pass mark don't need the declaration: they open view-only on a finished attempt, whose
status the LMS already holds, or in a launch that earns no credit. Existing packages
need a new export to receive this policy.

References: SCORM 2004 4th Edition RTE sections 4.2.4, 4.2.6 and 4.2.16, and SCORM 2004
4th Edition Sequencing and Navigation section 3.13.2 and End Attempt Process UP.4.
Regression coverage: `scorm-finish-host.test.ts`, `manifest.test.ts`,
`adl-conformance.test.ts` and the local LMS browser fixture in `tests/scorm-local/`.

### Explicit finish policy for 0.3.0

The owner decided that content terminates communication only on explicit finish.
Pages offers the authored End/Finish lesson button and the End lesson logic jump
when the learner advances. Both use the same host finish path. Guided has no
functioning finish action today. Its last-slide boundary and automatic completion
save progress without termination. Adding a Guided finish control needs an owner
decision.

Finish preserves recorded pass/fail, including retryable failures reported as
`incomplete` in 1.2 and `incomplete` plus `failed` in 2004 when passing is required,
writes the exit value, commits, then calls exactly one `LMSFinish` or
`Terminate`. A false or thrown final commit prevents
termination and permits retry. Completion preparation runs before the final commit. Once
termination is attempted, all adapters in that launch stop LMS
calls and cannot initialize again, even when the LMS rejects termination. Retained
adapters keep their closed record when index starts another launch.

Except in a view-only launch, every `pagehide` and `beforeunload` commits only. Internal links, utility visits,
history, reload, forms, redirects, auxiliary windows and frame removal never
authorize termination. The runtime does not infer departures from browser
navigation APIs, link intent, frame connectivity or parent lifecycle events.

Two independent review rounds of departure detection found false terminations.
Those closed usable launches irreversibly. This policy preserves communication
through navigation and leaves window closing and other departures to the LMS,
as in 0.2.0. It writes no sequencing request and does not close the LMS window.

ADL requires SCO communication to end with its termination method. SCORM 2004
RTE section 3.3.2.1 describes LMSs simulating termination when initialized content
becomes inaccessible; this is permitted, not required. Learners who close without
finishing therefore rely on their LMS's unload handling. This policy does not
guarantee termination on every departure or establish full ADL conformance.

Normative lifecycle references are the ADL-authored
[SCORM 2004 4th Edition RTE](https://lms.technology/for/scorm/2004/4th_edition/standards/SCORM_2004_4ED_v1_1_RTE_20090814.pdf),
sections 3.1.3, 3.1.6 and 3.3.2.1, and the
[SCORM 1.2 RTE](https://lms.technology/for/scorm/1.2/standards/SCORM_1.2_RunTimeEnv.pdf),
sections 3.3.2.1 and 3.3.2.2. These are archived ADL specifications. ADL remains
the authority; the archive and SCORM Cloud do not supply normative requirements.

Except in a view-only launch, SCORM adapters write the exit state before each commit and
explicit termination.

A SCORM 2004 course with a pass mark, or with legacy `completionMethod: "quiz"`, always
uses `suspend`, finished or not. SCORM 2004 RTE section 4.2.8 lets an LMS discard the attempt's data
after any other exit, and Moodle returns saved data only for a suspended attempt. After a
`normal` exit, a passed course reopened blank. The course has already reported completion,
success and score, so suspending doesn't change them.

Without a pass mark, a completed SCORM 2004 attempt ends with `normal`. The course never
reports success, and a sequencing LMS fills it in as satisfied only when the attempt ends
without suspension (End Attempt Process UP.4). Such a course still reopens blank in Moodle,
view-only, with its record unchanged.

In SCORM 1.2, unfinished attempts use `suspend`, allowing the LMS to return `entry=resume`
on the next launch and preserve the bookmark and answer state. Completed and passed
attempts use an empty string. A retryable scored failure reports `incomplete`; an exhausted
failure reports `failed`. Both keep `suspend`, preserving the exit matrix from the
explicit-finish policy. Suspension alone does not guarantee that an LMS will resume
a final `failed` attempt. Page navigation commits without terminating the shared LMS session.
When an ungraded assessment group saves only some answers, the runtime writes the partial
group state to suspend data and then commits it. A resumed attempt can restore those answers
without waiting for page navigation or unload.

SCORM completion decisions take effect immediately through `getCompletion()`. The
adapters keep the pending completion value in the shared launch record and transfer
it on commit, after that save's score and success writes. In a course with a pass mark,
this covers page completion at host startup followed by an assessment submission before
the first commit. A
retained utility adapter can flush the same value. A rejected completion transfer
prevents commit or termination and keeps the pending value for retry; a new launch
discards it. Explicit finish flushes pending completion before preparing its final
status, preserving SCORM 1.2 pass/fail.

In the Pages layout, the visit that completes a course without a pass mark commits on
arrival, including a visit deferred until the page's self-checks are ready. Mobile
browsers fire no `pagehide` when a learner switches apps and then closes the browser, so
waiting for departure can lose the completion. Other visits send no commit on arrival,
and neither does a course reopened after completion, unless this launch refused a save as
a page closed. Courses with a pass mark or `completionMethod: "quiz"` still wait for an
answer or departure, with the same exception.

If the LMS rejects a value during that save, the end page says "End of course" instead of
"Course complete", and leaving the page tries the save again. If the LMS refuses the
Commit itself, the end page also says "End of course", questions show the reopen notice,
and Studio sends nothing more in that launch, as after any Commit refused while a page is open.

This order follows Cornerstone's documented transcript score locking when completion
is sent. It does not delay the course's completion rule until every future assessment
is answered, and cannot update a locked score after completion was saved in an earlier
commit. See Cornerstone's
[online-course score article](https://cornerstoneondemand.my.site.com/s/articles/What-is-the-difference-between-Assessment-Quiz-Transcript-and-Module-Scores?language=en_US).
ADL remains normative for the data model: SCORM 1.2 RTE section 3.4.4,
`cmi.core.lesson_status` and `cmi.core.score`, and SCORM 2004 4th Edition RTE
sections 4.2.4, 4.2.20 and 4.2.22. These define the statuses and score fields;
Cornerstone's locking behavior is compatibility evidence.

Normative exit references: SCORM 1.2 RTE section 3.4.4, `cmi.core.entry` and
`cmi.core.exit`; SCORM 2004 RTE sections 4.2.7 and 4.2.8; and
[SCORM 2004 4th Edition Testing Requirements](https://www.adlnet.gov/assets/uploads/SCORM_2004_4ED_v1_1_TR_20090814.pdf),
REQ_62.3.2 and REQ_63.2–63.5. Live SCORM Cloud checks provide compatibility evidence for
this lifecycle, not official ADL conformance.

The course host owns confirmed resume orientation. It reads the version's entry
value after initialization, resolves stable-ID URLs or legacy slug bookmarks, and
publishes the destination before runtime-ready. An active API session alone does
not trigger another resume during internal navigation; the existing redirect marker
continues the confirmed launch across content documents. Pages inserts a visible,
localized page-position prefix into the restored heading before focusing it.
Guided applies its existing gate checks before inserting the slide-position prefix
and focusing the allowed active heading, using the module-local slide count. Gate redirects
between modules preserve this confirmed arrival. Ab-initio, explicit unrelated deck
links, missing APIs and local-storage fallback receive no resume cue. Explicit
index links carry `praxity-resume=0` through aliases, including when their target
matches the bookmark; confirmed bookmark redirects carry `1`. The host consumes
either marker on resume entry before runtime-ready. Standalone HTML uses the same
destination and orientation policy with its course-scoped local-storage bookmark.
Reopening its index or reloading the saved page or slide resumes; explicit links
retain their arrival policy and recorded visits. Invalid bookmarks fall back to the
entry without a cue. Suspend data and SCORM exit rules are
unchanged. The local same-origin LMS browser fixture tests SCORM 1.2 and 2004 return
behavior; it supplies compatibility evidence, alongside the existing ADL-derived
normative checks, and does not replace official ADL suite execution.

The focused heading carries both position and title as ordinary visible text.
There is no separate resume live-region write. An authored accessible-name override,
title mismatch or absent suitable heading uses one visible full-summary paragraph
with `tabindex="-1"` as the sole focus destination, including in a saved replacing
Guided panel. The paragraph shows the position and keeps the localized separator
and title visually hidden in its full focused text. The cue remains until leaving the restored page or slide and is
excluded from print and canonical navigation labels. Browser focus/name evidence
does not establish screen-reader speech during a real LMS relaunch.

## Completion threshold units

New projects and exports without saved completion settings require every page to
be visited, including the last page. `DEFAULT_COMPLETION_THRESHOLD` in
`packages/content-model/src/constants.ts` owns this default. Explicitly saved
project and app thresholds keep their values.

The count takes only visits to pages in the current export. An LMS can keep a learner's
saved visits when an author replaces the package, so a visit to a page the author removed
or hid no longer counts. Renamed and moved pages keep their page ID and still count, and
so do visits saved under a current page's file name. A course the LMS already holds as
`completed` or `passed` stays that way when its pages change, with or without a pass mark.
If a learner then gives a wrong answer that sets it back and leaves the page before
correcting it, they must open the new pages to complete the course again.
Studio sends no separate progress figure to an LMS.

Studio project settings and IPC store completion thresholds as fractions (for example,
`0.8` for 80%). The published learner runtime compares page-visit percentages from 0
through 100. The desktop export boundary converts fractions once and also accepts
legacy direct callers supplying percentages above 1 through 100. A value of `1`
continues to mean 100%; use `0.01` for 1%. Nonfinite, negative, and above-100 inputs
fail export instead of producing an impossible completion requirement.

Regression coverage in `build-desktop-mode.test.ts` inspects the actual SCORM ZIP's
host configuration for fractional and percentage inputs, including the `80` that
previously became `8000`. Existing exported packages require a new export to receive
this correction.

## Course pass mark

`praxity.json` `export.passingScore` is an optional fraction above 0 through 1, set in
Publish (in percent) and read by the CLI. Omitted, exports stay completion-only: the SCO
reports no score, so practice-check results stay in the course. When set,
the course score is the average of the latest scores of the required, automatically scored
questions (`scored: true`, not optional), with each assessment group counted once by its
group result. These are the same checks the knowledge-check rule collects, so hidden,
conditional and private required checks fail export for the same reason. A pass mark with
no such question also fails export.

The result is decided only once every counted question has a submitted answer. Until then
the SCO reports no score, so neither Praxity nor an LMS applying the manifest mastery value
can judge pass/fail from a partial score. Retries follow the latest-attempt rule, so a
correct retry can turn `failed` into `passed`.

Studio exports use the percentage page rule even when a pass mark is set. SCORM 2004
also keeps a failed result incomplete while passing is required and retries remain.
The runtime accepts `completionMethod: "quiz"`; with a pass mark and scored question IDs,
it uses the same score rule and page threshold. Older quiz configurations without scored
question IDs use their quiz score and the same retryable-failure policy. A decided score, including
zero, is reported with a minimum of 0 and maximum of 100; SCORM 2004 and xAPI also report
the corresponding scaled score. No `passed` result is sent before every counted question
has a finite score. Courses without a pass mark keep their existing completion behavior.

- SCORM 2004: `cmi.completion_status` follows the page rule and knowledge-check rule,
  with retryable failures kept `incomplete` when passing is required;
  `cmi.success_status` is `unknown`, then `passed` or `failed` from the score. The manifest
  item declares `imsss:sequencing` with a primary objective, `satisfiedByMeasure="true"`
  and `imsss:minNormalizedMeasure` equal to the pass mark, so the LMS derives the same
  result from `cmi.score.scaled`.
- SCORM 1.2: `cmi.core.lesson_status` stays `incomplete` until a result exists and
  while a below-mark result has an available retry. It becomes `failed` when those
  retries are exhausted, and `passed` once it meets the mark with the page rule met.
  The decided score is retained, including zero, and is written before status.
  The manifest item declares `adlcp:masteryscore`.
- xAPI: `passed` or `failed` statements are sent once per change, with `result.success`
  and the score, before any `completed` statement. Each course page creates a new runtime,
  so the xAPI runtime saves visited pages, answers, completion, success, score, bookmark and
  suspend data to `localStorage` per course and learner and restores them on the next page.
  Stored data is validated on load. Without that storage, a multi-page xAPI course could
  not count pages or decide a result. Only the latest attempt and latest scored attempt per
  question are kept. Nothing is saved for an unidentified learner, and blocked storage falls
  back to in-memory state. The LMS passes the actor only on the launch URL, so the runtime
  carries it to later pages in the tab's `sessionStorage`. Statements the LRS rejects or never
  receives go to a saved outbox of up to 50 and are resent when the next page initializes.
- A `oneOf` assessment group scores only the member the learner picks. With a pass mark,
  every member of a counted `oneOf` group must be automatically scored, or export fails.
- A graded `all` group reports the average of answered graded questions and unanswered
  required graded questions. Unanswered required questions count as zero; unanswered
  optional questions are excluded. Groups with every question required keep the same score.
  A required question with no answer that a rule still hides once the learner has submitted
  is excluded too, and stays excluded if it appears after the group has a result.
- The tracker and manifest use the same pass mark, rounded to two decimal places in
  percent, so the SCO and an LMS agree at the boundary.
- Standalone HTML shows the result to the learner: it has no LMS to report to.
- Every field in `praxity.json` is optional and has a default. Invalid JSON or an unusable
  value in any known field stops HTML, SCORM and xAPI exports, and the Studio preview,
  with a message that names the field. An unknown field only adds an export warning. The
  field list is in `docs/prax-format/cli.md`, "Export settings".
- The Studio preview accepts a pass mark in a course without a counted question and shows no
  result. `deployCourse` refuses it for packaged exports.

Regression coverage: `tests/tracking.test.ts` (decision timing, groups, retries, SCORM 1.2
status), `build-desktop-mode.test.ts` (host config and both manifests from a real package),
and `adl-conformance.test.ts`, which validates pass-mark manifests against the bundled ADL
XSDs.

## Course completion rule and retries

### SCORM 1.2 retryable failure policy for 0.3.0

The owner approved passed/incomplete reporting while a failed course result can
still change through an authored retry. `CourseTracker` owns that decision. It uses
the latest submitted attempts and the assessment runtime's resolved attempt limits,
including the active members of a scored group. An exhausted counted question does
not make the course failure final while another counted question can still retry.
After a group member submits again, the old aggregate remains pending until the
group reports its updated score, so a member's last retry cannot finalize a stale
failure before the new aggregate arrives.
Passing with the completion rule met reports `passed`; exhausting the available
retries reports `failed`. xAPI retains its existing reporting.
The tracker records a decided failure in the shared launch state. Explicit Finish
ends communication while preserving `incomplete` and suspend for a retryable
failure, including when a retained utility adapter performs the finish.

Graded questions default to one attempt. Automatically scored knowledge checks
default to unlimited attempts; authored `attempts: 0` is also unlimited. Revealing
answers limits supported reveal questions to one attempt. The assessment owner
resolves these rules for the UI and tracking event. Suspend data retains the
submitted attempt metadata across pages and launches, within the adapter's existing
payload limit. Older saved answers without this metadata are treated as final until
a new submission supplies it. Existing packages need a new export to receive this
policy.

ADL's [SCORM 1.2 RTE](https://lms.technology/for/scorm/1.2/standards/SCORM_1.2_RunTimeEnv.pdf),
section 3.4.4, defines `failed` as completed and failed, and `incomplete` as begun
but unfinished. Its `cmi.core.entry` and `cmi.core.exit` rules associate suspend
with resume. SCORM Cloud compatibility tests found that `failed` plus suspend
returned empty entry despite retaining the bookmark and answers. The policy keeps
an attempt unfinished while retry remains available. An LMS may still override
status from the manifest mastery score, so content cannot guarantee every LMS's
attempt handling.

No empty-entry bookmark fallback is added. Empty entry can mean review of a
completed SCO. Retained location and answers alone do not confirm continuation
of a suspended attempt. The visible resume cue still requires confirmed LMS resume.

### SCORM 2004 retryable failure policy for 0.3.0

When passing is required, a failed result with retries remaining reports
`cmi.completion_status = incomplete` and `cmi.success_status = failed`, with its
score. Exhausted retries report `completed` plus `failed`; passing reports
`completed` plus `passed`. Existing page and required-check gates still apply.
Page-only completion preserves separately recorded success, including `completed`
plus `failed` when the page rule is met.

The Publish option stores optional `export.passingScore` as a fraction. Export
converts it to runtime `passMark` and `scoredAssessmentIds`. Those fields, or legacy
`completionMethod: "quiz"`, identify passing-required completion. `CourseTracker`
uses the same attempt metadata and retry decision for both SCORM versions.
SCORM 2004 suspend data now preserves and validates that metadata on resume.

Score and success transfer before completion within a commit. Explicit Finish
preserves retryable incomplete completion through the shared launch state.
Exit is `suspend` throughout, including after a pass.
Saved-page orientation still requires confirmed LMS resume. Existing packages
need a new export to receive this policy.

ADL's [SCORM 2004 4th Edition RTE](https://lms.technology/for/scorm/2004/4th_edition/standards/SCORM_2004_4ED_v1_1_RTE_20090814.pdf),
sections 4.2.4 and 4.2.22, separates SCO-defined completion from mastery.
Section 4.2.21 defines session time, not success status. The owner chose to keep
a passing-required failure unfinished while retry remains available.
Cornerstone's [status mapping](https://cornerstoneondemand.my.site.com/s/articles/How-CSOD-LMS-handles-completion-and-success-statuses-sent-from-courses?language=en_US)
documents `completed` plus `failed` as Completed by default and `incomplete` plus
`failed` as In Progress. Its failed-status feature can map either to Failed.
That article covers 3rd Edition; verify 4th Edition and tenant settings separately.
Local browser evidence establishes the saved-page journey, not Cornerstone
tenant behavior or official ADL conformance.

Publish stores `export.requireKnowledgeChecks` in `praxity.json`. Omitted or false
preserves page-based completion. When true, the page threshold must be met and every
required automatically scored knowledge check must have a passing latest submitted
attempt. Optional and ungraded surveys are excluded. Assessment groups contribute
their group outcome, so a choose-one group does not require every alternative.

Required checks that are private, hidden, or conditional cannot provide a guaranteed
reportable result; gated exports reject those configurations. Authors can make those
checks optional or choose the page-only course rule. Manual/ungraded responses are
not automatic completion gates.

Scoring uses the latest scored interaction for each question ID, while LMS interaction
history retains every attempt. Resume uses this same saved history for the completion
gate. A later incorrect submitted retry can remove the passing result; it is not a
highest-score policy.

A Commit refused during `beforeunload` or `pagehide` keeps communication open. Moodle
sends those saves with `navigator.sendBeacon`, which browsers cap at 64 KiB of unfinished
requests, so a course with many recorded answers can be refused while the LMS still holds
the values. From then on, in the Pages layout, each content page commits on arrival in that
launch, or when the learner returns to a page that opened hidden. The visit that completes
a course without a pass mark still commits at once. A commit on arrival includes a
completion that a pass-mark course would hold for departure. A SCORM 2004 course that meets
its page rule but has no passed or failed result yet sends no commit on arrival. A deck
always commits on arrival, including then and when it opened hidden.

Any other refused Commit closes Studio communication for that API object's remaining
lifetime, including navigation through index and glossary opener windows. New
documents publish the existing refusal receipt without Initialize or resume-entry
reads. Assessments and groups disable Submit and show the EN/FR reopen notice;
groups never certify unsaved responses. A new API object starts clean. A player
that resets its API object in place retains the refusal until the player reloads;
no named supported LMS is known to require that reset path.
