# Variables and logic

Start variables in frontmatter. Refer to blocks with their name setting. A rule block has one if part, optional and or or parts, then one or more then parts. Keep and and or in separate rules.

```prax
---
title: Safety check
variables:
  attempts: 0
  learnerName: Learner
---

# Check your equipment

Welcome, {{learnerName}}.

::: choice Which item protects your head? {name=safetyCheck}
(x) Hard hat
( ) Ear protection
:::

::: rule
if: block:safetyCheck.result isNot "correct"
then: disableCompletion because "Submit a correct answer before continuing."
:::
```

Conditions accept is, isNot, >, <, >=, <=, contains, isEmpty, isNotEmpty and isAnyOf. Separate the values after isAnyOf with commas, as in `attempts isAnyOf 1, 2`. Block fields use `block:name.field`. A condition reads blocks on its own page, plus self-checks on any page. A rule with `add` or `subtract` that reads a self-check must be on the self-check's own page; on a later page it doesn't count. To use another question's result on a later page, declare a variable under `variables:` at the top of the lesson, add a rule on the question's page that sets it, then test that variable on the later page. Variable names start with an ASCII letter and continue with letters, digits or hyphens. Names are case-sensitive. Values can be strings, numbers or booleans.

A condition can read these fields:

| Block | Fields |
|---|---|
| Questions: `choice`, `match`, `order`, `categorize`, `fill-blank`, `free-response`, `matrix`, `hotspot` | `isAttempted`, `isCompleted`, `isCorrect`, `passed`, `result`, `score`, `selectedOption` |
| `rating` | `isAttempted`, `isCompleted`, `value` (`ratingScore` is the same number) |
| `checklist` | `isAttempted`, `isCompleted` (`allChecked` is the same), `completedCount`, `selectedOptions` |
| `cards` | `isAttempted`, `isCompleted`, `flippedCount`, `flippedPercentage` |
| `signature` | `isAttempted`, `isCompleted`, `isSigned` and `signed`, all true once the learner has signed |
| `self-check` | `isAttempted` and `isCompleted`, both true once the learner has shown the feedback |

For a question with a right answer, `result` is `"correct"` or `"incorrect"` once the learner submits. It is empty before that and again after Try again. After "I don't know", the result of any question is `"unknown"`. A question with no right answer to check, such as a `free-response`, a `matrix` or a `choice` with no option marked correct, otherwise keeps `result` empty and `isCorrect` false after the learner submits. To hold Next until the learner submits one of these, read `isCompleted`. `isCompleted` is true once the answer is right or has no tries left, or once the learner has submitted a question with no right answer to check. `score` and `passed` change only on scored questions. `selectedOption` isn't empty once the learner has picked an answer to a single-answer `choice`.

A `free-response` with `download` has no Submit button, so learners can't complete it. Conditions can't read it and `require` can't name it. Two kinds work as usual: a question in a `group` that isn't inside another block, and one with `private` that isn't scored.

Other blocks have no fields. For a `group`, read its questions, for example `block:safetyCheck.isCompleted`. Export and `praxity inspect` refuse a condition on a field that its block doesn't have, with `unknown-block-field`, because the rule could never work and could block Next for good.

If a rule with `disableCompletion` reads a block, the block must be on the rule's own page, or be a self-check. Otherwise Next could stay blocked for good, so exporting a whole course and `praxity inspect` refuse the rule: with `unknown-logic-name` when no published block has the name, and with `logic-block-other-page` when the block is on another page. In a rule with `and:`, and in rules with other actions, the same mistake gives a warning. Studio's preview still opens the course.

Declare each variable under `variables:` at the top of a lesson. One declared in any published lesson works in the whole course. The course doesn't keep the value of a variable that no published lesson declares when the learner leaves the page. If they come back, a rule with `disableCompletion` that reads it can block Next for good. Export and `praxity inspect` warn about it with `unknown-logic-name`. They refuse a rule with `disableCompletion` that waits for such a variable when no rule on the same page sets it, because Next would stay blocked for good. An example is `if: ready isNot true`.

Studio checks rules against the pages that learners see. A block on a hidden page, or in a lesson that `course.yaml` doesn't list, never counts. Give each block its own name: when several blocks have the name in a rule, the course uses the first one on the rule's page. Studio refuses a `require` rule with `require-not-completable` when learners can't complete the first one. It refuses a rule with `disableCompletion` and one condition, or conditions joined by `or:`, with `unknown-block-field` when the first one doesn't have the field that a condition reads. It accepts other conditions if any of the blocks fits. Names on an item, a card's back face, a float, the image of a `figure` or `hotspot`, or anything inside a note, quote or text block don't count, because the course publishes no block for them. Practice blocks that keep no result are stricter: a rule can't read or require a name that any of them has.

| Action | Form |
|---|---|
| Show or hide named blocks | show @name, @other; hide @name, @other |
| Require named blocks | require @name, @other |
| Jump | jump @name |
| Set a variable | set attempts = 0 |
| Change a number | add attempts + 1; subtract attempts - 1 |
| Gate forward navigation | disableCompletion because "Complete the check before continuing." |

`show`, `hide` and `require` work only on blocks on the rule's own page. On a block of another page they do nothing, and export and `praxity inspect` warn with `logic-block-other-page`. To act on another page, set a variable in this rule, then test the variable in a rule on the block's page.

`add` and `subtract` run once each time the rule's condition becomes true. While the condition stays true, other answers on the page, Next and reopening the page don't run them again. If the condition turns false and then true again, they run again. For example, with `if: block:safetyCheck.result is "incorrect"` and `then: add attempts + 1`, each wrong answer counts once, because Try again clears the result. The other actions apply for as long as the condition is true.

A card set named in `require` holds Next until the learner has turned every card that has a back, in any layout. A set with no backs never holds Next.

`require` accepts blocks that learners can complete: a question or rating, a group of questions, a self-check, a checklist, a signature or a card set. It also accepts a block that contains one of these, such as an accordion with a checklist in it. Next is held until every self-check in that block is done or, if it has none, until one of its activities is done. A question holds Next until the learner has submitted a right answer or has no tries left. A question group follows the same rule: the learner has to submit it, and every question it needs must be right or have no tries left. If a rule hides a question that the learner answered wrong, the group no longer waits for it while it is hidden. A question with no right answer to check, such as a free response, is done once it is submitted. After editing a private free response, the learner has to submit it again. A group inside another block, such as an accordion, tabs or columns, has no submit button for the whole group, so a rule on the same page can't require it. Require each of its questions instead, or move the group out of the block. A rule can't require a `float` either, because Next can't wait for one. Require each activity in it instead. While rules hide every activity in the block, it doesn't hold Next. When a rule shows one again, it does. Learners can't complete a note, a heading or an accordion that holds only text, so a rule that required one could block Next for good. Export and `praxity inspect` refuse these rules with `require-not-completable`, whatever their condition. The message gives the block's name and line, or the rule's line when the block is a float or a question group inside another block. When learners could complete a later block with the same name, it gives the line of each block on the page that counts for the name. A card set inside another block counts only if one of its cards has a back.

To calculate a total from the current answers instead, put a rule that sets the variable above the rules that add to it. Each time `set` runs, the `add` and `subtract` rules below it whose conditions are true apply again to the new value.

While its rule is true, `jump @name` makes Next open the page that holds the block or heading with that name. The target can be in another lesson of the exported course, but it must be on a different page from the rule, and that page must be published. Otherwise Next opens the following page. A rule can't jump to [one item, a back face or a float](blocks.md#hide-part-of-a-block); name a block inside it.

The optional because clause is a JSON double-quoted string. Escape quotes, backslashes and control characters with JSON escapes. The reason explains the unavailable Continue control. Without a reason, a localized fallback cannot describe your prerequisite.

Conditional visibility uses braces, as in `::: note Hint {visible="attempts >= 3"}`. Put learner text in the body. Use hide for initially hidden content shown by rules. A heading is shown or hidden with its section, as [Shared block settings](blocks.md#shared-block-settings) explains. All of these work on whole blocks only, not on [one item or back face](blocks.md#hide-part-of-a-block).

In a course with a pass mark, make sure every learner can answer the questions it needs. If a learner finishes while a rule hides one they haven't answered, the LMS gets no pass or fail. Export and `praxity inspect` [warn about such a rule](../cli.md#export-settings).

Course validation checks referenced variables, block names and fields. Unknown actions fail visibly. Export and `praxity inspect` still succeed, with a warning, when a rule names a block that isn't published, a rule or text uses a variable that isn't declared, a jump finds no other page to open, a rule shows, hides or requires a block on another page, or a condition reads a block on another page, unless the rule has `disableCompletion` and could block Next. Use the [Continue gate pattern](../examples/patterns/continue-gate.prax) and [scenario feedback pattern](../examples/patterns/scenario-feedback.prax) for complete examples. Guided module decks and static PDF workbooks refuse unsupported dynamic logic.
