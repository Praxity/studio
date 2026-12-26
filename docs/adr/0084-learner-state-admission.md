# 0084: Learner state admission and effect lifetime

## Status

Accepted. Records existing behavior; no executable change. The rule-counting entries, added on 2026-12-23, are new behavior.

## Context

An observation, a proposed write and a confirmed write carry different authority.

## Decision

### `packages/shared-blocks/src/activity-effects.ts`

- `createActivityEffects`: Async admissions retain their activity generation; synchronous turns
  retain revision/intent. Both use this owner's external lifetime authority.

- `publish`: Visit activity order, rather than dirty-insertion order, on every resumed pass.

- `drain`: Local cancellation and receipts settle even after external ownership is lost. Receipts
  observe the entire synchronous command/effect turn.

- `append`: Internal continuations join the FIFO without invalidating their originating turn.

### `packages/shared-blocks/src/assessment-saved-state.ts`

- `admitSavedAssessmentState`: A submitted answer can leave a part empty, so its entry count cannot
  show whether the author added or removed a part. A submitted match, categorize, matrix or
  fill-in-the-blank record with fewer entries than parts saves the question's part count as
  `parts`. Records without it are complete, so their entry count serves.

### `packages/shared-blocks/src/block-state-policy.ts`

- `filterPrivateSuspendData`: Filter private block answers from round trips through logic/deck
  custom state and older suspend records. Preserve unrelated bytes exactly when nothing private was
  removed.

### `packages/shared-blocks/src/blocks/AssessmentBlock.tsx`

- `isWrongOnlyByQuoteStyle`: Typed blanks once treated curly and straight quotes as different
  characters. An answer recorded as wrong for that reason alone restores with its recorded verdict
  and attempt count, which the LMS already holds. The next submission uses the current comparison.

### `packages/shared-blocks/src/choice-learner-state.ts`

- `prepareChoiceAssessmentState`: Only a deliberate write can sign state or archive a preceding
  submitted answer.

### `packages/shared-blocks/src/choice-state-facts.ts`

- `choiceGroupDefinitionIsValid`: Refuse lossy normalization; omitted mode retains the renderer's
  schema default.

### `packages/shared-blocks/src/learner-block-state.ts`

- `withLearnerStateAuthority`: Tracker state and reporting methods retain their admitted adapter and
  refuse writes after authority is revoked.

- `writeLearnerBlockState`: All learner writes retain the caller's authority, including across
  reentrant callbacks.

- `captureLearnerBlockState`: A session retains one admitted provider. Replacement can never
  redirect its writes.

- `read`: An absent device store reports unavailable before get. The host also catches failed reads
  and reports unavailable afterward; that transition cannot establish an empty store or authorize
  overwriting unread bytes.

- `write`: A saved receipt is also evidence of stored bytes, even if an injected set queued a newer
  edit. The session must not certify that newer draft with it.

### `packages/shared-blocks/src/learner-state.ts`

- `isChoiceContentSignature`: Persisted syntax must not load the material-hashing runtime.

### `packages/shared-blocks/src/logic/variable-store.ts`

- `persist`: A refused save must not certify progress or retry with the other keys removed.

- `counted`: A rule with `add` or `subtract` runs when its condition becomes true
  (decided 2026-12-22, including no second run when the page is reopened). Suspend data keeps the
  last result of each such rule under `r`, keyed by the last 12 characters of the rule's block ID:
  about 19 characters for each rule once SCORM escapes the quotes, plus 8 for the key. It is written with the variables, so a refused
  save loses both or neither. Data without `r` stays valid.

### `packages/shared-blocks/src/logic/logic-engine.ts`

- `evaluate`: A condition that reads a question counts only after that question has restored its
  saved answer (`data-hydrated`). Before that, an answered question looks unanswered. On a page the
  learner visited before `r` existed, a condition that is already true is recorded without running.

- `evaluate`: Next runs an ordinary pass. `refreshVisibility` would lose a jump whose condition was
  restored with the page, and a gate that depends on a variable set in the same pass.

- `evaluate("retry")`: Try again clears a question's result without sending an interaction. The
  runtime observes `data-result` and records that the condition is false, so the next wrong answer
  counts. This pass runs no actions, so a hint shown for a wrong answer stays visible.

### `packages/shared-blocks/src/self-check-consumers.ts`

- `dispatchSelfCheckEvent`: A reentrant listener cannot turn an old dispatch into a fresh learner
  effect.

- `dispatchSelfCheckEvent`: Cancellation still notifies UI observers, with a revoked write stamp.

- `requestSelfCheckFrame`: Scheduling captures authority once; callback delivery cannot borrow a
  later lifetime.

### `packages/shared-blocks/src/self-check-prompt.ts`

- `scalarSetting`: A future object-valued schema setting must not broaden this record.

### `packages/shared-blocks/src/self-check-session.ts`

- `initialize`: Every member has independent progress; one reentrant read cannot abandon siblings.

### `packages/shared-blocks/src/self-check-state.ts`

- `selfCheckContentRevision`: Comparison compatibility, independent of source/artifact revision and
  part order. Hash exact decoded Content: grammar already handles structural line endings and
  continuation indentation; authored whitespace and Unicode spelling can carry meaning.

### `packages/shared-blocks/src/write-distractors-session.ts`

- `write`: A missing receipt can mean execution without acknowledgement. Never infer an empty store
  from it on a subsequent revision change.

- `read`: Retry after an unacknowledged write observes the store again. An older confirmed receipt
  must not mask those newly read bytes in the reducer.

### `packages/shared-blocks/src/write-distractors-state.model.test.ts`

- `model oracle`: Keep the generated model oracle independent of production codecs, bounds helpers
  and comparison validators. Stage permissions come from the learning-patterns CONTRACTS.md stage
  table; stored fixtures supply independent admission classifications.

### `packages/shared-blocks/src/write-distractors-state.ts`

- `save`: A changed unencodable value retires the prior proposal. Its late receipt cannot certify
  that this newer text was saved.

- `reduceWriteDistractors`: Hold writes while the initial read is pending. Failed admission still
  permits an explicit learner discard, as required by the learning-patterns CONTRACTS.md admission
  and passive-restore table.

### `packages/shared-blocks/src/viewer/assessment-group-runtime.ts`

- `showResults`: A group's pass mark applies to the share of right answers when none of its questions is
  scored. A group submitted under this rule saves `comparesCorrectShare`. A completed group without it
  was submitted when the pass mark was ignored, and keeps that result on reopening. Owner decision,
  2026-12-22.

- `leftOutNow`: A required question that a rule hides stops counting in its group, so the learner
  and the LMS get a result. A question that appears after the result doesn't count. Owner decision,
  2026-12-23. The rule:

  1. Only the rules runtime says a question is hidden; slides, tabs and the `hidden` written at
     export never do.
  2. Its answer is "not hidden" until the rules have run and every block they read has loaded or
     has no saved answer.
  3. At Submit, the group submits the answers, runs the rules, then looks once: each unanswered
     question the rules hide is left out, and any question then visible is treated normally.
  4. Requirements, score, pass mark and progress use only the remaining questions, so if the
     only scored question is left out, the pass mark applies to the share of right answers.
  5. If every question would be left out, none is, and the group reports nothing.
  6. The list of left-out questions is saved only with a reported result, and those questions
     stay out of later submissions even if they appear.
  7. Leaving the slide or page changes nothing, and reopening uses the saved list, not the page
     or the rules.
  8. On opening, the list is dropped unless every required question that counted still has an
     attempt on its current version. A dropped list is also removed from the saved progress.

  The rules runtime's `isHidden` answers for sentences 1 and 2. It also says "not hidden" while an
  answer waits for the next run of the rules, because pages whose rules depend on a self-check
  can't run them on demand. The list is `skippedMemberIds` in the group's saved state, and the
  choice evidence leaves the same IDs out of the group's signature. Nothing else saved tells a
  question left out at Submit from one the author added later. A dropped list is removed at the
  next Submit, before any question gets a new attempt, because a grouped question can only be
  submitted with its group. So a later opening can't accept the old list. A completed group loses
  its dropped list on opening, through the write that already marks the group unfinished.
  Reopening a course to review it writes nothing. The Submit button stays after a result that
  leaves questions out, because a grouped question has no button of its own and may still appear.

### `packages/shared-blocks/src/logic/visibility.ts`

- `hiddenWithSections`: Hiding a heading hides its section. Hiding a block with a title hides the
  title and the block, nothing else. The export, the preview, narration and the rules runtime all
  take this from here.

- `authorHiddenBlockIds`: What a PDF leaves out: `hide` and the sections under hidden headings.
  A PDF can't follow `visible` or a rule, so it stops for those. Either one in a section under a
  hidden heading still counts, because on the web it can show content there. One inside a block that
  has `hide` itself doesn't.

- `resolveBlockTargetIds`: The title of an accordion, tabs, sequence, comparison or columns block is
  published as a heading of its own, before the block. When the block has `hide`, `visible` or
  `name`, the grammar puts the block's ID in the title's `_titleOf`, so the two are shown and hidden
  together and hiding the title hides no section. Only the block keeps the name, so
  `require` and conditions act on the block. In 0.4.0 both had the name, and rules found the title first.

- `resolveShownBlockIds`: Showing a heading leaves out the parts of its section that are hidden
  themselves, by `hide`, a false `visible` or a rule that names them, and the sections of smaller
  headings hidden that way. The rules runtime remembers which blocks are hidden themselves, so the
  order of the rules doesn't matter when a heading is shown. Hiding a heading still hides its whole
  section, so a later rule that hides the heading also hides a part that an earlier rule showed.

- `rulesHidingPassMarkQuestions` in `html-gen.ts`: A rule that shows a heading doesn't undo a rule
  that hides a question under it, so the pass mark warning appears for that question.

### `packages/export-pipeline/src/runtime-plan.ts`

- `planPageRuntime`: A page loads the rules script when any block starts hidden, also with `hide`
  and no rule, so that the group can ask whether its question is hidden.

### `packages/export-pipeline/src/module-deck.ts`

- `pageGates`: Guided slides refuse rules and conditions, so a block that is hidden at the start
  stays hidden. Its gate is published with `hidden` and never blocks Next. It isn't left out,
  because the player drops saved releases of gates it doesn't know. A learner with no tries left
  would then be stuck if the author shows the question again. A group's gate comes from the members
  that show. Hiding a group hides only its title, so its members still count.
- `shownCompleted` in `assessment-group-runtime.ts`: A hidden question that the learner already
  answered still counts in the group's result. The learner can't try it again, so the slide opens
  once the questions that show are finished, and the result stays as it is.
- `data-unfinished` in `assessment-group-runtime.ts`: On a page, a rule can hide a submitted question
  that is wrong and has tries left. The group lists such questions apart from `data-completed`, so
  Next can pass over the hidden ones while the group's result and its event stay as they were.

## Sources

The comments and corresponding implementations in the files named above at commit
`bed54f6109aa4ae868c981f53233a5ee9c5afdd7`. These record the existing rationale;
they are not new platform measurements or a new accessibility conformance claim.

## Consequences

Changes to these owners must preserve the stated behavior or replace this record with
the reason for changing it. Comment removal alone does not establish new browser or
assistive-technology evidence.
