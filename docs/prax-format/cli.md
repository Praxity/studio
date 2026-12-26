# Praxity Studio CLI

The headless CLI validates and exports grammar-4 projects. Use the bundled launcher or the standalone Node package. See [document structure](reference/document-structure.md) for lesson syntax.

Commands that need durable writes refuse before accessing project files when Node's `--permission` model is enabled, with code `EPERMISSIONMODEL`. Node blocks the file synchronization needed for safe saves even with filesystem write grants. Run durable writers, including `init`, `identity`, `edit` and `studio`, without `--permission`. The same conservative guard also refuses durable writers under `--permission-audit`, although Node permits synchronization in that diagnostic mode; run them without either flag. Read-only commands such as `inspect`, `comments list`, `narration status` and `recovery list` remain supported with read grants. Export also remains supported with read grants for its input and assets, write grants for its output, and `--allow-child-process` for PDF's Typst process. On Node 26, export under `--permission` also needs `--allow-net` when the course uses remote assets or a remote brand logo. Node 24.22.1 does not have the `--allow-net` flag. Export leaves course identity unchanged and uses atomic output replacement without the durable-write protocol. Ordinary unrestricted launches retain their existing durability guarantees.

When RUBATO_TOOLS_DIR is set, run `"$RUBATO_TOOLS_DIR/bin/praxity"` and `"$RUBATO_TOOLS_DIR/bin/typst"` instead of bare commands.

## Command

```sh
praxity init [<course-dir>] [--lang en|fr]
```

`init` defaults to the current directory. When the course folder is the folder
opened in VS Code, it hides `.praxity` and
`.praxity-write-*` recovery copies in VS Code through `files.exclude` and
`search.exclude` in `.vscode/settings.json`. It inserts only missing entries,
preserving comments, other settings and existing values. An explicit `false`
stays `false`, including matching patterns such as `**/.praxity` or
`**/.praxity/**`, with a notice naming the entry. Empty settings files are
accepted. Invalid or ambiguous settings refuse without changing them.
A matching `false` in either exclusion section prevents new hide entries for
that target in both sections.

To show these files again, set the matching entry to `false` or remove it from
`.vscode/settings.json`. Init preserves matching `false` patterns on reruns.
Init cannot read User settings reliably and never changes them. VS Code merges
object settings by key, and a workspace value takes precedence for the same key.
To let a User-level `false` take effect, set the workspace entry to `false` or
remove it. A different matching `true` pattern can still hide the same path.

`.praxity/` stays versioned in Git because it holds block identities. Inside a
Git work tree, `init` adds only `.praxity-write-*/` recovery directories and
`.praxity-transaction.json` to the course-scoped `info/exclude` rules, including
the shared metadata directory for linked worktrees. The summary reports editor
hiding or retained author choices for each target, and whether Git exclusions
changed, were already present, or were skipped outside Git. It never creates or
edits `.gitignore`, initializes identity, or removes recovery copies. Rerunning
leaves configured files unchanged. Read-only settings or Git exclusions refuse
with a nonzero exit and a message naming the file, without replacing it or
changing its permissions. Each file is written atomically. If a later write
fails, init reports any settings update that already completed.

Use `git status --ignored` to list recovery copies excluded by Git, or
`praxity recovery list <course-dir>` to find retained copies without the editor.

## Initialize content identity

Studio preserves saved identity when opening changed source would retire IDs.
Read previews the current source without saving those IDs. Run
`praxity identity init <course>` to inspect identity refusals. If the course has
never been published, `--rederive --confirm-unpublished` explicitly accepts
re-derivation. For published courses, preserve the existing IDs and resolve the
reported changes before writing identity. Browser preview has no identity
confirmation form or source-write API. Source edits use `praxity edit`, including
`--rendered`; its revision and identity guards remain in force.

```sh
praxity identity init <course> [--rederive --confirm-unpublished] [--lang en|fr]
```

After writing a course by hand, run this command before exporting it. The folder
must contain `course.yaml`. The command resolves the complete lesson inventory
and records page and block identities in `.praxity/identity/` through the project
transaction. It preserves source bytes. Rerunning with current identity changes
no files and reports that identity is already current. Source errors refuse
initialization and name the lesson file and one-based line.

After adding blocks by hand, run plain `identity init` again. When the identity
resolver matches every saved block, it keeps their IDs and records fresh IDs for
the additions. This works for additions at the end or in the middle of a page.
Ambiguous duplicates refuse. Change or remove the extra copy, then run
`praxity identity init <course>`. The copy with unchanged text keeps the original
durable ID, including when pending identity was previously saved. Provisional
IDs discarded while settling a duplicate never count as learner-record retirements.
If several saved blocks had identical text and fewer copies remain, restore the
removed copy anywhere in the course, then initialize again. Only a course that
has never been published can instead use `--rederive --confirm-unpublished`,
giving those blocks new IDs.
When a duplicate accompanies other unmatched edits, make the duplicated text
unique, then rerun. The remaining edits require `--rederive --confirm-unpublished`
only if the course has never been published.

### Insert, reorder or remove lessons

Leave the file names alone and change the `lessons` list in `course.yaml`. The
list sets the order, so a new lesson can go anywhere in it under any unused file
name. Then run `praxity identity init <course>` before you edit other lessons. The
existing lessons keep their IDs. If you delete a page or question from another
lesson in the same step, a new lesson with the same question can take its ID. If
the new lesson is a copy, follow [Copy or move content](#copy-or-move-content).

To remove a lesson from a published course, take it off the list and keep its
file. Exports leave it out, and its saved IDs don't change. If you delete the file,
`identity init` refuses, because the lesson's IDs would be retired.

### Change titles, wording and questions

Change a page title with `praxity edit setPageTitle`. The page and its title keep
their IDs. Each command changes one title:

```sh
praxity edit my-course setPageTitle --at week-4.prax#3 --arg 'title=Quick recall from week 3'
```

`praxity inspect my-course --blocks` lists each page with its address, such as
`week-4.prax#3`, its title as the `label` and its line in the file as `startLine`.
Addresses change when you delete or move something, so list them again after that.
When you renumber a course, run one command for each page title that has a number.
You don't need `identity init` between them. Put a title that is only a number, or `true` or `false`, in double
quotes: `--arg 'title="2027"'`. For a title with an apostrophe, use
`--arg "title=What's next"`.

If you changed titles or other saved content in the files, `identity init` and
export often refuse. First put the old titles and text back, and put moved or removed
content back in its old place. `praxity edit` usually refuses until you do. Then make each
change with `praxity edit`:

- `setPageTitle` for a page title;
- `setText` for wording, with `--arg field=text` and `--arg 'text=<new text>'`. Use
  `field=subject` for a question and `field=value` for a `nav:` label;
- `deleteBlocks` to remove a block, an answer option or a `nav:` label;
- `movePage` to move a page, with `--arg direction=up` or `--arg direction=down`;
- `deletePage` to remove a page.

No command changes page settings such as `{hideTitle}`.

For a question, use `setText` if it is still the same question. It keeps the ID,
and a returning learner's old answer can still show, except in multiple choice.
Use `replaceBlock` if it is a new question. It gets a new ID.

### Copy or move content

To copy a lesson or page safely, change the copy first and leave the original
alone. Run `praxity identity init <course>`. Then change the original with
`praxity edit`. The original keeps its saved IDs, so the copy can't take learners'
answers.

`identity init`, export and `praxity edit` refuse when a saved page or block now
appears in another place, and something new or changed of the same type is where
it used to be. Praxity can't tell a copy from a move, and a wrong guess would put
learners' answers on the wrong question. The `identity init` and export messages
name both places. These edits are refused when made in one go:

- copying a question, image, note or other block to another page, and changing
  the original;
- copying a page to another lesson, and changing the original's title;
- copying a lesson, changing the copy, and changing a question or page title in
  the original;
- moving a question, image, note or other block to another page, and putting a
  new one of the same type on the old page;
- moving a page to another lesson, and writing a new page in the old lesson;
- moving an accordion item, answer option or list item to another container, even
  on the same page, and putting a new one in its place;
- rewording an answer option such as "Yes", and writing a new question elsewhere
  with the old wording as an option;
- swapping two lesson files, or inserting a lesson and renumbering the files
  after it;
- moving half or more of a lesson's pages and blocks into a new lesson file;
- copying a lesson, leaving the copy as it is, and adding text to the original;
- giving two lessons with the same pages new front matter titles or settings;
- exchanging pages between two short lessons, or moving half or more of a lesson
  to one that also lost or changed saved text.

Renaming a lesson file without changing anything in it is safe when the new name
is free and no other lesson has exactly the same content. Renaming it and editing
it in the same step is refused, with a message that doesn't name the two files.

If you copied the text:

1. Take the copy out and run `praxity identity init <course>`. If it refuses,
   undo your change to the original and redo it with `praxity edit`: `setText`
   for wording, `editSource` on an answer option to add its feedback, and
   `deleteBlocks` to remove an option.
2. Put the copy back and run `praxity identity init <course>` again.

If you moved the text:

1. Take out the new text that is now in its old place, and run
   `praxity identity init <course>`.
2. Put the new text back and run `praxity identity init <course>` again.

If you moved pages into a new lesson file:

1. Put the pages back, give the new file one new page of its own, and run
   `praxity identity init <course>`.
2. Move the pages into the new file and run `praxity identity init <course>`
   again. If you don't need the page you added in step 1, remove it with
   `praxity edit deletePage`.

For anything else, undo your changes, make them again one at a time, and run
`praxity identity init <course>` after each one. For example, move one page at a
time, or change the front matter of one lesson at a time.

If you renamed or renumbered lesson files, follow these steps, and keep the
`lessons` list in `course.yaml` in line with the file names. Added text can stay:

1. Take new lessons out of the folder, give each file its old name back, and put
   back any saved text, page title, `nav:` label or page setting you changed. Run
   `praxity identity init <course>`.
2. Rename one file at a time, last file first, and run
   `praxity identity init <course>` after each rename. If a name is already taken,
   for example when you swap two lessons, use a temporary name first.
3. Change the page titles with `praxity edit setPageTitle`.
4. Put the new lessons back and run `praxity identity init <course>`.

If a step still refuses, undo your change to the saved text and make it with
`praxity edit`, as described above.

In these cases Praxity does not refuse, and the copy silently takes the saved IDs:

- You copy a lesson and change the copy. Then, in the original, you remove the
  note or other container around a question, or delete the page heading above it.
  The question's ID, and learners' answers to it, go to the copy.
- You duplicate a page inside a lesson and give the first one a new title. The
  page and its questions pass their IDs to the duplicate.
- You copy a paragraph and heavily reword the original. The copy takes the ID,
  with its review comments and narration.
- You delete the original, or change it to another type of block. The copy looks
  like a move and takes the ID.

The safe order above avoids all four. A course where a copy already took a saved
ID can't be detected.

Adding items inside a container, such as an accordion item, choice option or
list entry, currently counts as a rewrite and can require re-derivation.

If a rewrite leaves existing blocks unmatched, or blocks have been removed,
the author of a course that has **never been published** can run:

```sh
praxity identity init <course> --rederive --confirm-unpublished
```

Re-deriving gives blocks new IDs. Learner records from any earlier published
version will not map to the new blocks. Without `--confirm-unpublished`, the
command refuses with that warning. Studio has no publication record; the flag
is the author's assertion that the course has never been published.
Before writing, the standalone CLI prints the warning and every block receiving
a fresh ID, plus every ID being retired, by lesson file, page and readable label.
Removed blocks retire their IDs; learner records for them stop mapping. A
deletion alone uses this warning without claiming that blocks receive new IDs.
The success JSON lists new blocks in `added[]` with `{file, page, line, label, id}`,
and retired identities in `retired[]` with the same fields plus `kind` and saved
`span: {start, end}` offsets. A retired line is exact only when the saved source
hash matches the current source; otherwise `line` is `null` and the notice
shows "unknown". Schema 1 snapshots do not retain the original source or lines.
Matched IDs remain unchanged; stale records are retired through the identity
transaction. Repeating the command with current identity writes nothing,
returns `added: []` and `retired: []` and says no blocks receive new IDs.
Invalid source takes precedence over duplicate and rederive advice, in both init
and export. Export names the source file and line without listing added blocks.
Missing or corrupt established identity requires
recovery; re-deriving cannot bypass that check.

For an external duplicate of a block with an existing ID, keep one copy's text
unchanged and remove or reword the extra copy, then run initialization again.
The unchanged text keeps the original ID, including after saving the
pending duplicate. If several identical copies already had durable IDs, reducing
their count remains ambiguous. Restore the missing copies to their saved count,
then run initialization again. Those block and part IDs bind in saved source order
even if other siblings were temporarily added, edited or reordered and later
restored while the copies were missing. Restoring the exact original source
resolves those copies on the first initialization. Identical blocks also keep
their IDs when moved between pages, containers or lessons, provided their total
copy count across the course stays the same. Missing copies can be restored at
the destination. Existing owners keep as many of their saved IDs as possible;
remaining copies bind by saved file and source order. A moved container keeps its
children's IDs under it. Parts bind under their matched owner. Pages and lessons
are excluded from this copy-count rule. Same-titled pages moved between lessons
cannot yet keep their saved IDs. Move the page back, then run
`praxity identity init path/to/course` to keep those IDs. Only if the course has
never been published, use
`praxity identity init path/to/course --rederive --confirm-unpublished`
to give those pages new IDs. Same-titled pages within one
lesson can also remain ambiguous because a title does not prove that their content
is identical.

Identity readers accept the optional per-node `canonicalVersion: 2` extension to
schema-1 snapshots. Missing versions remain legacy; unknown versions refuse.
Initialization still writes legacy descriptors by default. Older readers reject
the new field. This build parses the extension but refuses admission and matching
of version-2 records, without allocation or writes, until a
version-aware matcher is available.
Initialization reports `identity_init_failed`; the underlying store refusal is
`EIDENTITY` with cause `EIDENTITY_CANONICAL_VERSION`.

Stdout is JSON with `ok` and, on success, `changed`. Failures have an `error`
with `code` and localized `message`. Exit status is `0` for success, `1` for a
source, identity or filesystem failure, and `2` for invalid arguments. Messages
use English by default, or French with `--lang fr`.

If a committed initialization cannot finish journal cleanup, success JSON also
contains `cleanupError` with the cleanup failure. Exit status stays `0`: identity
was recorded. Keep the course folder and its recovery files, then reopen it in
Studio or run `praxity recovery run <course>` to finish recovery.

## Export a course

HTML and SCORM exports mark every new-tab link with a decorative external-link
icon and a visually hidden warning in the course language. This includes glossary
popovers, resource links and media fallbacks. Inline Markdown links have no
new-tab option; use a `button` block with `{newTab}`.

```sh
praxity export <project-dir> \
  --format html|scorm-1.2|scorm-2004|runtime|pdf \
  --output <file-path> \
  [--paper-size a4|letter] \
  [--include-answer-sheet] \
  [--allow-critical-a11y-issues]
```

The command exports the complete course in the order defined by `course.yaml`. It
does not export single lessons.

CLI export holds a strict read admission and never persists source or identity.
For unrecorded additions, the refusal names `praxity identity init <course>` and
lists the new blocks by lesson file, page and line. When existing blocks cannot
be matched, it names `identity init --rederive` and the unpublished-course
confirmation instead. Run the appropriate command explicitly, resolve any
reported errors, then export again.
Ambiguous duplicates alone get the same change-or-remove-the-copy route as initialization.
Duplicates combined with other unmatched edits require unique text first, then
the unpublished-course re-derivation route.

`--format` and `--output` are required. The output is the exact filename, and its
parent directory must already exist. HTML, SCORM and `runtime` formats produce a
ZIP, so the filename must end in `.zip`. The `pdf` format produces a single file ending in
`.pdf`. The command replaces an existing file only after the new one has been
built, so a failed export leaves the old file in place.

The `runtime` format is for a host that signs learners in and serves the course
itself. Its ZIP holds two things:

- `site/` is the HTML export, with pages that load the `runtime` host script. It
  names no server, customer or secret. When a learner checks a choice question
  or a highlight, the page sends the answer to `/api/course-events` on the address it
  came from, as described below. Private choices and the text of
  written answers are never sent. For a written answer, the page sends only that one was written.
  Like every HTML export, its pages contain the answers they check.
- `course.json` holds the answer key. Keep it private: the host reads it when the
  course is installed and must never serve it.

`course.json` has `format` (1), `courseId`, `version` (a SHA-256 of the files in
`site/`, taken before the version is written into the pages, so two different sites
never share one), `title` and `lessons`. Each lesson has `id`, `title`, `language`, `pageIds` and `questions`. Each question has:

| Field | Value |
|---|---|
| `id` | The block's recorded ID. |
| `pattern` | `choice`, `highlight`, `self-check` or `write-distractors`. |
| `wording` | The question as plain text, including any description, code or math source under it. A highlight without a `question:` uses its title. |
| `multiple` | Whether the learner can select more than one option. |
| `limit` | Only on a highlight that allows several marks but fewer than it has key passages: the most a learner can mark. The answer is right when they use every mark and each one is on a key passage. |
| `dontKnow` | Whether the question offers "I don't know". |
| `options` | Each option's `id`, plain-text `label` and `correct`. A highlight's options are its passages. Self-check and write-distractors have none. |

`correct` is `null` when a choice has no right answer. Private choices, retrieval
sheets and every other question type are left out. The IDs match the ones a page
saves with the learner's answer. A `runtime` export stops if two questions share an ID or if
an ID has characters other than letters, digits, `-` and `_` or is longer than 128. It also stops if a question has more than 256 options or passages.

The host names the learner in the `<head>` of every page it serves:

```html
<meta name="praxity-learner" content="<learner>" data-signed-in-for="<milliseconds>">
```

`content` is an opaque name that differs for each learner. `data-signed-in-for` is
the time left on the learner's sign-in when the host served the page. The page saves
progress and answers in the browser under that name, so two people who share a
computer each find their own. Serve these pages with `Cache-Control: no-store`.
A page without the tag saves on the device like an HTML export and sends nothing.

Every page also links to `/start?to=<the page's address>` as "Your answers and sign-out"
("Vos réponses et déconnexion" on a French page). The link is at the end of the course
menu, or at the end of the page when the course's settings leave out the menu. The host
must serve that address. It is where learners find what the course records, their own
answers and sign-out. On guided slides, the address includes the learner's slide, for
example `/start?to=%2Flesson.html%23slide-2`. Other formats don't have the link.

Each checked choice question or highlight, and each written answer the learner compares, is one `POST /api/course-events` with the learner's name
in a `Praxity-Learner` header and a JSON body:

| Field | Value |
|---|---|
| `attemptId` | A UUID that stays the same when the page sends the answer again. |
| `kind` | `choice-attempt`, or `written-answer-exists` for a self-check or write the wrong options. |
| `contentVersion` | The `version` in `course.json`. |
| `questionId` | The question's `id`. |
| `selectedOptionIds` | The `id` values of the selected options or marked passages. Empty for "I don't know". |
| `response` | `selected` or `dont-know`. |
| `try` | 1 for the learner's first answer to the question, 2 for the next. It returns to 1 after the learner restarts the question. Always 1 for a highlight, which shows its answers on the first Check. |
| `age` | Milliseconds since the learner checked the answer. The page works it out again each time it sends. |

A `written-answer-exists` event has only `attemptId`, `kind`, `contentVersion`, `questionId`
and `age`. The page sends it when the learner chooses "Show feedback" in a self-check or
"Check my answer" in write the wrong options, with an answer in the box. The answer's text, the
learner's rating of it and the wrong options they write stay in the browser. The page
sends the event again if the learner checks another answer or comes back and checks the
same one. No reply opens a sign-in message for this event, because those messages are about
answers sent to the host.

The page also reports each lesson to the same address, once in each browser tab. The
body has `attemptId`, `contentVersion`, `age`, the lesson's `id` as `lessonId`, and
one of these as `kind`:

- `lesson-opened` when the learner first opens a page in the lesson.
- `lesson-finished` when they go on from the lesson's last page with Next, a swipe or an
  arrow key, or select Finish in Guided slides. Opening the last page doesn't count, and
  neither does leaving it by the course menu, a link in the page or the browser's Back
  and Forward.

These lessons are never reported as finished, even for a learner who read all of them:

- The last lesson of a course with pages, because its last page has no Next. In a course
  with an English half and a French half, the same is true of the last English lesson
  for a learner who reads only English.
- A lesson whose rules take the learner past its last page.
- Every lesson of a course with pages whose settings hide Next, unless the learner uses an
  arrow key or a swipe.

A learner who comes back later is reported again, so the host should use the earliest
of each. This way a host that doesn't store reports until the learner agrees gets the
lesson once they have. No reply opens a sign-in message for these events either.

The host identifies the learner from its own sign-in and works out right or wrong from
`course.json`. It returns 401 when nobody is signed in, and 412 when the
`Praxity-Learner` header is missing or names anyone but the signed-in learner.

The page keeps each answer in the browser until the host replies, so an answer that
couldn't be sent goes out from the next page the same learner opens on that device.
While a page is open it tries again after 30 seconds, then waits longer each time, up to
10 minutes. It also tries when the connection returns, when the learner comes back to
the tab and when another answer gets through. What a reply does:

| Status | What the page does |
|---|---|
| No reply, 429 or 5xx | Keeps the answer and sends it again. |
| 401 once the sign-in time has run out | Keeps the answer and asks the learner to sign in again with the same email address. For a written answer or a lesson, it keeps the event and asks nothing. |
| 401 before then, or 412 | Drops the answer just given, tells the learner it wasn't saved, and accepts nothing more until the page is opened again. For a written answer or a lesson, it drops the event and the learner sees no message. The next page reports the lesson as opened again, but a dropped `lesson-finished` is sent again only if the learner finishes the lesson again. Earlier waiting answers stay for the learner who gave them. |
| Any other status | Removes the answer. |

When a different learner opens the course in the same browser, pages left open by the
first learner load again, so the server can name the new learner in them.

For HTML and `runtime` exports, set [`courseHomeUrl` in course.yaml](reference/course-manifest.md#lesson-order-and-navigation)
to choose where the glossary's "Back to the course" link and the Pages and Guided
"Back to course" actions go.
It accepts a relative URL or an absolute HTTPS URL and defaults to `index.html`.
Other export formats keep their existing navigation. Invalid values prevent the
course from loading in Studio and in CLI commands, including non-HTML exports.
Correct the field in `course.yaml` or remove it to load the course again.

Next and Previous move focus to the destination's first visible heading without
drawing a ring around it. Keyboard focus rings remain visible on interactive
controls and keyboard-scrollable main content.

In HTML and SCORM courses, an individual Check brings the revealed feedback and
its focused action into view after the reveal finishes. The scroll is always
instant. Scroll destinations stay clear of sticky navigation bars. Sidebar
collapse and expand icons retain their full contrast at rest.

## Open Studio

```sh
praxity studio <course> [--review] [--port <n>] [--no-open]
```

Studio prints its ready URL and serves the learner page in Read mode. `--no-open`
prints the URL without opening a browser. `--port` accepts a loopback port from
1 to 65535. An explicit `--port` always wins; a busy `--port` refuses startup.

When a lesson has an error, the ready URL first shows a page that lists every error by lesson and
line, in the course's language, with the same text as `praxity inspect`. Accessibility problems that
stop the export aren't on this page. `praxity inspect` lists them as warnings.
"Check again" reads the lessons again, and opens the course once nothing is left to fix. "Open the
preview anyway" opens the course with its errors. That link is left out when Studio can't build the
course. An open course page never changes to the error page, even when it is reloaded.

Without `--port`, Studio derives a Studio port in 28000–28999 from the canonical
course directory, using the first four SHA-256 bytes as an unsigned big-endian
integer, modulo 1000, plus 28000. Windows paths are lowercased before hashing.
The separate learner listener prefers that port plus 1000, in 29000–29999.
Both origins stay stable across restarts at the same course path, without running
`praxity init` or writing port metadata. Moving the course changes its default.
Different paths can hash to the same ports. These ranges avoid Rubato's reserved
41700–41999 ports and their learner offsets. If the default Studio port
cannot bind, including when busy or reserved by the OS, Studio uses an OS-assigned
Studio port and prints a localized notice on stderr. Its learner preference stays
unchanged.

These default ranges sit below Linux's default ephemeral range, 32768–60999, so
automatic port assignments for other programs don't take a course's preferred
ports. See the kernel's
[`ip_local_port_range` documentation](https://docs.kernel.org/networking/ip-sysctl.html#ip-variables).
Earlier versions used ports 17000 higher for courses opened without `--port`.
Unsent comment drafts from then stay in the browser at the old address. To reach
them, start Studio once with `--review --port` and the course's default Studio
port (28000–28999) plus 17000.

With `--review --port N`, the separate learner listener prefers `N + 1000`, so
browser-local comment drafts survive a restart on the same browser origin. If
that learner port is out of range or any bind attempt fails, Studio uses an
OS-assigned learner port. The CLI prints an EN/FR notice on stderr. The collapsed
review toggle and composer warn that earlier drafts may be unavailable and new
drafts may not survive a restart.
The same learner fallback and draft notices apply to the default learner port.
Published comments remain in the course's review store on either port. Explicit
Studio ports never fall back.
For compatibility with earlier explicit-port launches, `--port N` without
`--review` keeps an OS-assigned learner port. Persistent comment drafts need a
stable learner origin only in review mode.
Stop Studio with Ctrl+C.

`--review` requires a regular `course.yaml` file before opening review storage.
It enables local review comments for this process and creates private
storage on first use and keeps the same review ID across restarts. Each process
mints a fresh comments-only capability in memory. Corrupt, newer-schema or unsafe
review storage refuses startup with the storage error code. Missing
shipped review assets also refuse startup. Duplicate flags refuse.
With `--review`, unsent comment drafts stay in this browser across reloads and
restarts while the learner origin stays the same. An edit made a moment before
reloading can be lost, especially while another tab is editing comments on the
same page; text already saved is kept.

Drafts persist in browser storage for the stable `http://127.0.0.1:<learner-port>`
origin. Pages at the [same origin share that storage](https://html.spec.whatwg.org/multipage/webstorage.html#the-localstorage-attribute).
Another local program can bind that port while Studio is stopped. Reopening a
saved tab or bookmark could then expose drafts to that program. Start Studio and
use its newly printed ready URL.

When the course is inside a linked Git worktree, `--review` prints a localized
stderr warning. Comments are stored inside that worktree and are deleted with it
by `git worktree remove` or `git clean -fdX`. The warning does not prevent startup.
Missing Git does not emit this warning.

Each review permits up to 1,000 threads; that cap limits creating threads, not
replies to existing threads. The 100,000-receipt mutation cap does not apply to
author replies or resolves. The 4 MiB state limit remains hard, with 512 KiB
reserved for author writes. Writes that would exceed an applicable limit refuse
with `limit_reached` without saving changes. There is no archive command in this
version.

The Read document carries captured page context and loads the shipped review
assets. Without `--review`, Studio behaves as before. Local feedback and its
capability never enter ordinary HTML or SCORM exports. `--lang fr` selects French
CLI notices. The same option selects CLI refusal messages and Studio HTTP error
messages; error codes stay unchanged.

## Edit source nodes

```sh
praxity inspect <course> --blocks
praxity inspect <course> --blocks --eligibility --json
praxity edit <course> setProperty --at lesson.prax#1.1 --arg name=tone --arg value=warning --json
praxity edit <course> moveBlocks --line lesson.prax:3-5 --arg direction=down --dry-run
praxity edit <course> setText --page Safety --block 1 --arg field=subject --arg text=Exit
praxity edit <course> setProperty --page lesson-03.prax:2 --block 1 --arg name=tone --arg value=warning
```

`inspect --blocks [--eligibility] [--lang en|fr]` prints schema-1 JSON with `transientIdentity` and `blocks`.
Each source node has `address`, `file`, `nodeId`, node `revision`, `fileRevision`,
`type`, `kind`, `label`, page name and slug, one-based `pageNumber` and `blockNumber`,
inclusive `startLine` and `endLine`, exact `source`, and `settings`.
`slug` is the live HTML export filename without `.html`, derived from the current
page title by the same formatter as export. Collisions are resolved across visible
pages in manifest lesson order, including reserved utility filenames. Hidden pages
and pages in unlisted lessons have `slug: null` because course export omits them.
`identitySlug` retains the identity store's allocated page slug, which survives
heading edits and changes only through an explicit identity slug rename. It is
separate from the export filename. Two pages can share one `identitySlug` after a
Git merge, or when a page is added again after its first version was discarded. This field is an additive schema-1 extension;
consumers should tolerate added fields. Page selectors match current titles,
export slugs, page numbers and identity slugs together, with no precedence.
If these identify different pages, selection refuses without writes.
`file` identifies the lesson. `--eligibility` adds `operations`, the eligible
single-node operations from registry probes. These probes plan edits against the
course and can be expensive on large courses. The default omits `operations`
and skips the probes. Schema settings remain available in both modes.
Settings include the grammar declaration's
type, values, bounds, default and helper where present, plus the current lexical
`value` or null. Inspection never initializes identity or changes files.

Addresses use a lesson-relative file path, `#`, and one-based tree child indexes.
`lesson.prax#1.2` names the second child of the first root child. With frontmatter,
the first page is the second root child, so that block is `lesson.prax#2.2`.
Additional indexes address nested items and blocks. Addresses and lines describe
the inspected revision. Persisted UUIDs continue to identify a node after a move. IDs allocated
by read-only reconciliation are provisional until an operation persists identity.

Supply exactly one selector: `--at <address|uuid>`, `--line <file:line[-end]>`,
`--page <title|slug|number|file:page> --block <number>`, or `--find <literal-text>`.
Use `--page lesson-03.prax:2` to select page 2 in that lesson. The lesson path
is relative to the course root and must match an admitted `.prax` lesson exactly,
including case and spacing. Absolute paths, traversal, backslashes and colons in
lesson paths are refused. Course admission refuses lesson symlinks, including links
escaping the course. The page number after `:`
must be a positive whole number. Bare page numbers still work when unique, including
in a one-lesson course. A unique identity slug or live export slug also works.
If several pages match across any selector forms, the refusal lists each
`<lesson file>:<page>` selector and page title, before checking the block number.
The JSON refusal includes the same choices in `candidates[]`, each with `selector`
and `title`. Reuse a returned selector with `--page`; no block inspection is needed.
Unknown lesson files and page numbers return `orphaned` with a specific message.
A selector ending in `:<number>` that matches no page title or slug reports the
unknown lesson, even when its filename has a wrong extension, trailing slash or space.
Page numbers follow the grammar reader's pages within each lesson, excluding
frontmatter and including pages with `{hideTitle}`. Block numbers count a page's
direct source children represented in the grammar page model, excluding `nav:`,
generated title headings and frontmatter declarations. A source child projected
into several renderer blocks still counts once. Inspection prints these same
numbers; `blockNumber` is null for pages, metadata parts and nested children.
A line range uses one-based whole-file lines and resolves to the deepest node
containing the entire range, including a copied reference for an agent. Literal
find excludes pages and must match exactly one node. Repeated page names or find
matches refuse; use a qualified address. A new course can edit a unique fingerprint
without first writing identity. Ambiguous provisional fingerprints refuse.

Repeat `--arg k=v` for operation arguments from the [operation reference](reference/operations.md).
Values that parse as JSON retain their JSON types. Other values are strings.
To supply a literal string such as `true`, pass a JSON-quoted string. Duplicate
argument names and selector combinations refuse. This slice supports one existing
source node per invocation. Single-node eligibility is probed through the registry;
operations requiring insertion points, inline guards or several nodes are
unavailable. `--batch` refuses the whole invocation before
applying any member. Atomic batch support needs a service adapter.

For annotations, `praxity inspect <course> --text-fields --json` returns only
the schema, transient identity status, whole-file revisions in `files[]`, and
`textFields[]`. It skips the per-block operation eligibility probes.
`praxity inspect <course> --blocks --json` also skips the probes and returns
`textFields[]` from the rendered-field binding owner. Each entry has the rendered `nodeId`,
lesson `file`, `field`, source `ownerId`, source `kind`, current raw inline `text`,
character `range`, whole-file `fileRevision`, and a part `name` where applicable.
Authored assessment feedback also carries optional presentation data in `feedback`:
sanitized learner `html`, and placement by option ID or question block ID and result.
Every option's nonempty feedback is admitted. Shared result bindings keep their
separate rendered IDs, with presentation on exactly one binding per source owner.
Promoted option feedback uses the learner's paragraph-wrapped HTML. Strict export
accepts identity stores written before the author-only `option-feedback` records
existed, without writing an upgrade. Learner-data IDs, including caption locators,
must still be persisted.
Only admitted fields with exactly one authored owner appear. Generated page titles
have their own rendered ID and can appear here without an entry in `blocks[]`.
Use `--blocks --eligibility` when you need operation eligibility. `--eligibility`
is refused with `--text-fields`.

Join an annotation by exact rendered `nodeId` and lesson `file`, requiring exactly
one match. Use that entry's field and revision:

```sh
praxity edit . setText --at <rendered-node-id> --rendered --arg field=<field> --arg text='"Revised text"' --expect-revision <fileRevision> --dry-run --json
```

After reviewing the dry run, repeat without `--dry-run`. Rendered-field edits use
the rendered-field descriptor, expected-text and whole-file guards. They preserve source
bytes outside the field and update identity snapshots and the lesson head. No
other `.praxity/` files change. Missing, ambiguous, forbidden, structurally changed and stale
targets refuse without writes. Ordinary source UUID
selectors retain their existing behavior, including when their IDs coincide with
rendered IDs. `--rendered` explicitly selects rendered-field admission for `setText
--at`; it requires `--expect-revision`. Rendered-only IDs use that admission even
without `--rendered`. Source addresses remain available for source operations.

`--expect-revision <sha256>` binds the selected lesson's `fileRevision`, not its
node revision. S1 checks it inside admission and refuses a stale revision even
when the selected node is unchanged. Without that option, S1 can rebase an
unchanged node by UUID. `--dry-run` plans through the same service without writing
source or identity. Successful writes install source and identity in the same
journal transaction. Edits never create or update `.praxity/review/`; existing
review files stay untouched, including retired run metadata.

Use `--lang en|fr` for messages; English is the default. Its position does not
affect the language of argument errors or unsupported-batch refusals. `--json`
prints one schema-1 object. Success has `schema`, `ok: true`, `dryRun`, `operation`, `files`,
`intent`, `mapping`, `summary`, `diagnostics` and `focus`. Those operation fields
follow the shared operation contract. Refusal has `schema`, `ok: false`, `code`
and localized `message`; operational failures also have `details.reason`.
For `invalid-args`, `message` says what to change when the selector, the operation
name or the operation's arguments are wrong. For `setText`, it lists the values
`field` accepts.
The strict consumer schema is `apps/cli/src/shared/edit-cli-schema.ts`.
Transaction IDs are omitted.
Newly allocated identities can differ between dry runs.

The exit-code table is owned by `editExitCodes` in `apps/cli/src/main/edit-cli.ts`
and printed by `praxity edit --help`.

| Exit | Result |
| --- | --- |
| 0 | Acknowledged operation or plan |
| 1 | Filesystem or operational failure, `failed` |
| 2 | Invalid arguments, `invalid-args` |
| 3 | Target orphaned or not found, `orphaned` |
| 4 | Ambiguous target, `ambiguous` |
| 5 | Stale expected revision, `stale` |
| 6 | Operation or target not allowed, `not-allowed`. If the edit would put content where Studio can't publish it, `message` says which block can't go there |
| 7 | Selected source changed, `conflict` |
| 8 | Edit would escape the selected source range, `escapes-range` |
| 9 | Empty text, `empty-text` |
| 10 | A single-line field contains a line break, `line-break` |
| 11 | Text would change block structure, `unsupported-syntax` |
| 12 | Text would become a list item, `list-marker` |
| 13 | Braces would become heading settings, `settings` |
| 14 | Selected lesson has invalid source, `source-invalid`. Fix it in the lesson file first. `details.reason` gives the file and line |
| 15 | Selected lesson has malformed frontmatter, `bad-yaml` |
| 16 | Saved content was removed without a recorded operation, `identity-retirement-pending` |

For page titles and headings, `setText` removes spaces and tabs at the start and
end of the supplied subject. Interior whitespace and paragraph edge spaces stay
unchanged. Text that would become a list item or heading settings is refused.

A journal cleanup warning after a committed write still returns `0` and reports
the warning on stderr.

## Review comments

Open `praxity studio <course> --review` to write comments in the browser. Its
default ports stay stable for the course's canonical path; `--port` overrides
the Studio port. Browser-local drafts need the same learner origin. A learner
port fallback prints a warning because earlier drafts may be unavailable and
new drafts may not survive a restart. Published comments stay in the review store.

```sh
praxity comments list <course> [--status open|resolved] [--page <pageId>] [--json] [--lang en|fr]
praxity comments reply <course> <threadId> --text-file <path> --expect-version <n> --request-id <uuid> [--json] [--lang en|fr]
praxity comments resolve <course> <threadId> --reply-file <path> --expect-version <n> --request-id <uuid> [--json] [--lang en|fr]
praxity comments reopen <course> <threadId> --expect-version <n> --request-id <uuid> [--json] [--lang en|fr]
```

These commands use the course's existing local review, including while Studio is
running. If no review exists, `list` returns an empty snapshot with `reviewId: null`
and `changeSeq: 0`, without creating one. Mutations refuse `not-initialized`.
A review whose first initialization is unfinished refuses `recovery-required`;
listing never repairs that storage or treats retained state as an empty queue.
That refusal has `detail.reason: "unfinished-init"`. Open the course in Studio
with review enabled to finish setup, then retry.
The CLI obtains the stable local principal from the store with the `author` role
and `local-cli` provenance. Flags cannot select a principal, role or display name.
Review storage and request IDs stay scoped to the admitted review.

Every comments command prints a localized stderr warning when the course is
inside a linked Git worktree, including with `--json`. The comments live inside
that worktree and are deleted with it by `git worktree remove` or `git clean -fdX`.
This warning does not change the command's result or exit code. Main checkouts
and missing Git do not emit it. The 1,000-thread cap limits creating threads;
replies to existing threads remain available. The 100,000-receipt mutation cap
exempts author replies and resolves. All writes remain subject to the hard 4 MiB
state limit, including the 512 KiB author reserve. A write that would exceed an
applicable limit refuses with `limit_reached`; reads remain available.

The course argument must name a directory containing a regular `course.yaml`.
Missing paths refuse `course-not-found`; file arguments refuse
`course-not-directory`; absent manifests refuse `course-manifest-missing`;
non-file or symlinked manifests refuse `course-manifest-not-file`. These checks
happen before opening review storage. Relative paths, `.`, and symlinked course directories
are accepted. A non-course child directory never becomes an empty review list.

`list` defaults to every visible thread, including resolved threads, in creation
order. `--page` selects a stable anchor page ID. It collects pages of at most 100
threads into one consistent snapshot. A concurrent change between pages restarts
collection from the beginning, for at most three attempts, then refuses
`snapshot_changed`. A complete JSON result larger than 8,388,608 UTF-8 bytes,
excluding its final newline, refuses `list-too-large` with the bound in `detail`.
Visibility changes that invalidate the CLI's own cursor also restart collection
within that same attempt bound. Filters can reduce some results, but cannot
make an included thread fit if that thread alone exceeds the size limit.
It never returns a partial list,
drains comments or updates review records. Visibility is applied by the store
before paging and counts. Text output prints the visible count and each thread's
ID, localized current status and version.
Agent-facing text escapes C0/C1 controls, bidi controls and zero-width characters
as visible `\u{XXXX}` sequences. JSON uses `\uXXXX` escapes for those characters;
decoding the JSON restores the original text. Stored bytes are unchanged.

`reply` appends a message. `resolve` atomically appends a reply and resolves the
thread. `reopen` opens it without a message. Mutations require a positive safe
integer `--expect-version` and canonical lowercase UUID `--request-id`.
A stale version refuses with `detail.currentVersion` and makes no change.
Reread the thread before deciding whether to resolve newer feedback.

Message text comes only from `--text-file` or `--reply-file`, never argv. Files
must be regular readable UTF-8 files containing 1 to 2,000 UTF-16 code units of
text, with at least one non-whitespace character. BOM, spaces and all line endings
are preserved, including trailing newlines. Reads are bounded to 6,001 bytes to
detect inputs exceeding the body limit without reading an unbounded file.
Message bodies accept CRLF pairs unchanged; a lone CR and other C0 controls
except LF and TAB refuse `invalid_input`. Quotes, titles and other review
free-text fields still refuse CR, including CRLF pairs. No normalization occurs.
All new free-text input refuses C1 controls U+0080 to U+009F. Message bodies also
refuse bidi overrides U+202A to U+202E and isolates U+2066 to U+2069. Quotes and
labels may retain these bidi characters for RTL text. Existing records containing
these characters remain readable.
Missing, unreadable, empty, whitespace-only, oversized and malformed UTF-8 files
have separate codes. UTF-8 bytes attempting to encode a surrogate have the
`lone-surrogate` code. Files are data and are never evaluated.

Retain the exact request UUID, version and message bytes when an acknowledgement
is lost. An identical retry adds nothing and returns `replayed: true`. Its `thread`
is current, including later replies, status and version. Its `receipt` records
the original operation's outcome, so its version can be older than `thread.version`.
Changing the command, version, thread or body under the same request ID refuses
`request_id_reused`. Receipts contain outcome references, never copied message bodies.
Mutations return only the visible target thread and outcome, without the review
state, other threads or a review change sequence. An invisible target refuses
`not_found`. If the operation makes its target invisible, success has `thread: null`;
text output acknowledges the operation without guessing a hidden status.

With `--json`, stdout contains one schema-1 object followed by a newline and
stderr is empty. Keys and codes are independent of `--lang`. Without `--json`,
success goes to stdout and a localized refusal goes to stderr. Raw filesystem
errors, absolute host paths and credentials are never added to output. Authored
message and anchor data are returned as stored.

List success:

```json
{ "schema": 1, "ok": true, "reviewId": "<uuid>", "changeSeq": 12, "threads": [] }
```

Each thread contains `id`, `reviewId`, `anchor`, `status`, `version`, `createdAt`,
`updatedAt`, `messages` and nullable `resolution`. The anchor contains nullable
`courseId`, `lessonId`, `pageId`, `nodeId`, `blockId`, `revision`, `quote`, `pin`,
`tab` and `cssPath`, ordered `revealPath` and `context: { pageTitle, targetLabel }`.
Messages contain `id`, exact `body`, `actor: { id, displayName, role }`, `at` and
`provenance`. A resolution contains `actorId` and `at`.

Mutation success:

```json
{
  "schema": 1, "ok": true, "reviewId": "<uuid>",
  "thread": "<current thread object>",
  "receipt": { "threadId": "<uuid>", "version": 3, "messageId": "<uuid or null for reopen>" },
  "replayed": false
}
```

`thread` is the current visible thread object or `null`. A post-commit storage
cleanup warning adds `cleanupPending: true`; raw cleanup errors are omitted.
Text output reports that warning on stderr while keeping exit 0. JSON stderr stays empty.

Refusal:

```json
{ "schema": 1, "ok": false, "code": "stale_version", "detail": { "currentVersion": 4 } }
```

`detail` defaults to `{}`. Domain validation may include a schema field `path`,
which names a schema field rather than a filesystem path.
Argument refusals name a recognized failing option in `detail.flag`; invalid
thread IDs use `flag: "<threadId>"`. UUIDs must use lowercase spelling.
Size refusals include `limit` and `unit`, either
`utf16` or `utf8-bytes`. Exhausted snapshot collection includes `attempts: 3`.
Storage errors omit their private paths and causes.

`praxity comments --help [--lang en|fr]` prints the four command lines above and
the following code line, translated in French. The exit table and help are owned
by `commentsExitCodes` in `apps/cli/src/main/comments-cli.ts`.

```text
Comments exit codes: 0=ok, 1=failed, 2=invalid-args, 3=stale_version, 4=not_found, 5=forbidden, 6=request_id_reused, 7=wrong_review, 8=invalid_input, 9=snapshot_changed, 10=invalid_cursor, 11=text-file-missing, 12=text-file-unreadable, 13=invalid-utf8, 14=empty-text, 15=whitespace-only, 16=text-too-large, 17=lone-surrogate, 18=list-too-large, 19=corrupt-json, 20=invalid-state, 21=newer-schema, 22=unsafe-path, 23=read-only, 24=disk-error, 25=interrupted-write, 26=tracked-storage, 27=not-initialized, 28=busy, 29=recovery-required, 30=git-unavailable, 31=filesystem-unsupported, 32=course-not-found, 33=course-not-directory, 34=course-manifest-missing, 35=course-manifest-not-file, 36=limit_reached.
```

| Exit | Code | Meaning |
| --- | --- | --- |
| 0 | `ok` | Acknowledged result |
| 1 | `failed` | Unexpected operation failure; no successful acknowledgement |
| 1 | `EPERMISSIONMODEL` | General host refusal before `comments reply`, `resolve` or `reopen` when Node's Permission Model is present, as described above |
| 2 | `invalid-args` | Missing, duplicate, unknown or malformed arguments |
| 3 | `stale_version` | Thread changed; current version in detail |
| 4 | `not_found` | Thread absent from this review |
| 5 | `forbidden` | Principal lacks permission |
| 6 | `request_id_reused` | Request ID reused for different input |
| 7 | `wrong_review` | Request belongs to another review |
| 8 | `invalid_input` | Domain admission refused input |
| 9 | `snapshot_changed` | Snapshot collection exhausted three attempts |
| 10 | `invalid_cursor` | Not emitted by list; its own cursor refusal restarts collection |
| 11 | `text-file-missing` | Message file absent |
| 12 | `text-file-unreadable` | Message file unreadable or not regular |
| 13 | `invalid-utf8` | Invalid UTF-8 bytes |
| 14 | `empty-text` | Empty message file |
| 15 | `whitespace-only` | Message contains only whitespace |
| 16 | `text-too-large` | Body exceeds 2,000 UTF-16 units |
| 17 | `lone-surrogate` | Surrogate encoding incompatible with UTF-8 |
| 18 | `list-too-large` | Complete result exceeds 8,388,608 UTF-8 bytes |
| 19 | `corrupt-json` | Storage JSON or UTF-8 corrupt |
| 20 | `invalid-state` | Invalid or inconsistent persisted state |
| 21 | `newer-schema` | Manifest or state requires a newer Studio |
| 22 | `unsafe-path` | Linked or aliased review storage |
| 23 | `read-only` | Store not writable |
| 24 | `disk-error` | Disk failure |
| 25 | `interrupted-write` | Interrupted persistence |
| 26 | `tracked-storage` | Reserved for Git admission of tracked review storage |
| 27 | `not-initialized` | No local review exists |
| 28 | `busy` | Store lock/admission is busy |
| 29 | `recovery-required` | Course recovery required |
| 30 | `git-unavailable` | Reserved for unavailable Git admission |
| 31 | `filesystem-unsupported` | Filesystem lacks required persistence guarantees |
| 32 | `course-not-found` | Course path does not exist |
| 33 | `course-not-directory` | Course argument is not a directory |
| 34 | `course-manifest-missing` | Course directory has no course.yaml |
| 35 | `course-manifest-not-file` | course.yaml is not a regular file |
| 36 | `limit_reached` | Review storage or activity limit reached; no changes saved |

## Review narration

Before accepting a recording, check [add narration to graphics](skill/learners.md#add-narration-to-graphics).

```sh
praxity narration status <project-dir>
praxity narration accept <uuid:role> --project <project-dir>
praxity narration attach <uuid:role> assets/recording.mp3 --project <project-dir>
```

Status prints JSON lists of flagged and unresolved targets without changing files.
Use the returned `uuid:role` target for accept or attach. Without `--project`, those
commands use the current directory. Targets must belong to saved grammar-4 nodes;
unknown or unresolved targets are refused.

Accept clears the current review flag while retaining the recording and its
original `audioFor`. The `acceptedFor` field records the script and settings the
author accepted. Later source, script, language, voice or speed changes flag it
again. Attach links an existing file under project `assets/`; absolute paths,
traversal, missing files and links escaping the project are refused.

Both commands write `narration.yaml` through the project journal, preserve unrelated
entries and leave recording bytes unchanged. Exit status is `0` for success,
`1` for an operation failure and `2` for invalid arguments. The Studio Narration
panel uses the same v2 sidecar; save source changes before editing its targets.

## Merge content identities

```sh
praxity identity merge [<course>]
```

Run this during a two-branch git merge after resolving the `.prax` sources.
The course defaults to the current directory and must contain `course.yaml`.
The command reads the content identities at git's common base, `HEAD`, and
`MERGE_HEAD`, then merges them against the complete working source inventory.
Existing identities must be committed on both branches.

Disjoint edits and a lesson renamed on one branch and edited on the other can
merge automatically. Different edits to one block, competing UUIDs, and other
identity conflicts require an author decision. Conflicts name the lesson, page,
block and each branch's changes in English and French. A conflict writes nothing.

A lesson deleted on one branch merges if the other branch left it exactly as it
was. A lesson deleted on both branches merges if all its content was deleted on
both. If a branch deleted a lesson in any other way, the command reports a conflict.
The merge keeps a deleted lesson's identity record, so its IDs are never used again,
and a new lesson can use its file name.

The command also reports a conflict if a branch deleted something and the merged
sources still have it where a branch or the common base had it. It would get a new ID,
and learners' saved answers would no longer match it. Take the text out of the `.prax`
files to accept the deletion. In a course with a deleted lesson, the same text anywhere
in the merged sources counts.

On each branch, run `praxity identity init` and commit before you merge. Without that,
if one branch deletes something and the other changes it in any way, such as fixing a
typo, moving it or renaming its lesson, the text you keep can still get a new ID without
a message. So can text you reword or put in a new place while resolving the merge.

If the other branch, without that step, added a second copy of the deleted text on the
same page, or on a page with the same title in the same lesson, the command reports a
conflict although no ID is lost. Take the copy out, run `identity merge`, put the copy
back, then run `identity init`.

If changing the `.prax` files can't settle a conflict, follow the steps printed after
the conflicts. They take the whole course from one branch, finish the git merge, and
then add the other branch's changes again with `identity init` and `praxity edit`. The
branch you take keeps all its IDs. To add an item to a list that was already there, run
`praxity edit editSource` on the list with `--arg 'text=<the whole new list>'`. For an
accordion or a note, run it on the item or paragraph just before the new one, and give
the old and the new text together. Start new work from the merged branch: merging the
other branch again later can be refused in the same way.

When both branches changed the same lesson, git can leave conflict markers in the
files in `.praxity/identity/`. Don't fix them by hand. This command rewrites those
files from both branches, during a git merge that isn't committed yet. Until it runs,
commands that read those files refuse the course.

If both branches ran `identity init` for the first time, they have different course
IDs and can't be merged.

A successful merge installs snapshots, their complete ancestry, and lesson heads
in one durable file transaction, with heads installed last. Source bytes and line
endings stay unchanged. The command uses only read-only git commands. It leaves
git's index and merge state untouched. Review and stage the identity files before
finishing the git merge.

Stdout contains a JSON result. Exit status is `0` for success, `1` for a refused
or failed merge, `2` for invalid arguments, and `3` for identity conflicts or
unresolved source conflict markers. The conflict error code is `identity_conflicts`.
Outside a merge, the error code is `identity_not_merging`. Other failures use
`identity_merge_failed`. Merges with several `MERGE_HEAD` entries are refused.

## Review recovery copies

If recovery finds an outside edit, Studio keeps the current files and retains the
original, replacement and displaced bytes. Its recovery notice stays until you
resolve the retained copies.

```sh
praxity recovery list <project-dir>
praxity recovery extract <project-dir> <archive> <new-directory>
praxity recovery restore <project-dir> <archive> original <path>
praxity recovery resolve <project-dir> <archive>
```

`list` prints JSON with archive names, file hashes and status. Status `held` means
an archive kept by a restore until you explicitly resolve it. Use a returned archive name
for `extract`. The destination must not exist. Extracted `original/` and
`replacement/` directories contain the journal's exact bytes; `captured/` contains
all retained storage files, including outside edits captured during installation.
Unverified archives can also be extracted, with their bytes under `captured/`.
Malformed hold metadata reports `unverified`; safe retained storage can still be
extracted and explicitly resolved without blocking other archives from listing.

To keep block IDs after missing or corrupt identity files, restore the complete
`.praxity/identity/` store from a backup. When an archive contains the needed files,
`restore` copies one exact journal file back to its recorded project path. Choose
`original` for the pre-save copy or `replacement` for the proposed saved copy.
Repeat for each needed file. Before restoring, it holds the source archive until
you call `resolve`, including across later saves and identity cleanup. It creates
missing parent directories and saves displaced live bytes through the normal transaction.
If applying the restore fails after the hold is published, the archive stays held.
The refusal reports that hold and explains how to delete it with `resolve` when
you no longer need the archive.
An invalid journal, absent copy or unrecorded path refuses without writes. An
archive may contain only part of a store; it cannot reconstruct missing history
that it never captured.

Review the copies before calling `resolve`. That command deletes the named archive
under the project lock and keeps the current course files. Retry opening the course
to refresh the notice after resolution. It restores no files. If `narration.yaml`,
`.praxity/review` or `.praxity/content-identity.json` remains without the course
identity, identity setup still refuses. Restore the corresponding identity store.
Retrying without identity files or remaining evidence creates new block IDs.
To start a new identity deliberately, copy the course manifest, sources and assets
into a new directory without `.praxity/`, `narration.yaml` or recovery archives.
Keep the original directory.

## Export a PDF workbook

PDF export requires a separately installed Typst 0.15.1. For CLI exports, set `PRAXITY_STUDIO_TYPST` to the executable path or put `typst` on PATH. Programmatic hosts may supply `typstExecutablePath`, which takes precedence over both. Install from the [official release](https://github.com/typst/typst/releases/tag/v0.15.1), `winget install --id Typst.Typst -e --version 0.15.1`, or use the pinned release archive for macOS or Linux, and check the version. On Windows, select the real `typst.exe`; `.cmd` and `.bat` shims are unsupported. Studio supplies its own theme fonts and MiTeX.

`--format pdf` produces a printable, tagged PDF/UA-1 study workbook. It follows the
course theme's colours and fonts, prints narration scripts after their slides, and
expands interactive blocks such as tabs, accordions and flip cards so every panel
is on the page. Questions print with space to answer. The workbook does not record
completion, attempts or scores.

- `--paper-size` sets `a4` (the default) or `letter`.
- `--include-answer-sheet` appends an answer sheet after the course content. It
  includes each question's authored answer and explanations. Leave it off for a
  learner handout.

These two options only apply to `--format pdf`. The PDF export runs entirely
offline, with the typesetting engine and fonts included in Studio.
The [Clear typography pairing](reference/frontmatter-design.md#typography) uses
Atkinson Hyperlegible Next, with regular body text and ExtraBold 800 headings.
HTML and SCORM exports bundle its fonts locally too.

A printed page can't react to a learner, so PDF export stops with an error when
the course uses logic rules (`if:`/`then:`), conditional visibility, variables or
answer piping, or branching action buttons. The error gives the lesson and block IDs.
Author a static version of that content to export a PDF. HTML and SCORM exports
are unaffected. Equations also need an authored text alternative before they print.

Web, email and phone links work in the PDF, and so do links to pages and blocks that are printed in it.
A link to a course file, or to a page that isn't in the PDF, prints as its label. A note says that it is
available in the interactive course, as a footnote for a link in text and below a button. The export returns
a diagnostic for each one. A `#` link to hidden or missing content, or a link with an address that isn't
allowed, stops the export. The error names the lesson and the link.

## Standalone package

An integrator can supply the standalone Studio package with Node 24.22.1 or later in
24.x, or Node 26.x (`>=24.22.1 <27` in npm; the CLI refuses Node 25). Keep
`praxity.mjs`, its generated chunks, `export-assets/`, `typst/`, and `node_modules/` together. Studio does not need
to be installed. The command and JSON results are the same:

```sh
node /path/to/studio-cli/praxity.mjs export /path/to/course \
  --format html --output /path/to/course.zip
```

## Project requirements

The input is a complete project directory with:

- `course.yaml`, including the ordered lesson list;
- every listed `.prax` lesson;
- any local files referenced under `assets/`;
- optional [`praxity.json` export settings](#export-settings).

Export stops when `course.yaml` lists a lesson that isn't in the course folder, and names
every missing lesson. Names must match exactly. When a file differs only by capital letters,
by the way its accents are stored or by its folder, the message names that file. It doesn't
look inside another course in a subfolder. Lesson files belong next to `course.yaml`, not in a
folder, and their names end in `.prax`, in small letters. Studio refuses to open such a course with the
same message. If a lesson goes missing while Studio is running, the preview shows the message
the next time it is opened. `praxity inspect` still reads the other lessons and adds a `lesson-missing` warning for each missing one.

HTML and SCORM export continues when a file that a lesson uses isn't in `assets/`, and adds an
`asset-missing` warning for each one. It checks:

- every local image, video and audio file, including hotspot images and corner images;
- every link to `assets/`, whatever the file type, including links that start with `../assets/`;
- links to a relative path outside `assets/` that end in one of these file types: `pdf`, `doc`,
  `docx`, `xls`, `xlsx`, `ppt`, `pptx`, `odt`, `ods`, `odp`, `rtf`, `csv`, `mp3`, `mp4`, `wav`,
  `ogg`, `webm`, `avi`, `mov`, `flac`, `zip`, `tar`, `gz`, `rar`, `7z`, `epub` or `mobi`.

It doesn't check web addresses, data URLs, links to pages, other links that start with `../`,
code samples or unused files. The path must match exactly, so `assets//guide.pdf` and
`assets/./guide.pdf` give a warning even when `assets/guide.pdf` is there. A link may encode
characters: `assets/my%20file.zip` finds `assets/my file.zip`.
A missing narration recording, caption file, avatar, logo or PDF image still stops the export.

HTML and SCORM export keeps a recording whose text or voice settings changed after it was made,
or that needs review. It adds one `narration-outdated` warning per lesson with the number of those
recordings. Run `praxity narration status` to list them.

## Course cast

Declare shared dialogue speakers in `course.yaml`:

```yaml
cast:
  roger:
    name: Roger
    avatar: assets/roger.png
    voice: v1
    side: end
```

Each key starts with a letter and then uses letters, digits, `_`, or `-` without
spaces. Keys are matched case-insensitively to dialogue turns. `name` is required;
`avatar`, `voice`, and `side` are optional. `side` is `start` or `end` and fixes the speaker's bubble to that logical side. Change `name` to rename the displayed speaker
without changing the key used by lessons. Define speakers in the course cast; local speaker declarations are not supported.
Invalid sides warn and are ignored. Without a side, the first speaker in a dialogue uses start and other speakers use end.

Course and lesson settings take precedence over an immediate parent
`workspace.praxity.yaml`. Fixed defaults apply when neither defines a value. The
command does not read Studio's global settings.

The CLI resolves [identity sidecars](reference/content-identity.md) in `.praxity/identity/`. It does not add machine IDs to lesson source or course YAML. Preserve `.praxity` and narration.yaml with the project.

## Export settings

`praxity.json`, next to `course.yaml`, sets when a course is complete and when a learner
passes. The file is optional, and so is every field in it. This file sets only a pass
mark:

```json
{ "export": { "passingScore": 0.8 } }
```

| Field | Value | When left out |
|---|---|---|
| `export.passingScore` | Pass mark: a fraction above `0` through `1` | No pass mark. The course reports completion only |
| `export.completionThreshold` | Share of pages a learner must visit: a fraction from `0` through `1` | `1`: every page, including the last |
| `export.requireKnowledgeChecks` | `true` or `false`. With `true`, learners must also pass every required, automatically scored question | `false` |
| `export.format` | `"scorm-1.2"`, `"scorm-2004"` or `"html"`. `praxity export` uses `--format` instead | `"scorm-1.2"` |
| `version` | A whole number of `1` or more | `1` |

With a pass mark, SCORM and xAPI exports report passed or failed from the learner's score
on required questions marked `scored: true`, once every one has been answered. An HTML
export shows the result to the learner. You can set the pass mark before you write the
questions: Studio opens the course, and the export stops until the course has at least one
such question.

With a pass mark, `praxity inspect` and HTML and SCORM exports add a `scored-question-hidden`
warning at each rule whose `then: hide` names a question the pass mark needs, or a section or
block that contains it. For a group, there is one warning, and only when the page's rules
together can hide every scored question in it. The warning doesn't judge the rule's condition,
so it also appears for a rule that only holds the question back for a while. If every learner
gets to answer the question, no change is needed. There is no warning when another rule on the
page shows again what the rule hides.

If `praxity.json` isn't valid JSON, or one of these fields has an unusable value, HTML and
SCORM exports stop and Studio doesn't open the course. The message names each field and
what to write. PDF exports don't read the file.

A field that isn't in the table has no effect. HTML and SCORM exports still finish, with a
warning that names the field and, when only its place or its capital letters are wrong, the
name to use. There is no warning for `badge` and `cloud`, which earlier versions of Studio
wrote.

Earlier versions ignored the whole file, without a message, when it left out `version`,
`export.format` or `export.completionThreshold`, or when one value was unusable. If your
file was ignored, its settings apply the next time you export: the course can start to
report passed or failed, and its completion rule can change. Packages you already exported
don't change.

## Validate authored lessons

Run `praxity inspect <project-dir> --schema 1` to check the lessons and read the parsed content. It exits with status 1 when a lesson has an error that stops export, and lists every such error with its lesson, line and block. Fix those errors, then read `warnings`. Some of them stop export too; [Errors and exit codes](#errors-and-exit-codes) lists which. Then run an HTML export and look at the affected pages in the result.

This version of Studio doesn't read grammar 3. To open or export a grammar 3 course, use the version of Studio it was made with. This reference describes grammar 4 only.

## Machine-readable results

Each `export` run writes one JSON object to stdout. A successful export looks like
this:

```json
{
  "ok": true,
  "outputPath": "/absolute/path/course.zip",
  "format": "scorm-2004",
  "pageCount": 12,
  "accessibility": {
    "status": "passed"
  }
}
```

Failures use this shape:

```json
{
  "ok": false,
  "error": {
    "code": "project_invalid",
    "message": "Missing course manifest: course.yaml"
  }
}
```

A PDF export also returns `diagnostics`: a list of conversion notices naming
the lesson and, when available, the block, such as media that has no transcript to print. Review them
before you share the workbook.

If a content block is empty or has unusable data, PDF export skips that block and
returns a localized diagnostic with a code, block ID, and page title when available.
Other blocks still print. The CLI also prints these diagnostics to stderr and exits
with status 0 when the export otherwise succeeds. PDF export still fails when
printing would expose answers, misrepresent branching content, break internal links,
or leave the PDF incomplete because of a compiler or asset error.

A SCORM 1.2 export also returns `scorm12Storage` with `atRisk`, `estimatedLength`
and `limit`. SCORM 1.2 gives a course 4,096 characters to save learner progress.
Progress is saved as plain text while it fits and losslessly compressed after that.
The estimate measures a learner who completes the whole course: every page, an answer
of about 100 words for each open-text question, a full-length answer for each reported
self-check, the real answers of matching, sorting and ordering questions and rating
grids, saved choices, 120 characters for each other question, and room for other saved
state. `estimatedLength` is the compressed size when plain text would not fit.
When `atRisk` is `true`, `largest` names the largest share, with its `count`:
`pages`, `writtenAnswers`, `selfChecks` or `questions`. The CLI prints the same as a
warning to stderr and still exits with status 0. Learners in such a course may find that
long answers stop saving, so export SCORM 2004 when the LMS supports it. Written answers leave room for
pages not yet visited and required results, so one can be refused before the 4,096
characters are used. A course with many pages or required questions may have no room
for written answers. Every question type shows a localized not-saved notice when its
answer can't be saved; for a written answer, the notice clears once it is short enough.
A choice submission that
cannot fit keeps the previous saved bytes and the editable draft. The learner sees
a localized not-saved notice and can retry without consuming an attempt. Unreadable
saved data is kept untouched and grants no current credit. All LMS-bound assessment
types keep editable drafts and show the notice while data is held. Draft recovery
uses tab storage for the same course, learner and damaged attempt, including
self-check drafts whose comparison remains unavailable. Completion and
score reporting are suppressed until a readable launch.

The success JSON has a `warnings` array when the author should check something. `asset-missing`,
`narration-outdated` and `scored-question-hidden` warnings are
`{ "code", "severity": "warning", "file", "line", "message", "hint" }`, and their message and hint
also go to stderr. `line` is present on `asset-missing` when Studio knows where the content
that uses the file starts. Warnings don't change the exit status or `accessibility.status`.

Human-readable failures, PDF diagnostics, override warnings, and SCORM 1.2 storage
warnings go to stderr.
Export emits no progress messages and sends no telemetry. `--help` and `--version`
return plain text. `--version` prints the version and the commit it was built from,
such as `0.5.0 (1a2b3c4d)`. A build that included uncommitted changes prints
`0.5.0 (1a2b3c4d, uncommitted changes)`. The commit is stored in the package, so
Git isn't needed to print it.

Stable error codes are:

- `invalid_arguments`
- `project_not_found`
- `project_invalid`
- `accessibility_blocked`
- `export_assets_missing`
- `output_invalid`
- `output_write_failed`
- `export_failed`

Course practice admission failures include the source file, line, column and
diagnostic code in the message. `--lang en|fr` selects the author advice language
independently of the course language.

Practice-only refusals, including write-distractors tracking or gating, return
`export_failed`. `diagnostics` gives the specific code, explanation and place of each error, in the
same form as [`inspect`](#errors-and-exit-codes).

`write-distractors` exports as optional, device-private practice. Native PDF creates a prompt-only workbook; `--include-answer-sheet` adds the author answers and labelled options. Course logic, required/gated containers, assessment groups and unsupported settings remain refused.

`highlight` publishes with limited support as optional, memory-only practice in HTML, SCORM 1.2/2004 and xAPI. Those formats report no marks, results, scores or completion. A `runtime` course sends the marked passages when the learner selects Check. The CLI exports `html`, `scorm-1.2`, `scorm-2004` and `runtime`; xAPI uses the deployment API. Browser Print / Save as PDF prints the authored passage and complete Answer. `--format pdf` refuses before producing output, including `--include-answer-sheet` and hidden or nested highlight blocks. The CLI JSON preserves `error.code: "highlight-native-pdf-unsupported"` with exit status `1`. Course logic references to highlight, required/gated ancestors and assessment groups remain refused. Block narration and canvas text editing are unavailable.

Exit status is `0` for success, `1` for project or export failure, and `2` for invalid
command usage.

## Accessibility override

Export blocks missing image alternatives, empty link or button labels, and detected
GIF flashing above three flashes in one second. The GIF check reuses the source-frame
heuristic, not a calibrated WCAG conformance measurement: red flashes, rendered visual
field, transparency and files above its safety caps still need human review.
Structural checks run for HTML, SCORM and native PDF. Flashing checks run only
for HTML and SCORM, since PDF images cannot animate. The flash gate does not
read GIFs for PDF. NETSCAPE looping animations are checked across the wrap for
one additional second, up to their configured repetition count.

GIFs decode one frame at a time against a per-GIF 96 MiB estimated live-storage
budget, based on four canvases and the largest decoded frame, not all frames.
A separate limit of 1,000 source frames and 200 million replay frame pixels bounds
analysis work.
Skipped GIFs produce `gif-flash-unchecked` advice with the reason: too large,
too many frames/frame pixels, or malformed. These advisories do not block export.
The same manual-check item appears in the accessibility panel. Source practice
checks also refuse duplicate misconception labels and overlong questions,
answers, labels and options before packaging.

Studio doesn't warn about low-contrast theme colours, and they don't stop an
export. When it publishes a course, Studio corrects the colours of body text and
button text so that they stay readable.

A refusal returns `accessibility_blocked`, the issues and a fix hint in the selected
English or French advice language. Each issue has a `rule` and a `message`, and the lesson
`file` and `line` when Studio can locate it. During the early alpha,
`--allow-critical-a11y-issues` permits an export after the checker runs. The success
JSON then reports `"status": "overridden"`, the critical issue count, and every issue.
The flag applies only to that invocation and cannot be enabled through project files.

## Inspect a course

`praxity inspect <project-dir>` prints the parsed course as one JSON object and
does not modify the project. Unlike export, it adds no IDs and writes no
identity sidecar. Other tools can read this output instead of
parsing `.prax` themselves.

```json
{
  "ok": true,
  "schema": "praxity-inspect/0",
  "studioVersion": "0.2.0",
  "warnings": [],
  "course": { "id": "…", "title": "Safety", "locale": "en", "description": null },
  "lessons": [
    {
      "file": "start.prax",
      "id": "…",
      "title": "Before You Start",
      "sha256": "…",
      "frontmatter": { "title": "Before You Start" },
      "pages": [
        {
          "id": "…",
          "number": 1,
          "title": "Welcome",
          "data": {},
          "blocks": [
            { "id": "…", "type": "heading", "line": 5, "data": { "content": "Welcome", "level": 2 } }
          ]
        }
      ]
    }
  ]
}
```

Lessons follow `course.yaml` order. `line` is the 1-based line where a top-level
block starts in its lesson file, or `null` when it cannot be located. Nested blocks
appear inside their container's `data`. Narration from `narration.yaml` is merged
into the page and block `data` it belongs to. `sha256` hashes the lesson source.
Dialogue blocks have `type: "dialogue"` and resolved turns in `data.turns`, including `side` when set.
`warnings` lists dialogue speaker resolution notices as `{ "blockId", "message" }`, and
missing lessons as `{ "code": "lesson-missing", "severity", "file", "message", "hint" }`.
Lesson titles, block settings and rules that need attention have `code`, `severity`, `file`,
`message` and `hint`. For rules, `unknown-logic-name`
means a rule names a block that isn't published, a jump finds no other page to open, or a rule or
text uses a variable that no published lesson declares. Each variable gets one warning.
`logic-block-other-page` means a condition reads a block on another page, or a rule shows, hides
or requires one there.
In the condition of a rule with `disableCompletion` and no `and:`, both stop `inspect` and a
whole-course export when Next could stay blocked for good.

Schema `praxity-inspect/0` is experimental. Block `data` mirrors the parsed grammar
([block reference](reference/blocks.json)) and may change between Studio versions.
A project that Studio has never saved has no durable page or block IDs, so those IDs
change on every run; line numbers do not.

### Errors and exit codes

`inspect` uses the same lesson check as `export`, in schema 0 and schema 1. When a lesson has an
error that stops export, `inspect` exits with status 1 and prints the errors instead of the course.
It reads every `.prax` file next to `course.yaml`, as export does, so a syntax error or a setting
that Studio refuses stops both, even in a lesson that `course.yaml` doesn't list. It checks rules
only on the pages that learners see: a mistake in a rule on a hidden page is ignored. A mistake in a
rule in a lesson that `course.yaml` doesn't list is a warning in `inspect`, with the same `code`,
plus `severity`, `file`, `line`, `message` and `hint`. `export` doesn't mention it. Studio looks for
names that no block has, or that belong to another page, only once the lesson is listed.

```json
{
  "ok": false,
  "error": {
    "code": "project_invalid",
    "message": "start.prax:6:1: unknown-setting: A \"note\" block has no \"nosuch\" setting. Check the spelling, or remove the setting.",
    "diagnostics": [
      {
        "code": "unknown-setting",
        "message": "A \"note\" block has no \"nosuch\" setting. Check the spelling, or remove the setting.",
        "file": "start.prax",
        "line": 6,
        "column": 1,
        "block": { "type": "note", "line": 6 }
      }
    ]
  }
}
```

`diagnostics` lists every error in lesson order. A refused `export` prints the same list.
`message` explains the error in English, or in French with `--lang fr`; `code` is the same in
both. `line` and `column` start at 1. `block` is the closest block that Studio could read
around that line, or `null` when there is none. `error.code` is `project_invalid`, or a more
specific code when a question or activity can't be published as written, such as
`require-not-completable` for a rule that requires a block learners can't complete, or
`item-visibility` for `hide`, `visible` or a rule on [one item of a block or a float](reference/blocks.md#hide-part-of-a-block). A glossary
mention without a definition is `undefined-glossary-term`, and a term with two different
definitions is `conflicting-glossary-definitions`. Studio checks these two only in lessons that
`course.yaml` lists. It reports a missing definition only when none of those lessons is
missing or has a reading error, because that lesson may hold the definition. An error that
belongs to the course and not to a lesson, such as a pass mark in a course without a scored
question, has no `diagnostics`.

| Status | Meaning |
|---|---|
| 0 | No lesson error stops export. Read `warnings` |
| 1 | A lesson or course setting has an error that stops export, or the course can't be read |
| 2 | The command was written incorrectly |

A course with no lessons exits with status 0 and has no warning, but it can't be exported.

These warnings leave the exit status at 0, but export stops until you deal with them:

- `lesson-missing`: a lesson in `course.yaml` isn't in the folder.
- `required-asset-missing`: a caption, narration, avatar or logo file isn't in the `assets` folder
  under the exact path that the course uses. `file` names the file that asks for it: the lesson,
  `course.yaml` or `narration.yaml`.
- `assets-unreadable`: something in the `assets` folder can't be read, such as a broken link.
- `ENARRATIONUNLINKED`: a saved narration script has lost its block.
- `empty-link` and `gif-flash-threshold`: accessibility problems. Only these can be overridden, with
  `--allow-critical-a11y-issues`.

`inspect` checks what HTML and SCORM exports check, and doesn't know which format you will export.
PDF export refuses some blocks that `inspect` accepts, such as highlight activities. It also
ignores the pass mark and required questions in `praxity.json`, so a course with a problem there
can still export as PDF when `inspect` exits with status 1.
`inspect --blocks`, `--text-fields`, `--reporting` and `--design` still read a course with lesson
errors, so you can use them while you repair it.

### Typed inspection, schema 1

Opt in with `praxity inspect <project-dir> --schema 1`. Omitting `--schema`, or
passing `--schema 0`, retains the schema 0 shape above. Unknown versions, missing
values, duplicate flags, and malformed values return `invalid_arguments` with
exit status 2. The schema identifier, not `studioVersion`, selects the contract.
Consumers should tolerate added fields and reject unsupported schema identifiers.

Schema 1 returns `ok`, `schema: "praxity-inspect/1"`, `studioVersion`, `revision`, `warnings`,
`projectionVersion: 2`, `course`, and `lessons`. The projection marker identifies the expanded
evidence described below; old schema 1 producers omit it. Consumers must explicitly map
these additions and bump their own interpretation version when they start using them.
Course metadata retains schema 0's fields and adds `language`. Each
lesson contains `file`, `id`, `title`, `sha256`, `language`, `pages`, `narration`, and
`unlinkedNarrationCount` and `unlinkedNarration`. Each page contains `ref`, `id`, `number`, `title`, and
`blocks`. Pages use Studio's page splitter, which omits hidden pages.

#### Language provenance

Language evidence is an additive extension within projection 2. Existing fields,
including `course.locale`, keep their meanings. Older projection-2 producers omit
this evidence, so consumers that need provenance must check for these fields,
not just the projection marker. No projection 3 is required for these additions.

`course.language` records the manifest declaration separately from its fallback:

```json
{
  "declared": "en",
  "source": "manifest",
  "workspaceContext": "unavailable"
}
```

`declared` is the manifest's `locale` string or `null` when absent. `source` is
`manifest` when declared, otherwise `default`. A missing locale returns
`{"declared":null,"source":"default","workspaceContext":"unavailable"}` even
though the retained `course.locale` is `"en"`. It is not an authored English
declaration. An empty string is retained. A language code is reported in standard
form, so `fr-ca` becomes `fr-CA`, including languages Studio has no learner
controls for. Inspect refuses a manifest `locale` that isn't a language code.

Every lesson adds `language: {"value":"en","source":"course"}`. `value` is
the resolved language. `source` is `lesson` for a nonblank frontmatter `lang`,
`course` for an inherited manifest `locale`, or `default` for the `en` fallback.
Lesson declarations are trimmed by the settings resolver. For an English course
with a French lesson, that lesson returns `{"value":"fr","source":"lesson"}`;
other lessons still return `{"value":"en","source":"course"}`.

Inspect does not load workspace settings. `workspaceContext: "unavailable"`
states that limit even when the project sits in a workspace. This producer never
reports a `workspace` source. Settings resolution with workspace context can use
that source, but the inspect command has no such context.

The top-level `revision` binds the course declaration and all lesson language
declarations, including manifest-only and `lang`-only edits. Associate language
evidence with that revision and each lesson's `file` and `sha256`. Declarations
describe authored metadata; they do not prove the language of every sentence.
Consumers must treat missing provenance from older producers as unknown.

A page's blocks form a flat preorder list, including nested blocks. `parentRef`
links a child to its containing block and is `null` at the top level. Each block
contains `ref`, `id`, `type`, `coverage`, `location`, and `texts`. Each text has
`ref`, `role`, `value`, `format`, and `location`, for example:

```json
{
  "ref": "lesson/start.prax/blocks/0/text/content",
  "role": "heading",
  "value": "<p>Welcome</p>",
  "format": "html",
  "location": { "file": "start.prax", "startLine": 5, "endLine": 6 }
}
```

Text formats are explicit. `html` preserves parsed markup, `markdown` preserves
inline grammar formatting, and `plain` needs no markup interpretation. These
values are inspection data, not trusted HTML for direct insertion into a page.
Choice prompt and overall feedback use HTML; option labels and option feedback
use Markdown. An option's feedback is listed once, under that option.
`feedback/correct` and `feedback/incorrect` hold only feedback written for the
whole question.

Inline node ranges, reference-spacing ownership and generated paragraph envelopes
are compiler data. They do not change these inspection formats or add fields to
learner block JSON. See [inline trees](reference/inline-formatting.md#inline-tree-for-tool-authors).
Exported choice signatures hash compiler facts and normalized visible text. Term
labels and highlighted or doodled words count, including partial marks. Definitions,
compiler footnotes, glossary entries, attributes and element boundaries do not.
Inspection output and saved-answer behaviour are unchanged until activation.

Choice content material counts each compiler icon by its name. Catalog paths,
paint and resolved versus unresolved display do not count. All questions receive
a hash. The derivation does not change CLI output or saved answers.

This version covers a bounded set of authored text:

| Block or content | Roles and coverage |
|---|---|
| Heading, body paragraph | `heading`, `body`; `coverage: "text"` |
| Choice, matching, ordering, categorization, fill-blank, free-response, matrix and hotspot assessments | `prompt`, description as `body`, `option`, `feedback`; `coverage: "text"` |
| Card, columns, accordion, tabs, sequence | Container/item labels as `heading`, descendants as separate blocks; `coverage: "container"` |
| Inline glossary in projected text | `glossary-term` as plain text and `glossary-definition` as decoded tooltip HTML |
| Media titles/captions, notes, quotes, tables, charts, stats, checklists, rating/signature labels, code, equations, buttons and assessment-group headings | `heading`, `body`, `prompt`, `option` as appropriate; `coverage: "text"` |
| Dialogue captions and turns | `body` as Markdown; `coverage: "text"` |
| Other blocks and unknown response types | `coverage: "unsupported"`; no claim that their prose was extracted |

Coverage describes the text projection. Layout and logic remain outside this contract.
Answer values embedded in fill-blank templates are replaced with `____`; dropdown
choices and word-bank entries are `option` text. Feedback, glossary definitions,
media alternatives and transcripts are separate channels, not visible prose. Supported descendants remain visible even inside an
unsupported parent. Glossary entries use Studio's collector, with the first
case-insensitive definition winning within each text field. Definitions and
terms remain associated with that field's source location. Schema 1 omits the
opaque parser `data`; consumers that need it can still request schema 0.

A schema 1 dialogue block also has `style` (`"bubbles"` or `"script"`),
`speakers`, and `turns`. `speakers` lists distinct speaker keys in first-turn order;
each entry has `key`, resolved `name`, boolean `avatar` and `voice` flags, and optional resolved `side`.
`turns` preserves all turns, including unattributed ones. Each has Markdown
`text` and a 1-based source `line` (or `null` when unavailable). Attributed
turns also have `speaker`; unattributed turns omit it. Turns with an explicit resolved side also have `side`. Paragraphs in a turn
are separated by a blank line in `text`. Unknown speaker notices appear in
the top-level `warnings` array as `{ "blockId", "message" }`.

`narration` lists the scripts resolved by Studio's narration helper, including
disabled candidates. Entries have `ref`, `role: "narration"`, `value`,
`format: "plain"`, `blockRef`, `pageRef`, `origin`, `disabled`, and `location`.
Studio's speech-text helper removes script emphasis and list markers while
preserving paragraph boundaries. `origin: "sidecar"` means the script came from
a linked sidecar override, whose location covers its authored `narration.yaml` entry. `origin: "derived"` uses
the owning block's location where available. Derived page-title narration has a block reference and source location when Studio
associates it with a matching source heading; otherwise both are `null`. An audio/settings-only sidecar entry does not
change script provenance. `unlinkedNarrationCount` reports entries that could
not be attached; their scripts are not silently added to the resolved list.
`unlinkedNarration` exposes their authored scripts and sidecar locations with
`blockRef: null` and `pageRef: null`. `unresolvedTarget` gives the `id` and `role`
saved in `narration.yaml` for a target that Studio could not find in the lesson. A
missing script is an empty value; Studio does not invent a script for an unresolved
target.

#### Assessment evidence

An assessment block adds `assessment` with `responseType`, `correctness`,
`selectionMode`, `inputMethod`, and `scoring`. `correctness` is `keyed`, `open`, or
`unavailable`; it does not classify the pedagogical quality of the question.
Choice assessments also include `assessment.shuffle: boolean`, the effective
runtime option-order setting after course and lesson component defaults.
An explicit question setting wins over those defaults, including `shuffle=false`.
`true` shuffles the options; `false` preserves authored order, including when
`{shuffle}` is omitted and no component default enables it. This applies to
scored and unscored choices. Other response types omit the field.
This is an additive extension of schema 1, projection 2. Earlier projection-2
producers omit it; consumers must treat absence as unknown, not fixed order.
Choice options include `correct`; matching pairs include `prompt` and `correctMatch`;
ordering items have zero-based `correctPosition`; categories include their assigned
items; hotspots include shape, percentage coordinates and correctness. In schema 1,
`hotspots[].coordinates` uses `[left, top, width, height]` for rectangles,
`[centreX, centreY, radiusX, radiusY]` for ellipses, and flattened `x, y`
pairs for polygons. Point spots keep `[x, y, 6]`. Schema 0 exposes authored
regions as `data.spots[].shape` and `data.spots[].region`.
Fill-blank
assessments include `blankStyle`, a shared `wordBank`, and `blanks` with `answers`,
`answerRules` and `choices`. Duplicate bank entries are consumable occurrences.
Each answer rule declares `match: "literal"`
or `"wildcard"`; a wildcard also retains its authored pattern after the leading `~`,
including escapes for literal `*` or `?`. Typed comparisons normalize Unicode, case
and whitespace, and treat curly and straight apostrophes and quotation marks as the
same; selectable choices compare literal values. These records use deterministic snapshot
refs. Answer values are evidence only and must not be added to visible prose.
Matrix statements/scale points and open response types do not imply correctness.

`scoring.gradingMode` is the configured mode after project course/lesson component
defaults. Workspace configuration is outside this source inspection contract. `scored` reports whether the runtime
can emit a score; an all-open fill-blank remains completion-only even with configured
grading. `points` is the authored finite value or null; the runtime score maximum
when omitted is 100. `required` and `attempts` include runtime defaults; zero attempts
means unlimited. `feedbackMode` is authored or null. Ungraded keyed activities can
still check correctness. Open responses never acquire an inferred answer key.

Assessment-group blocks add `assessmentGroup` with `memberRefs`,
`unresolvedMemberCount`, `mode`, `requireAll`, `passingScore`, `pointsOverride`, and
`aggregation: "mean-of-scored-member-percentages"`. `oneOf` uses the selected member;
`all` uses the participating members. Open/completion-only members are excluded from
percentages. A null passing score means every checked member must pass. The
`pointsOverride` field is authored metadata, not a claim that the runtime applies it.

#### Media and recorded narration

Media-bearing blocks add `media`. Each item has `kind`, `source`, plain `alt`,
`decorative`, formatted `description`, `caption`, `transcript`, and `captionTracks`.
Absent text/source fields are null. Caption tracks retain source, language, label,
kind and default status. Transcripts are authored plain text, not extracted speech.
Track contents and remote transcripts are not downloaded or converted to prose.
Captions may also appear in visible block text; consumers must not count them twice.

Asset references have `uri`, `availability` (`present`, `missing`, `remote`, or
`blocked`), and `sha256` for readable local bytes, otherwise null. Studio reads only
referenced project files, confines reads through symlink resolution, and never
fetches remote URLs. A leading slash is a project asset path. Invalid schemes,
traversal, out-of-project symlinks and unreadable files are blocked.

Resolved and unlinked narration add `audio`, `timings`, `audioProvenance`, and
`duration`. Audio provenance records saved script/language/voice/speed; it does not
prove that an audio file exists or matches the current script. `duration: null`
means unknown, never zero. A stored duration has `seconds`,
`provenance: "sidecar-recorded"`, `measurement: "unknown"`, and
`isFullFileDuration: false`. Studio's generated duration is a synthesis alignment
endpoint; manual attachment clears duration. Persisted sidecars do not establish
which process produced a particular number, so this contract does not call it a
measured full-file duration or use it to assert a measured speaking rate.

#### Source coordinates and identity

Block and text locations refer to the original UTF-8 lesson file whose exact bytes
are hashed by `sha256`. Sidecar narration locations refer to their `narration.yaml`
entries. `startLine` and `endLine` are 1-based, inclusive line numbers, with
frontmatter included. Lines split at LF, including
CRLF files. There are no byte or JavaScript character offsets. Text locations
cover their owning block, not the exact substring. Containers cover their full
parser-recorded range. Nested body blocks retain their own ranges; choice
prompt/options/feedback share their assessment range. `null` means no authored
location is available. Non-ASCII text does not change line coordinates.

`ref` values are deterministic addresses within one inspection snapshot. Treat
them as opaque and correlate them only together with `revision`; inserting or
moving blocks may change them. They are not edit targets or durable learner IDs.
Studio resolves sidecar identities in `id`, but
unsaved pages and stateful blocks may have transient IDs that differ between
processes. Inspection never persists identities or upgrades identity sidecars,
and leaves a missing course or lesson ID as `null`.

`revision` is a SHA-256 fingerprint of schema 1's inspection inputs: normalized
course manifest and returned course metadata, producer `studioVersion`, ordered
lesson paths and source hashes, narration sidecar source, and persisted identity
sidecar source, projection version and referenced local asset availability/content hashes. It changes for relevant course metadata or sidecar-only edits even when lesson
`sha256` values stay the same. Sidecar formatting changes may also change it.
Fresh transient IDs are excluded, so inspecting unchanged inputs with the same
Studio version in separate processes gives the same revision and refs. A Studio
upgrade changes the revision because parser and narration behavior may change.
Media-only replacements and appearance/disappearance of referenced files change the
revision. Unreferenced assets and remote contents are excluded, as is the published
artifact. Do not modify files during inspection; concurrent edits are unsupported.

### Reporting example for a choice

Use `--reporting` to see what the experimental xAPI player would send for a
standalone single-answer question on a page included in the export.
Studio simulates an answer from the course source. It makes no network
requests, saves no answers and leaves course files and identity
unchanged. You can try it without a learner account or a learning record store.

For example, if the first block on the "Safety check" page is a choice, try the
first option and then the second. Replace `my-course` with the course directory.

```sh
praxity inspect my-course --reporting --page "Safety check" --block 1
praxity inspect my-course --reporting --page "Safety check" --block 1 --option 2
```

Option numbers follow the order in the source, even if the player shuffles the
options. Omit `--option` to try the first one. Use `--option dont-know` if the
question offers "I don't know". That response has `success: false` and
`response: "dont-know"` in the statement. An ungraded question still has no score.

Choose one [source selector](#edit-source-nodes). If several questions have the
same wording, run `praxity inspect my-course --blocks`. Look for a
single-answer `choice` outside an assessment group on a page whose `slug`
has a value. Copy that block's `address` and pass it to `--at`. For example,
if the address is `lesson.prax#1.1`, the following commands show the second
option as JSON and the first option with French explanations.

```sh
praxity inspect my-course --reporting --at lesson.prax#1.1 --option 2 --json
praxity inspect my-course --reporting --at lesson.prax#1.1 --lang fr
```

#### What a published xAPI course records

The player reports an ordinary choice when the learner submits the answer.
The default button reads **Submit** for scored questions and **Check** for
unscored ones. An author can change the label.

| Situation | What happens to the answer |
| --- | --- |
| Ordinary choice, xAPI actor available | The course sends an `answered` statement to its learning record store (LRS). In LMS mode the player needs an actor with a mailbox (`actor.mbox`) from the launch or the current tab's session. In manual mode the LRS attributes every reported answer to the same configured actor, even when different learners submit answers. |
| Ordinary choice, xAPI configured but no usable actor in LMS or manual mode | The player sends no statement for the answer and keeps it only while the page is open. |
| Ordinary choice, xAPI package with no deployment settings | The player sends no statement. If the browser allows storage, the answer can survive closing the page. Others opening the course in the same browser can see it. |
| [Private choice](reference/blocks-assessments.md#choice) | The answer stays in the browser if storage is available. No answer goes to the LMS or LRS. In LMS mode, a learner ID and a registration identify the attempt. Starting a new registration can clear earlier private answers for that learner and course. A manually configured actor does not separate private answers by learner. Without a learner ID, other people using the same browser may see them. |

When the player has an xAPI actor and the browser allows storage, an ordinary
choice's response and timestamp can remain in the browser after the page closes.
The record includes correctness and score when available. The course ID and
actor's mailbox identify the record. If delivery fails, the browser can queue
the full statement. The player retries queued statements when it next starts
with the same course ID and mailbox and can read the queue in that browser.
This can happen when the next course page loads.

The statement includes the actor's mailbox, the question, all option labels
and the selected option ID. It includes correctness and score when applicable.
Studio uses the same statement builder as the player. The example learner
(`mailto:learner@example.invalid`), statement ID and timestamp are fictional.
The command accepts no learner text, credentials or LRS endpoint.

The default interaction ID is
`https://praxity.io/courses/<course id>/interaction/<block id>`. A deployment's
`activityBase` or a launch `activity_id` can change the course prefix. A course
can have a saved ID while a new question still has a temporary ID. Run
`praxity identity init my-course` to save the identities before comparing IDs
across runs. The standard CLI export formats do not include xAPI.

#### Output and errors

Use `--lang fr` for French explanations and a French name for the example
learner. The example labels the question and options with the lesson's
`lang` after trimming spaces. A missing or blank value uses the course language,
then English if the course has no language setting. The xAPI verb label stays
in English. Inspection does not load workspace settings.

On success, `--json` returns `schema: "praxity-inspect-reporting/1"`, `ok: true`,
`simulation: true`, `format: "xapi"` and `experimental: true`. The object includes
`courseIdentity` for the course and `interactionIdentity` for the question.
Each reports `saved` or `provisional` independently.

The remaining fields are `block` (`address`, `nodeId`, `file`, `pageNumber`,
`blockNumber`), `reporting`, `answer`, `statement` and the localized
`explanations` shown in plain output.

- For a reportable choice, `reporting` is `xapi`. If either ID is provisional,
  `explanations.identity` warns that the activity ID can change.
  `answer` includes `source` (`first-option` or `selected`),
  `option`, `label` and `result` (`correct`, `incorrect`, `dont-know` or
  `no-correct-answer`).
- For private practice, `reporting` is `device-only` and `reason` is
  `private-choice`. Both `answer` and `statement` are null. The output omits the
  question and options.

Errors use `schema: 1`, `ok: false`, `code` and `message`. Selector errors follow
`praxity edit`. Questions on hidden pages or in unlisted lessons return
`not-allowed` with exit status 6. Multiple-answer choices, questions
inside an assessment group and other unsupported blocks also return
`not-allowed` with exit status 6.
For a reportable choice, an unavailable option returns `invalid-args` with
exit status 2. Private practice returns the device-only explanation before
looking up the requested option.

## Check published design

```sh
praxity inspect <course> --design [--json] [--lang en|fr]
```

`inspect --design` compares saved colours, fonts and palette settings with the
defaults generated for HTML and SCORM. For colour mode and motion, it shows only
the generated defaults. It reads the project without changing it and
makes no network requests. Text output and warning messages follow `--lang`, whatever
the lessons' language. `--json` prints one object with schema
`praxity-inspect-design/0`. The other `inspect` modes are unchanged.

Saved settings come from `course.yaml` and the course's first lesson, with each value
as written in its file. The first lesson is the first file in the `course.yaml`
`lessons` list, or the first `.prax` file by name when there is no list. If both files
set the same key, the first lesson takes precedence. For the palette, colours and
fonts it compares, the report lists both saved values. To check for conflicting
colour mode or motion settings, open both files.
Each compared setting has `path`, `value`, `file` and `differs`, which is `true` when the saved value
isn't the generated value. Colours are compared as colours, so `#abc` matches a
generated `#aabbcc` and an `oklch()` value matches the same colour in hex. A match
means the values agree. It doesn't establish which setting produced the result.

The report covers:

- `sources`: `course.yaml`, plus the first lesson when its frontmatter sets `design`.
- `palette`: the `generated` palette and the `saved` `design.palette` values.
- `colorMode`: the generated colour mode.
- `colors`: one entry for each role (background, text, accent, success, warning and
  error) in each generated mode (light, dark, or both for `colorMode: auto`). It gives
  the `generated` hex and the `saved` keys for that role and mode, such as
  `colorBackground` and `colorBackgroundLight` for the light background. An empty
  `saved` list means neither file sets a key for it.
- `sharedAccent`: the generated button background and text, focus outline, link,
  secondary and tertiary colours in each mode.
- `noEffect`: saved `colorButtonBackground`, `colorButtonText`, `colorSecondary` and
  `colorTertiary`, which don't change published output.
- `typography`: the generated pairing with its primary body and heading fonts, and the
  saved `typography.pairing`, `typography.body.fontFamily` and
  `typography.headings.fontFamily`. A saved font list is compared by its first font.
- `motion`: the generated `motionEntrance`, `motionStagger` and `slideTransition`.
  Static HTML pages omit entrance and stagger effects. See [Animation](reference/frontmatter-design.md#animation).
- `customCss`: the file whose `design.customCss` exports add after the theme values.
  It can override them; the report doesn't apply it.
- `pageStyles`: lessons that define named styles. These can change backgrounds and
  layout in Slides and Guided slides. Ordinary pages don't use them.
- `notPublished`: palette, colour, font, motion and custom CSS settings in later
  lessons, which exports don't apply.
- `warnings`: the design warnings for `course.yaml` and the first lesson, such as
  ignored font and `borderRadius` settings, and `accentOnDark`, `blockSpacing`,
  `contentMaxWidth`, `density`, `headingSize`, `lineHeight`, `navLessonTitleAsHeading`,
  `navOutlinePosition`, `navPrevNextPosition`, `sectionAccentBackground`,
  `sectionDarkBackground`, `sectionRhythmMode` and `componentDefaults.pageBreak`, which have
  no effect.

Without `course.yaml` or a readable lesson, the command refuses with exit code 1.

## Retained editor drafts

`praxity recovery list <course>` includes durable drafts from the retired editor. `praxity recovery export-drafts <course> <new-directory>` writes each draft's exact text as `draft-1.txt`, `draft-2.txt`, and so on. Its JSON result maps each output name to the stored draft ID and source file. The destination must be new and outside project metadata and recovery storage. Drafts and saved source remain unchanged, including orphaned drafts whose lesson no longer exists.

`recovery export-drafts` remains supported under `--permission` with read grants for the course and write grants for the destination. It uses read admission and creates new output files without fsync or changes to stored drafts.

`praxity studio` prints a retained-draft count and the recovery command on stderr when needed. The ready URL stays on stdout. `--lang fr` selects French notices.

Draft discovery is best-effort. Foreign filenames, sync conflict copies, malformed JSON and unreadable files never prevent Studio from starting. List and export results include `skippedDraftFiles`, with each skipped filename and a reason. If the draft directory itself cannot be inventoried, list still returns archives and a `draftsError`. Export copies readable drafts, preserves competing valid buckets, and refuses aliased storage or any existing destination directory, including an empty one. Nothing under `.praxity/local/` is modified or deleted.
