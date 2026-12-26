# 0082: Assessment presentation and material

## Status

Accepted. Records existing behavior; no executable change.

## Context

Assessment controls must preserve native semantics, question descriptions and deliberate feedback.

## Decision

### `packages/shared-blocks/src/assessment-choice.ts`

- `choiceAnswerResult`: Studio grades sets and surveys, rather than the library's authored
  quiz/points shape.

- `choiceInteractionReport`: SCORM 1.2 only: hex digits encode four positions each, low bit first.

- `choiceStateQuestion`: Provenance is recorded by inline producers, never inferred from authored
  classes.

### `packages/shared-blocks/src/assessment-content.ts`

- `prepareAssessmentContent`: Page footnotes must already be prepared at the page boundary.

- `fieldTrees`: Legacy tree arrays have no binding: accept only an exact rendering match.

- `questionBlockHtml`: The preview and the published page both turn a question's text into HTML
  here, so a block that one shows cannot be missing from the other. Code uses the plain `pre` that
  notes use, because React replaces this markup when the page loads and would drop the standalone
  code block's Copy button. Display math becomes an empty marked `div`, since the sanitizer removes MathML.
  `processMathBlocks` fills it in afterwards with the markup and label of the standalone equation.

- `assessmentMaterialContent`: Code fences, display math and images in a question's text stay out of
  the choice signature. Exports before 2026-12-23 left them off the page and out of the signature.
  Counting them now would make learners who already answered start those questions again.

- `htmlMaterial`: Raw HTML has no compiler exclusions. Its visible text and image sources still
  count.

### `packages/shared-blocks/src/blocks/AssessmentBlock.tsx`

- `useDescribedByRef`: Set aria-describedby on Mantine-rendered control nodes through
  useDescribedByRef. Mantine Input builds ARIA attributes after spreading caller props, so an
  undefined internal value can replace the supplied description. Native fieldsets accept the prop
  directly; a stable callback ref also works for mapped controls.

  Evidence: [Mantine 9.0.0 Input
  source](https://unpkg.com/@mantine/core@9.0.0/esm/components/Input/Input.mjs), `Input`, builds
  ariaAttributes from ctx?.describedBy and spreads them after rest on the input.
  `packages/shared-blocks/tests/assessment-description.test.tsx`, "uses the author placeholder and
  wires the description to the input", pins the resulting association.

- `MatchingPreview`: Options ids must be props: Mantine overrides attributes.options.id.

  Evidence: [Mantine 9.0.0 ComboboxOptions
  source](https://unpkg.com/@mantine/core@9.0.0/esm/components/Combobox/ComboboxOptions/ComboboxOptions.mjs),
  `ComboboxOptions`, obtains _id from its id prop and assigns it after ctx.getStyles and others.
  `packages/shared-blocks/tests/assessment-a11y.test.tsx`, "resolves matching labels and open
  dropdown controls with older arbitrary pair ids", checks the controlled listbox identity.

- `MatchingPreview`: The input keeps its keyboard/ARIA behavior; the aria-hidden display span can
  wrap without changing the native input.

- `SequencePreview`: Announcing the move, not the score. This region used to read "N of M in correct
  order" on every keystroke, which handed the learner the answer while they were still working it
  out and fired on every single move.

  Evidence: `packages/shared-blocks/tests/assessment-a11y.test.tsx`, "announces the move, never how
  many are already correct", pins the announcement text. It does not establish actual screen-reader
  speech.

- `PreviewAssessmentBlock`: The steps of an ordering question never start in the order that marking
  accepts, compared by step ID. When the shuffle lands on it, the first two steps swap, at the start
  and after Try again. A question that starts right would have no Submit until the learner moved a
  step away and back. A reopened question with no moved step and no result is shuffled again, because
  an earlier version could save the right order after Try again. Rejected: showing Submit before any
  move, because Submit all in a group would then mark an ordering question the learner skipped as
  wrong and use an attempt. Remaining limit: a learner who believes a wrong starting order is right
  must move a step before Submit appears.

  Evidence: `packages/shared-blocks/tests/ordering-question.test.tsx`, "an ordering question the
  learner has not answered".

- `SequencePreview`: The list locks once the question is checked, as the other question types do, and
  unlocks on Try again. Moving a step after Submit used to save the new order beside the old result,
  and a reopened page drops a result that doesn't match its order. The steps and their positions stay
  in the reading order; only the move buttons are disabled.

  Evidence: `packages/shared-blocks/tests/ordering-question.test.tsx`, "a checked ordering question".

- `shared-blocks.css`: One rule sets the look of every disabled button in a lesson: a faint tint of the
  text colour, no border and a muted label. It covers Submit, the downloads, the ordering, card and
  sequence arrows, and the practice activities' buttons. Mantine's disabled background is
  `--mantine-color-gray-2`, which the player maps to its border colour, so these buttons showed as
  dark grey blocks. The background and the label change together: on the tint alone, Submit's usual
  label would vanish and a download would look available. The tint is mixed with the surface colour,
  not left transparent, because the sequence arrows sit on top of content. A pressed button keeps its
  look when it locks, because it shows the learner's choice. The label is mixed from the text colour
  rather than taken from the control border token, which becomes the full text colour when the learner
  asks for more contrast. With forced colours the border is also dashed, so colour isn't the only
  sign. Previous and Next keep their own style, and so do the markers of a labelled graphic that
  reveals in order: a pale marker could vanish on the picture.

  Evidence: `packages/export-pipeline/tests/a11y/contrast-themes.spec.ts`, "every disabled lesson
  button is pale with a muted label" and "submitted sequence arrows look quietly unavailable".

- `SequencePreview`: Drag is the enhancement; the arrow buttons stay the single-pointer path WCAG
  2.5.7 requires.

- `SequencePreview`: Place ordering controls side by side after the label. Stacking two 34px
  controls made a one-line row about 86px tall and separated the ordinal, label and arrows onto
  different baselines.

- `TextResponsePreview`: A placeholder is never a label. The accessible name still comes from the
  stem, and an unset override falls back to the localized default.

- `PreviewAssessmentBlock`: Resolve shuffled defaults and any durable answer before the first render
  so learner controls never flash empty while state is being restored. The description explains the
  question, so it must be announced with the response controls rather than only sitting next to
  them. Retry returns to an answer control, not its keyboard-scrollable region. Wait until the
  response is enabled again, and stay inside this question. Responses without an enabled control
  (file upload) fall back to the question. WebKit can focus a hotspot outside its nested scroller
  after retry reflows. Keep Try again mounted until focus has left it, avoiding a stop on body.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

- `PreviewAssessmentBlock`: Say Correct or Incorrect whenever Studio can check an answer, scored or
  not, with or without authored feedback. Only `feedback: never` hides it, on
  every question type; the question then says Completed. The wrong mark reads
  "Incorrect" in English and French, never "Not quite" or "Pas tout à fait". A private written
  answer says where it is kept: the LMS's saved progress in SCORM courses, the device elsewhere. A
  view-only launch keeps nothing, so it shows neither.

  Evidence: owner decision, 2026-12-22.

- `PreviewAssessmentBlock`: Submit is disabled while the answer is empty, including after the
  learner clears it, so an empty answer never uses an attempt. The button stays in place and the
  "Enter a response" hint appears beside it and is announced politely; on a narrow page the hint
  wraps below the button. The hint isn't a second `status` region, because that one carries save
  notices. `isEmptyAnswer` decides what counts as no answer: nothing selected, matched, sorted or
  rated, or only blank text. An ordering question always holds an order, so it counts as unanswered
  until the learner moves an item. A partly answered question can still be submitted. A cleared
  question that is reopened looks untouched, with no Submit button or hint, so a page never opens
  with the message.

  Evidence: `packages/shared-blocks/tests/unanswered-submission.test.tsx`, "a question whose answer
  was cleared".

- `PreviewAssessmentBlock`: Grammar's compatibility projection also promotes option feedback into
  the overall field. Show it only beside that option, never below the question, where it would
  answer for options the author wrote nothing about. The table in
  `docs/prax-format/reference/blocks-assessments.md#choice` gives what each answer reads, and
  `packages/shared-blocks/src/blocks/AssessmentBlock.feedback.test.tsx` checks every cell.

- `ChoicePreview`: A right answer the learner didn't choose has its own result, `missed`: a grey
  dashed outline, the tick and "Correct answer". With the green box of a chosen right answer, it
  looked as if the learner had picked it. Once a question is checked, its options no longer react to
  the pointer, because they can't be changed.

  Evidence: `packages/export-pipeline/tests/a11y/activity-cards.spec.ts`, "marks survive retry and
  reveal the final answer".

- `PreviewAssessmentBlock`: When a question allows several answers, name each ticked option before
  its mark in the action's description, even when only one is ticked. The mark belongs to that
  option: "Correct" alone would sound like the result of a question that is still wrong. Focus stays
  on the action because a choice question shows no overall result to focus.
  `packages/shared-blocks/src/blocks/AssessmentBlock.feedback-description.test.tsx` checks the
  description and the focus target.

- `PreviewAssessmentBlock`: NVDA reads the button and its feedback description once in browse and
  focus modes. The summary and row reveals share one timing; keep the scroll anchor off until it
  finishes.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

- `shared-blocks.css`: Text boxes, dropdowns, blanks and number rating boxes share one thin border,
  `--praxity-color-activity-border`, which has at least 3:1 contrast with the page. Blanks and rating
  boxes used `--line-mid`, which is too faint to show where to type or press. Every tick box
  uses the checklist's 2px `--ink-2` border and one drawn tick. The empty circles in rating and
  sorting tables, in a question group's picker and in a retrieval sheet's date choices use that
  border too, so round and square choices look like one design. A table's tick box, which no grammar
  4 lesson can produce, keeps Mantine's own tick. With forced colours, a chosen circle draws its dot
  in the text colour. The browser removes the circle's own fill, so a light dot left it looking empty
  until Submit. Chosen circles and ticked boxes set `print-color-adjust: exact`, because browsers
  leave out backgrounds when they print and a white mark would vanish on white paper.

- `shared-blocks.css`: Self-check, highlight, write your own options and the retrieval sheet share one
  title size (`--type-h3`, the question size), one outlined Start over button and one small, quiet
  line about where answers go. Each keeps its own approved sentence, because each stores or sends
  something different. The retrieval sheet has no Start over button: it holds only a date and a side,
  and both are changed directly. With forced colours the browser removes the main buttons' fill, so
  they get a border too. Without it they looked like plain text beside an outlined Start over.

- `AssessmentResult`: Every question type shows a result the same way: a tick or a cross, the word
  "Correct" or "Incorrect", and the success or error text colour. Matching, blanks, sorting and
  rating rows, and the picture question all use this one component. Choice questions show the same
  icon, word and colour in their own larger markup, and add "Correct answer" for a missed option.
  An ordering question has only its overall result. A wrong sorting or rating row adds the expected
  answer on its own line. Review comments leave that line and the picture's list out of the text they
  attach to, so a comment keeps its place and never stores a learner's result.

- `FillBlankPreview`: A blank's result sits under its field. Beside the field, the word read as part
  of the sentence.

- `HotspotPreview`: Before checking, a tick marks each chosen spot, as in a tick box. After checking,
  a chosen spot shows a tick or a cross. The words are in a list under the picture, because a word on
  a small spot would cover the picture or its neighbours. Each spot's button is described by its
  word. When results are hidden, the tick still means only "chosen". Known gap: a spot the
  learner missed isn't shown, even when the course reveals answers, so a partly right question can
  list only "Correct" spots above an overall "Incorrect".

### `packages/shared-blocks/src/viewer/assessment-group-runtime.ts`

- `showMissing`: Without `requireAll`, a group marks the answered questions, then shows the
  `requireAll` message and outlines the missing required ones. Focus stays on the feedback for the
  questions just marked and moves to the first missing question only when none was marked. When no
  question is required, that message would be wrong, so the group lists the unanswered questions as
  its results list names them and leaves focus alone. The required message ends with the same list,
  because a learner whose focus stays on feedback can't tell which question is outlined. The
  outlined control is described by the instruction alone, so the list isn't read twice. A `oneOf`
  group names the question as its picker does. A partly answered question isn't called unanswered,
  but one whose answer was cleared is; if nothing else would be said, the group repeats its progress
  line. Written answers in a group with nothing to check keep only "Responses saved". A question
  hidden by course logic is never asked for, because the learner can't reach it. A required question
  that a rule still hides after the learner submits doesn't hold back the group result either; see
  `leftOutNow` in ADR 0084.

  Evidence: `packages/shared-blocks/tests/unanswered-submission.test.tsx`, "a group submitted with an
  unanswered question".

- `reviewHeading`: The results list shows "Review questions" as a heading, one level below the nearest
  heading at or before the group's header, which is the group's own title when it has one. Headings
  in other groups' results lists and on other slides don't count, so the level never depends on the
  order of submission or on hidden slides. The list was a `nav` that only screen readers heard named.
  It is now a plain container, so the name is announced once, as a heading learners can jump to.
  `resumeFocusTarget` skips this heading. On a page without a title of its own, returning would
  otherwise put focus on the results, past the questions. Each result has the same mark as on its
  question. "Not answered" has none, because nothing was marked.

## Sources

The comments and corresponding implementations in the files named above at commit
`bed54f6109aa4ae868c981f53233a5ee9c5afdd7`. These record the existing rationale;
they are not new platform measurements or a new accessibility conformance claim.

## Consequences

Changes to these owners must preserve the stated behavior or replace this record with
the reason for changing it. Comment removal alone does not establish new browser or
assistive-technology evidence.
