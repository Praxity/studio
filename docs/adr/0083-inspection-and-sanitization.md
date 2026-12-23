# 0083: Inspection and sanitization boundaries

## Status

Accepted. Records existing behavior, except `escapeAttributeBrackets`, which was added later.

## Context

The course preview frame and sanitized learner HTML have different admission rules.

## Decision

### `packages/shared-blocks/src/course-preview-frame.ts`

- `frameEdgeFocus`: The host asks for an edge whenever Tab enters the frame. A stop the browser
  chose for this entry stays. WebKit chooses none when Tab skips links: it focuses the document
  instead.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified. `packages/shared-blocks/src/__tests__/course-preview-frame.test.ts`,
  "focuses a frame edge only when the entry left no element focused", models the recovery rule
  rather than reproducing WebKit keyboard entry.

### `packages/shared-blocks/src/course-preview-diagnostics.ts`

- `PreviewCompileDiagnostic`: Keep author source metadata in this type-only extension of the frame
  transport. Putting it in course-preview-protocol.ts changes the learner runtime's parsed
  declarations and bundled bytes. The protocol's corresponding type-only import must preserve that
  separation.

### `packages/shared-blocks/src/sanitize.ts`

- `freezePolicy`: These policies contain only data. Reject mutable RegExps and callbacks rather than
  freezing them: Object.freeze does not prevent RegExp.compile mutations.

  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

- `MAX_MEMO_ENTRIES and MAX_MEMO_BYTES`: One LRU across all three helpers: at most 256 entries and 4
  MiB of UTF-16 input/output strings. Cache strings only, never DOM nodes or caller-owned objects.

- `usesOwnedPolicies`: The DOMPurify patch exposes persistent policies, including captured setters
  and retained Trusted Types callbacks. Without it, bypass caching. Probing by sanitizing would
  execute caller callbacks extra times.

- `memoized`: External sanitization or clearWindow replaces DOMPurify.removed. Discard old results
  before considering a cache hit.

- `sanitizeHtml`: Sanitize authored HTML before dangerouslySetInnerHTML. Reconstruct generated
  inline icons only after DOMPurify has stripped unsafe markup; disable icon rendering for inert
  JSON. data-tooltip-content remains authored HTML even after the outer attribute survives
  sanitization. The tooltip enhancer must apply its narrower element and attribute allowlist before
  DOM insertion.

- `sanitizeHtml`: Bypass memoization when options are supplied: caller objects may have getters or
  mutate while sanitization runs.

- `sanitizedHtml`: Labels inside controls cannot contain another focus target. Keep tooltip
  definitions as ordinary text, including legacy HTML and prepared caches. Checklist labels are
  the one exception: the links-only mode keeps `<a href>` so authored downloads and references
  work, because HTML does not activate a label for clicks on a link inside it. It strips every
  other control and labelable element.

- `escapeAttributeBrackets`: Tooltip, icon and math matching expects no raw `>` inside a tag, and
  browser versions differ in whether `innerHTML` escapes it. Apply it to every HTML string this
  module reads back from a parsed tree. Split attributes on the space `innerHTML` writes, not on
  `\s`, because a `data-*` name can contain other Unicode spaces.

### `packages/shared-blocks/src/write-distractors-prompt.ts`

- `assertPlain`: Check descriptors before reading: cloning would erase unknown keys and invoke
  getters.

- `admitWriteDistractorsPrompt`: Recognize a prompt before generic visitors can invoke or erase its
  discriminator.

- `admitWriteDistractorsPrompt`: Inspect the inherited discriminator without invoking a getter. An
  unknown accessor is a generic capture refusal, not a distractor-specific diagnosis.

## Sources

The comments and corresponding implementations in the files named above at commit
`bed54f6109aa4ae868c981f53233a5ee9c5afdd7`. These record the existing rationale;
they are not new platform measurements or a new accessibility conformance claim.

## Consequences

Changes to these owners must preserve the stated behavior or replace this record with
the reason for changing it. Comment removal alone does not establish new browser or
assistive-technology evidence.
