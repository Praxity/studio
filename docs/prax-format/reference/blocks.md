# Block index

Grammar 4 uses explicit blocks and Markdown content. [blocks.json](blocks.json) is generated from the grammar-4 schema. It includes types, settings, parts, body constraints, templates and conversion declarations. Never edit the JSON by hand. Regenerate it from Studio's repository:

```sh
node docs/prax-format/scripts/generate-block-index.mjs
```

| Topic | Reference |
|---|---|
| Content and media | [Content blocks](blocks-content.md) |
| Items and back faces | [Item containers](blocks-containers.md) |
| Questions and groups | [Questions and groups](blocks-assessments.md) |
| Tasks, retrieval sheets, highlight practice, write-distractors, signatures and rules | [Interactive blocks](blocks-interactive.md) |

In blocks.json, `blocks` lists top-level blocks, each container's items are under
its `itemDefinition`, and `childDefinitions` holds other child-only types.
A child definition is permitted only where its parent lists it in `allowedChildren`;
`back` is allowed only in a cards item, at most once.

## Blocks inside other blocks

Studio refuses blocks and text that a block can't publish, with an error at the
line.

- Items of accordion, tabs, sequence, cards, comparison and columns can hold any
  block. So can the back of a card and a float on the page.
- A text, note or quote holds paragraphs, lists, headings, images, code, math,
  tables and dividers. It can also hold a text or float block with the same kind
  of content. Put a checklist, a question or any other block before or after it.
  Images there need alt text or `decorative`, as everywhere, but their other
  settings have no effect. A `table` block there can hold only the table: no
  title, caption or other named part, and no `chart`. Its other settings have no
  effect.
- Checklist, table, stats, dialogue, video, audio and embed hold only the lines
  their sections describe. Put introductory text before the block.
- [Groups](blocks-assessments.md#group) and
  [free-response questions](blocks-assessments.md#free-response) have their own
  rules.

In blocks.json, `allowedBlocks` lists the blocks that a definition can hold. When
`allowedChildren` includes `block` and there is no `allowedBlocks`, any block fits.

Write a part's colon directly after its name: `caption:`, not `caption :`. In a
block that holds no loose text, a space before the colon is an error, because the
line would not be published. Elsewhere it's a warning and the line stays text.

## Shared block settings

These settings apply to blocks, images, headings, dividers, items and back faces when their reference section links here. Page and rule settings are listed separately. Keys are case-sensitive. Boolean keys can stand alone for true. Items and back faces don't take `hide` or `visible`; see [Hide part of a block](#hide-part-of-a-block).

| Setting | Values | Default | Purpose |
|---|---|---|---|
| `width` | `narrow`, `wide`, `full`, `breakout` | Omitted | Outer block width. |
| `name` | name | Omitted | Human logic name. Start with an ASCII letter; continue with letters, digits or hyphens. Case-sensitive. |
| `hide` | `true`, `false` | Omitted | Hide the block initially. |
| `visible` | string | Omitted | Visibility condition. Quote expressions containing spaces. |
| `entrance` | `none`, `fade`, `slide`, `scale` | `none` | Entrance animation. |
| `level` | integer, at least 1, at most 6 | Omitted | Heading level override. |

Hiding a heading hides its section: everything up to the next heading of the same or a higher level, or to the end of the page or slide. Hiding an accordion, tabs, sequence, cards, comparison or columns block hides it with its title, and nothing else. This is true for `hide`, `visible` and rules. A PDF export leaves out what `hide` hides, and stops if the course uses `visible` or rules.

Showing a heading shows its section, except the parts that are hidden themselves: a block or smaller heading with its own `hide`, with a `visible` condition that is false, or hidden by a rule that names it. Such a part appears only when its own condition is true or a rule shows it by name. Leave `hide` off a block that should appear with its heading.

### Hide part of a block

`hide`, `visible` and rules that show, hide, require or jump to a name work on whole blocks, not on one item of an accordion, tabs, sequence, cards, comparison, columns or categorize block, or on a card's back face. Learners would see the item, and Next would ignore a rule that requires it or jumps to it, so an HTML or SCORM export refuses all of these with `item-visibility`. The error gives the line. Put the setting on a block inside the item, or on the whole block. For a rule, name one of those instead.

They don't work on a [float](blocks-content.md#float) either, because Studio publishes its image and text as separate blocks. Use one of these instead:

- Put the setting on the image and on each block inside the float, with loose text and headings in a `text` block. For a question group, put it on each question too.
- Put the float alone under a heading, and put the setting on that heading. The heading must have a higher level than any heading in the float. It also hides what follows the float, up to the next heading of the same or a higher level.

For a rule that shows or hides, name those blocks or that heading. For a rule that jumps, name the image or a block inside the float. If the float is in a note, quote or text block, neither way works, because nothing inside such a block can be hidden or named by itself. Put the setting or the name on the whole note, quote or text block, or move the float out of it.

`item-visibility` stops an HTML, SCORM or PDF export that uses `hide` or `visible` on a float.

A PDF export leaves out an item or back face that has `hide`. It doesn't support `visible` or rules. `praxity inspect` checks a course as a web course, so it refuses `hide` on an item even if you only export a PDF.

## Safe links and media URLs

Button and bookmark links, quote sources, and image, audio and video sources accept relative paths, fragments, and `http:`, `https:`, `mailto:` and `tel:` URLs. Image, audio and video sources also accept raster image `data:` URLs (`data:image/` followed by any type except `svg+xml`). Studio reads the scheme as browsers do, ignoring leading control characters and any tab or line break, and reports every other scheme as an error.

## Shared question settings and parts

These settings and parts apply to choice, match, order, categorize, fill-blank, free-response, rating, matrix and hotspot. A group's settings are listed separately.

| Setting | Values | Default | Purpose |
|---|---|---|---|
| `points` | number, at least 0 | Omitted | Question score weight. |
| `required` | `true`, `false` | Omitted | Require completion. |
| `attempts` | integer, at least 0 | Omitted | Attempt limit. Zero allows unlimited attempts. |
| `shuffle` | `true`, `false` | Omitted | Shuffle response entries or items. |
| `scored` | `true`, `false` | Omitted | Include checked answers in scoring. A choice with no correct option remains ungraded. |
| `feedbackMode` | `retry`, `reveal` | Omitted | Retry keeps answers hidden; reveal can show them. |
| `display` | `standard`, `scenario` | Omitted | Question presentation. |
| `deckGate` | `attempt`, `pass` | Omitted | Guided-slide release rule. A pass gate requires an automatically checked answer. |

| Part | Learner text |
|---|---|
| `correct:` | Feedback after a correct answer. |
| `incorrect:` | Feedback after an incorrect answer. |
| `feedback:` | General question feedback when no result-specific or option feedback applies. |

Text between the question and its answers can hold paragraphs, `$$` math and code fences in choice, match, order, categorize, rating, matrix and hotspot questions. Code keeps its line breaks and long lines wrap; it has no line numbers, colours or Copy button. Choice, match, order and categorize also accept images, and order and rating accept bulleted lists. A fill-blank body and a free-response description have their own rules in their sections.

Question parts precede response entries. See [choice feedback](blocks-assessments.md#choice) for option feedback and precedence. Omitted booleans without a schema default retain the renderer's default; omission does not always mean false.

For choice, an invalid `attempts` setting, including `2.5` or the string `'2'`,
produces the located source diagnostic `choice-invalid-attempts`. Publication,
including native PDF, refuses this source before producing output. Studio still
opens the project and shows this error in place of the preview until the author
fixes the setting. Outside edits retain the last good preview, and invalid
drafts return a refusal. The numeric value `2` remains valid. Other grammar
diagnostics keep their existing admission policy.

After an individual Check, the feedback describes the focused Try again or
Continue action. When a choice question allows several answers, that description
gives each ticked option's name, mark and feedback, then the feedback for the
whole question. Once the feedback reveal finishes, the feedback and focused
action scroll into view using the nearest edge, clear of sticky navigation bars.
Choice feedback beside selected options starts with the first selected option.
If the feedback and action cannot fit together, the focused action takes priority.
The action's focus ring stays fully visible. The scroll is always instant.
