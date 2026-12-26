# Questions and groups

Settings go in braces on the opener. Parts hold learner text. Omitted settings keep the schema or renderer default.

## Answers in the LMS report

SCORM and xAPI courses report each submitted answer. This is what a teacher reads:

| Question | Example of a reported answer |
|---|---|
| choice | `stop-work-and-isolate-the-hazard` (SCORM 2004 uses `_` instead of `-`) |
| choice whose options need their exact words | `5 > 3` or `-10 °C \| 2.5 °C` |
| match | `Hazard: Control \| Risk: Likelihood` |
| order | `1. Stop work \| 2. Isolate the hazard \| 3. Report it` |
| categorize | `Banana peel: Compost \| Glass jar: Recycling` |
| fill-blank | `1. lockout \| 2. supervisor` |
| matrix | `I feel prepared: Agree \| I know who to call: Disagree` |
| hotspot | `Valve \| Gauge` |
| rating | The number chosen, counted from 1 |
| free-response | The learner's text |

The answer uses the labels in the language of the lesson. If two labels in a question are the same, each shows its position, as in `Valve (2)`. In a French lesson, a space comes before the colon.

A choice answer is normally a simplified form of the option: unaccented lowercase letters, digits and hyphens. In SCORM, a question's answers are reported in the options' exact words instead when the simplified form would mislead a teacher, for example when:

- two options would look the same, such as `5 > 3` and `5 < 3`, or `pêcheur` and `pécheur`
- an option has letters outside the Latin alphabet
- an option starts with a number that has a sign before it or a decimal mark, such as `-5 °C`, `≥ 5`, `0.5 mg`, or `0,5 mg` in a French lesson

A sign or decimal later in an option doesn't count, so `x = -3` is reported as `x-3` unless two options would look the same.

In SCORM 1.2, a multiple-answer question with too many options to report every selection in words keeps the simplified form. xAPI always sends the simplified form together with the full wording of each option.

A report holds up to 250 characters of an answer in SCORM 1.2 and 3,900 in SCORM 2004. xAPI has no limit. Studio shortens long labels first, then cuts the end, and marks each cut with `…`. If two shortened labels in a question look the same, each shows its position when there is room for the whole answer. A free-response answer over the limit is cut without a mark. Give match, order, categorize, matrix and hotspot items short, distinct labels so that a SCORM 1.2 report shows them whole. The learner's own saved answer is never shortened.

SCORM 2004 reports show a written answer on one line, because Moodle refuses line breaks. The learner still sees the paragraphs.

Moodle shows the answers in different places:

- **SCORM 1.2.** Open the activity, choose Reports, then Interactions report. Each answer is under Response.
- **SCORM 2004.** The Interactions report leaves the answers out. Open the activity, choose Reports, select the learner's attempt, then Track details. Each answer is beside an element name that ends in `learner_response`.

A course you published earlier keeps reporting codes for these answers until you export it again and replace the package in the LMS. Answers already in the LMS don't change, so one report can show a code for one learner and words for another.

Private questions are left out of the report. See [private choice](#choice) and [private free-response](#free-response).

## choice

Ask learners to choose one or more answers. See the [example](../examples/patterns/assessment-choice.prax).

The subject is the question. Write at least two nonempty options. `( )` and `(x)` allow one selection and at most one correct option. `[ ]` and `[x]` allow several selections. Keep the marker kind consistent. A choice with no correct option is an ungraded poll or reflection. It completes on submission, contributes no score, and does not require a correct result, even with scored or required. Its LMS result is neutral. Page completion rules still apply.

Put question parts before the first option. Put an option's `feedback:` directly after that option or its indented continuation, with no blank line. Each option owns at most one feedback part. Timing words such as `immediate` and `never` are not feedback text.

An option's feedback shows only under that option, and only when the learner chose it. Feedback for the whole question shows below the options. This table gives what the learner reads besides the result. For a right answer, read `correct:` where the table says `incorrect:`.

| The learner chose | No whole-question feedback | `feedback:` only | `incorrect:`, with or without `feedback:` | Empty `incorrect:`, with or without `feedback:` |
|---|---|---|---|---|
| An answer with its own feedback | Its own | Its own | Its own and `incorrect:` | Its own |
| An answer without its own feedback, or "I don't know" | Nothing | `feedback:` | `incorrect:` | Nothing |
| Several answers, partly right, where a chosen wrong answer has its own feedback | Each chosen answer's own | Each chosen answer's own | Each chosen answer's own and `incorrect:` | Each chosen answer's own |
| Several answers, partly right, where only chosen right answers have their own feedback | Each chosen answer's own | Each chosen answer's own and `feedback:` | Each chosen answer's own and `incorrect:` | Each chosen answer's own |

An empty `feedback:` counts as not written. Whole-question text that repeats a chosen answer's own feedback shows once. In a question with no right answer, write whole-question text as `feedback:`; it shows for answers without their own feedback.

After a learner checks an answer, Studio shows Correct or Incorrect whenever the question has a right answer, even if it is unscored and you wrote no feedback. Write `feedback: never` before the first option to hide the result; the question then says Completed. It has no effect if you also write `correct:`, `incorrect:` or option feedback, and `feedbackMode=reveal` still shows the result.

[Shared block settings](blocks.md#shared-block-settings) apply.

[Shared question settings and parts](blocks.md#shared-question-settings-and-parts) apply.

An explicit `{shuffle}` or `{shuffle=false}` overrides lesson and course component
defaults. Omitted shuffle uses the effective component default; without one,
options keep authored order.

| Setting | Values | Default | Purpose |
|---|---|---|---|
| `dontKnow` | `true`, `false` | Derived from scoring and pass gates | Offer the last "I don't know" radio. Single-answer choices only. |
| `private` | `true`, `false` | Omitted | Opt in to device-only practice. Single-answer choices only. |

```prax
# Example

::: choice Which action is safest first? {shuffle}
incorrect: Review the procedure.
(x) Stop work and isolate the hazard
feedback: Isolation prevents further injury.
( ) Keep working
feedback: Continuing leaves the hazard in place.
:::
```

Single-answer choices offer a final "I don't know" answer. It has no letter; it shows a "?" marker in the key position. The marker is decorative, so the radio's accessible name stays "I don't know" in English or "Je ne sais pas" in French. Set `{dontKnow}`, `{dontKnow=true}` or `{dontKnow=false}` to override the default. Values must be booleans, without quotes. This setting is an error on multiple-answer choices and other block types. When omitted, it is on for ungraded checks and off for questions that contribute to a score or pass gate, including a group's or module deck's effective pass gate.

Choosing it counts as answered for required questions and attempt gates. It earns no points and follows the same retry and gate rules as an incorrect answer. A pass gate stays locked while retries remain and opens after the submitted final attempt when no retries remain. The chosen row has a neutral question-mark icon and `You chose "I don't know"`, or `Vous avez choisi « Je ne sais pas »`. The correct answer and explanation appear after submission. Group summaries count these answers separately. Print includes the option last. Option narration, when enabled, reads it last.

SCORM 1.2 saves a submitted choice and its interaction row together within the
4,096-character suspend-data limit. In every course, progress that no longer fits as
plain text is compressed losslessly, and existing saves still open. If the payload cannot fit or the LMS
refuses it, the previous saved progress remains intact. The choice stays editable,
shows an English/French not-saved notice and permits retry without consuming an
attempt. Saving never removes another answer or interaction row to make room.
A written answer that cannot be saved on Submit also stays editable, so the learner can
shorten it. Submitting the same text again, a second or more later, accepts it without
saving it, so the learner can move on. Other question types show the same notice but stay submitted; their result
may still be recorded. Written answers leave room for the pages, required results and gates
still to be recorded. When those can't all fit in 4,096 characters, the course may not be
able to complete.
If saved data cannot be decoded, the course keeps those bytes and grants no
current credit from them. Every LMS-bound assessment, including open text, keeps
its answer editable and shows the storage notice. Tab storage can recover the
unsaved draft after reload for the same course, LMS learner and damaged attempt.
If tab storage or learner identity is unavailable, keep a copy before leaving.
The course reports no completion, success or score while the data is held. This
submission refusal applies only to SCORM 1.2; other formats retain their existing submission behavior.

Set `{private}` or `{private=true}` for device-only practice. Omitted privacy and `{private=false}` keep ordinary choice behavior. Write booleans without quotes. Privacy settings are unavailable on multiple-answer choices, even with a false value.

A private choice must be optional, unscored, outside assessment groups and without a gate. `scored=true`, `required=true`, either `deckGate` value and group membership are errors. A positive unscored `points` weight does not create a score. Optional containers may hold private choices. Grammar 4 has no container `required` or `deckGate` setting.

Course logic can't read a private choice. `if:`, `and:`, `or:` and `visible` can't refer to it, and `require` can't target it or a container that holds it. Public conditions may show or hide it.

Private choices use the same radios, Check, feedback and Try again as ordinary choices. A secondary-text line after the actions explains that the answers stay in this browser and are not sent to the LMS. When the provider identifies both learner and attempt, saved work is separate for that course, learner and attempt; otherwise the line explains that other people using this browser may see it. Restoring progress is shown silently. Saving and successful saves show no message; a failed save uses the existing error text style and is announced once on the first deliberate failed write, including after a silent restore failure. A private draft that adds a device policy needs a full preview refresh before it can render. Native PDF prints private choices like any other choice.

```prax
# Private practice

::: choice Which action comes first? {private scored=false required=false}
(x) Stop and check
( ) Continue without checking
:::
```

This differs from [free-response privacy](#free-response): free-response `private=true` suppresses interaction reporting but still saves the response text in the LMS's saved progress. That existing behavior is unchanged.

### Developer details

Unsupported private-choice scoring, required, gate or group settings use `private-choice-practice-only`. Container `required` and `deckGate` spellings retain `unknown-setting`.

Reporting uses the reserved `dont-know` response. SCORM 2004 sends it as `dont_know`, because Moodle rejects hyphens in short identifiers; SCORM 1.2 and xAPI keep `dont-know`. If a SCORM report gives the question's [answers in words](#answers-in-the-lms-report), it says "I don't know" or "Je ne sais pas" instead. SCORM 1.2 and 2004 record `neutral`, retaining the readable question description. SCORM 1.2 uses its existing performance interaction representation for readable choice identifiers. xAPI records `success: false` and a choice definition with an English/French `dont-know` entry. The course score still counts the answer as incorrect.

For the [private choice settings](#choice), omitted privacy and `private=false` add no state-policy entry. Quoted booleans use `bad-setting-value`. Privacy on multiple-answer choices uses `response-invariant` with `private-single-only`.

The [private choice logic restrictions](#choice) use `practice-no-tracking` at the condition, visibility setting or action, including attempted/completed field reads. Scalar action values that merely spell a reference remain literal text. Desktop project-session admission, preview input, export and the HTML build script enforce only `practice-no-tracking` and `private-choice-practice-only` from course validation; other course codes retain their existing non-blocking status. Refusals carry the source file, line, column, span and localization reference. A source refusal keeps the local Read preview session open with compilation fenced; subscribers receive diagnostics so authors and agents can repair the source with `praxity edit`. An outside change that introduces a refusal preserves the last valid compiled page. Refusals found only in compiled output carry the message without a source location. Export and HTML build failures return their codes and available locations.


## match

Ask learners to pair related entries. See the [example](../examples/full-featured.prax).


The subject is the question. Write at least two flat bullet pairs as `- Prompt -> Answer`. Both sides need text.

[Shared block settings](blocks.md#shared-block-settings) apply.

[Shared question settings and parts](blocks.md#shared-question-settings-and-parts) apply.

| Part | Learner text |
|---|---|
| `placeholder:` | Brief input hint. Keep instructions in visible body prose. |

```prax
# Example

::: match Question
- First -> Answer
- Second -> Other answer
:::
```

## order

Ask learners to put steps in the correct order. See the [example](../examples/full-featured.prax).

The subject is the question. Write at least two numbered steps in their correct order. Nested lists are errors.

Learners see the steps shuffled, never starting in the correct order, so a question with two steps always starts reversed. Submit appears once the learner moves a step; a question that isn't scored shows Check instead. The steps are locked after that. If the learner has attempts left, Try again unlocks and reshuffles them.

[Shared block settings](blocks.md#shared-block-settings) apply.

[Shared question settings and parts](blocks.md#shared-question-settings-and-parts) apply.

```prax
# Example

::: order Question
1. First step
2. Second step
:::
```

## categorize

Ask learners to sort entries into categories. See the [example](../examples/full-featured.prax).

The subject is the question. Write at least two titled `::` categories. Each contains a nonempty flat bullet list of its correct entries.

[Shared block settings](blocks.md#shared-block-settings) apply.

[Shared question settings and parts](blocks.md#shared-question-settings-and-parts) apply.

```prax
# Example

::: categorize Question
:: First category
- First entry
:: Second category
- Second entry
:::
```

## categorize-item

Name one category and list its correct entries. See the [example](../examples/full-featured.prax).

Start an item with `:: Title`. Its title is required. The next item or container closer ends it. Close nested blocks before the next item.

[Shared block settings](blocks.md#shared-block-settings) apply.

## fill-blank

Ask learners to complete missing words. See the [example](../examples/patterns/fill-blank-styles.prax).

The subject is the question. Body prose needs at least one blank. Typed blanks accept `{colour|color}` alternatives, `{~permit*}` wildcard patterns, or open `____` blanks. Typed answers ignore case, extra spaces and the difference between curly and straight apostrophes or quotation marks. To test that difference, use a dropdown blank. Dropdown blanks need distinct choices and at least one starred correct answer, such as `{red|*blue}`. Word-bank answers must appear in `bank:`; repeated answers need enough occurrences. Escape a pipe within a word as `\|`. Open blanks cannot use feedbackMode=reveal. Variables, glossary terms, escaped braces and code are not blanks. An answer can't contain a glossary term, whether it is a definition or a mention: `{[PPE]{}}` stops the export with `blank-answer-glossary-term`. Write `{PPE}` and put the glossary term elsewhere in the sentence.

[Shared block settings](blocks.md#shared-block-settings) apply.

[Shared question settings and parts](blocks.md#shared-question-settings-and-parts) apply.

| Setting | Values | Default | Purpose |
|---|---|---|---|
| `style` | `typed`, `word-bank`, `dropdown` | `typed` | Select the style. |

| Part | Learner text |
|---|---|
| `placeholder:` | Brief input hint. Keep instructions in visible body prose. |
| `bank:` | Word-bank entries separated by unescaped pipes. |

```prax
# Example

::: fill-blank Question
Complete the {answer}.
:::
```

## free-response

Collect a written reflection or explanation. See the [example](../examples/patterns/assessment-variants.prax).

The subject is the question. Put instructions in visible body prose and a short input hint in placeholder. The button part labels the completion action. Private responses are excluded from LMS reporting.

The description keeps every paragraph, ordered or unordered list, nested list and supported inline format, including emphasis and links. An optional `::: text` wrapper keeps the same prose. Other nested blocks, headings, images, tables, dividers and code or math fences are refused with a source location during inspection. Put those beside the question instead.

HTML, previews, narration and PDF retain the complete description. Interaction reporting sends the question and description as plain text in authored order. Learners see the complete question and description, SCORM 2004 reports shorten that text to 250 characters, and xAPI reports keep it whole. The SCORM 2004 summary is localized and ends with an ellipsis when shortened. SCORM 1.2 has no interaction description field; its learner page still contains the complete description. Private responses send no interaction. Their text still saves in the LMS's saved progress; this setting does not make free-response storage device-only. Choice privacy has a separate device-only contract.

A private question tells learners where the answer is kept. In SCORM courses: "Your answer isn't in the answer report. Your LMS keeps a copy with your saved progress." In HTML and xAPI courses: "Your answer is saved on this device only."

[Shared block settings](blocks.md#shared-block-settings) apply.

[Shared question settings and parts](blocks.md#shared-question-settings-and-parts) apply.

| Setting | Values | Default | Purpose |
|---|---|---|---|
| `download` | `txt`, `docx`, `both` | Omitted | Offer response downloads in these formats. The download buttons replace Submit, so [rules](logic.md) can't read or require the question, unless it is `private` and not scored, or in a `group` that isn't inside another block. |
| `private` | `true`, `false` | Omitted | Keep the response out of LMS reporting. |

| Part | Learner text |
|---|---|
| `placeholder:` | Brief input hint. Keep instructions in visible body prose. |
| `button:` | Submit or completion button label. |

```prax
# Example

::: free-response Question
placeholder: Write your reflection
:::
```

### Developer details

LMS suspend `blockState` stores free-response text even with `private=true`. See the [privacy guidance](#free-response).

## rating

Ask learners to select a value on a labelled scale. See the [example](../examples/patterns/assessment-variants.prax).

The subject is the question. Write a numbered list of 2 to 10 scale labels, lowest first, or set scale to a number from 2 to 10. Use one form.

SCORM and xAPI courses report the number the learner chose, counting from 1 for the first label. Each later change is reported as another answer, including each option a learner rests on for half a second while moving through the scale with the arrow keys. A rating is neither right nor wrong and never affects a score. When you publish an updated course over one from before ratings were reported, a rating the learner already gave still shows, and the LMS receives it only if the learner changes it.

[Shared block settings](blocks.md#shared-block-settings) apply.

[Shared question settings and parts](blocks.md#shared-question-settings-and-parts) apply.

| Setting | Values | Default | Purpose |
|---|---|---|---|
| `style` | `likert`, `stars`, `slider` | `likert` | Select the style. |
| `scale` | integer, at least 2, at most 10 | Omitted | Numeric rating scale. Use this or a numbered label list, never both. |

```prax
# Example

::: rating Question
1. Low
2. High
:::
```

## matrix

Ask several questions that share one rating scale. See the [example](../examples/patterns/matrix-likert.prax).

The subject is the question. Write a numbered scale of 2 to 10 labels, then at least one bullet statement. Each statement uses that scale.

[Shared block settings](blocks.md#shared-block-settings) apply.

[Shared question settings and parts](blocks.md#shared-question-settings-and-parts) apply.

| Setting | Values | Default | Purpose |
|---|---|---|---|
| `style` | `likert` | `likert` | Select the style. |

```prax
# Example

::: matrix Question
1. Low
2. High
- First statement
:::
```

## hotspot

Ask learners to select one or more regions of an image. See the [example](../examples/patterns/hotspot-regions.prax).

The subject is the question. Put exactly one image before a nonempty flat bullet list of spots. Each spot is `- Label {settings}`. At least one spot must be correct. When several are, learners are asked to select all that apply, and the answer is right only when they select every correct spot and no other. Coordinates are percentages of the image. Shapes must stay inside its bounds. See the spot settings below.

[Shared block settings](blocks.md#shared-block-settings) apply.

[Shared question settings and parts](blocks.md#shared-question-settings-and-parts) apply.

```prax
# Example

::: hotspot Question
![Description](/assets/diagram.png)
- Target {x=50 y=50 correct}
:::
```

## hotspot-spot

Define one selectable region on the question image. See the [example](../examples/patterns/hotspot-regions.prax).

Point uses x and y. Rect uses x, y, w and h. Ellipse uses x, y, rx and ry. Polygon uses at least three comma-separated coordinate pairs in points. Quote the polygon value. Widths, heights and radii must be positive.

| Setting | Values | Default | Purpose |
|---|---|---|---|
| `shape` | `point`, `rect`, `ellipse`, `polygon` | `point` | Select the shape. |
| `x` | number, at least 0, at most 100 | Omitted | Select the x. |
| `y` | number, at least 0, at most 100 | Omitted | Select the y. |
| `w` | number, above 0, at most 100 | Omitted | Select the w. |
| `h` | number, above 0, at most 100 | Omitted | Select the h. |
| `rx` | number, above 0, at most 100 | Omitted | Select the rx. |
| `ry` | number, above 0, at most 100 | Omitted | Select the ry. |
| `points` | string | Omitted | Question score weight. |
| `correct` | `true`, `false` | Omitted | Select the correct. |

## group

Submit related assessment questions together. See the [example](../examples/patterns/assessment-choice.prax).

The results list every question with a link back to it and Correct, Incorrect, I don't know or Not answered. An answered question with no right answer, or with `feedback: never`, shows only its link, and so does an optional question the learner started but didn't finish. The total still counts questions with `feedback: never`. Set `showResultsSummary=false` to leave the results out. When every question is optional, the results appear once all of them are answered.

The subject is an optional group title. Nest assessment blocks, each with its own closer. Text, headings, images, dividers and tables can introduce questions. At least one direct assessment is required. Nested groups and item containers are errors. A pass gate needs automatically checked answers; a oneOf pass group needs one in each selectable question. Passing score also requires checked content.

The pass mark counts whether or not the questions are scored. If any question has `scored=true`, Studio compares the pass mark with the group's score. Otherwise it compares it with the share of right answers, rounded to the nearest whole percentage. "I don't know" counts as not right. Studio leaves out optional questions the learner didn't answer and written answers it can't check. Without a pass mark, the group passes when every checked answer is right. A group submitted before unscored groups used their pass mark keeps its earlier result until the learner submits it again.

A question has no answer when the learner has selected, matched, sorted or rated nothing, has typed nothing but spaces, or has cleared what they entered. An `order` question has no answer until the learner moves a step. Submitting a question with no answer uses no attempt, records no result and reports nothing. A partly answered question can be submitted.

When a learner submits a group with a question unanswered:

- With `requireAll`, Studio marks nothing. It asks for the missing answers, names the questions with no answer and moves focus to the first missing one. This includes optional questions and partly answered ones.
- Without it, Studio marks the answered questions. If a required question has no answer, it asks for it by name and outlines it. Focus stays on the feedback for the answered questions, or moves to the missing question when none was marked. If every question is optional, it lists the ones with no answer, by number and question text, and leaves focus alone.
- In a `oneOf` group, Studio asks for an answer to the chosen question. The learner can still choose another.

Studio doesn't ask for an answer to a question that `visible`, `hide` or a rule has hidden. When the learner submits the group, Studio marks the answers and runs the page's rules:

- If a question is still hidden and has no answer, it stops counting. The results, the score and the pass mark use the other questions. A question the learner cleared with Try again has no answer.
- If the answers reveal a question, it counts, and Studio asks for it if the group needs it.
- A hidden question the learner has already answered counts.
- If every question is hidden, the group gets no result.

Once the group has a result, a question left out this way still doesn't count if it appears later. The learner can answer and submit it, and Studio reports that answer by itself. If the author then changes a question that counted so that the learner's saved answer no longer applies, or adds a required question, the group needs a new result and every visible question counts again. In a `oneOf` group, the learner's chosen question always counts.

A question that uses up its attempts counts as submitted.

[Shared block settings](blocks.md#shared-block-settings) apply.

| Setting | Values | Default | Purpose |
|---|---|---|---|
| `mode` | `all`, `oneOf` | `all` | Select the mode. |
| `passingScore` | number, at least 0, at most 100 | Omitted | Group pass threshold as a percentage. |
| `showResultsSummary` | `true`, `false` | Omitted | Show the group results summary. |
| `requireAll` | `true`, `false` | Omitted | Mark nothing until every question has an answer. |
| `pointsOverride` | number, at least 0 | Omitted | Authored group points override. |
| `deckGate` | `attempt`, `pass` | Omitted | Guided-slide release rule. A pass gate requires an automatically checked answer. |

| Part | Learner text |
|---|---|
| `button:` | Submit or completion button label. |

```prax
# Example

::: group Check
button: Submit answers
::: choice Question
(x) Yes
( ) No
:::
:::
```
