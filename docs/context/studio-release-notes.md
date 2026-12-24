# Studio release notes

Studio 0.3.0 was the last standalone desktop release; Studio continues inside Rubato.
The desktop workflow no longer publishes.

## Unreleased

Pages courses with no layout set in `course.yaml` now preview and export with one page per step (`steps`). The same default applies to an unrecognised modern layout or Custom without a recognised base if the course has no nonblank `navLayout`. Steps applies to the whole course, so it can override lesson layout settings. Set `navLayout: sidebar` under `design` in `course.yaml` to restore the previous course and lesson layouts. Keep your existing lesson settings.

Courses that set `colorText` under `design` look different when you preview or export them again. Hints, option letters and other secondary text, and the borders of fields and cards, now take a tint of that colour. Until now they kept the palette's slate grey. A tint is used only where text keeps at least 4.5:1 contrast and borders at least 3:1; otherwise the palette's own colour stays. Courses that don't set `colorText` keep their colours. Courses you exported earlier don't change until you export them again.

In Pages layouts, Previous, the page number and Next now share one row. On wider screens a long page or lesson name is cut short with an ellipsis, and the full name appears when the pointer rests on it. On narrow screens the bar no longer shows the names. Screen readers announce the full name at every width. The highlight activity and the retrieval sheet now sit in a card, like the other practice activities. They still print without one. In the highlight activity, Check now asks the learner to mark a passage first and keeps the answers hidden until they do. In Scroll layouts, the line that shows the current section is no longer faded, so it is slightly darker in every course.

`praxity studio` opens the local Read preview. Browser text editing is removed. Use `praxity edit`, including `--rendered`, for guarded source changes. The legacy browser editor and Electron application are removed, including desktop IPC sharing, auto-update and desktop packaging. Existing course and identity files stay in place. Previous desktop workflows remain at `v0.3.0`; converter tags are unchanged. CLI export, `inspect --schema 1`, identity and narration commands remain supported.

Question text now shows everything the author wrote. Code fences and `$$` math were missing from choice, match, order, categorize, rating, matrix and hotspot questions. So were images in choice, match, order and categorize questions, bulleted lists in order questions, and all text between a rating question and its scale. Export the course again to show them. Saved answers stay.

A rating question's text and an order question's bulleted lists now also reach the PDF, so the PDF's existing checks apply to them. A link to a missing page stops the PDF export. In a rating question, so does `$$` math without an authored text alternative in a French course, or a code line too long for the page. If the PDF can't draw the math, it leaves that rating question out and reports a warning.

Save open edits before upgrading. Durable drafts from the retired editor remain in `.praxity/local/drafts/`; `v0.3.0` predates that storage. Use `praxity recovery list <course-directory>` to list them and `praxity recovery export-drafts <course-directory> <new-directory>` to copy every draft into a separate plain text file. The destination must be new. Recovery preserves saved source and stored drafts; it does not apply draft text to the course. Studio prints the retained count and recovery command at startup. Add `--lang fr` for French notices.

Long lines of code inside list items, notes and quotes now wrap, and code blocks in cards scroll in their own box, so the page no longer scrolls sideways on phones or at high zoom. Screen readers and voice control now use the words shown on the Previous and Next buttons. Export a published course again to get both fixes.

Submitting a question group no longer takes focus away from a control the learner moves to right after submitting. Screen readers still hear the result or the missing-answer message. Export a published course again to get the fix.

In a SCORM 1.2 course, a learner's progress is now stored compressed once it no longer fits as plain text. Before, only courses with choice questions did this. Other courses could stop recording pages and results after a few long written answers. Learners' existing progress stays, and scores and completion are reported as before. When the storage does fill up, the learner sees a notice on the answer that wasn't saved and can shorten it. Export a published course again to get this.

Don't put an older copy of a SCORM 1.2 course back in the LMS once learners have used the new one. A copy exported before 24 October 2026 can't read compressed progress: learners see a course with no progress, and what they do there isn't saved. Their earlier progress isn't lost. It opens again when you restore the newer copy. A copy exported between 24 October 2026 and this version shows the progress, but if the course has no choice question, it can't save anything more for a learner whose progress is compressed.

Tick boxes in questions and checklists, and the boxes around answer letters, now sit level with the middle of the first line of text. They also grow when the learner enlarges the text. Tick boxes in questions used to sit too high. Export a published course again to get this.

Learners now read an option's feedback only when they chose that option. In a choice question with feedback on some options, choosing one without any used to show another option's feedback. So did "I don't know". Those answers now show just the result, or the question's own `feedback:` or `incorrect:` text if there is one. In a question with no right answer, each chosen option now shows its own feedback; before, learners could see only the first option's. Answers, scores and progress already saved don't change. Export a published course again to get the fix.

After Check, screen readers now get the feedback for every option a learner ticked in a choice question that allows several answers. Try again or Continue is described with each ticked option's name, whether it is right, and its feedback. Before, the description covered only the first ticked option and didn't name it, so a learner with a wrong answer could hear "Correct". When no button follows, focus now goes to the chosen option's feedback instead of the number of attempts used. Export a published course again to get the fix.

A phone link, or a link to a course file or another page, no longer stops the PDF export. Phone links work in the PDF, and a link to a course page goes to that page. A link to a file prints as its label, with a footnote saying that the file is available in the interactive course. In checklists, that note is now a footnote too. If a link still stops the export, the message names the lesson and the link, in English or French.

Export now stops where it used to leave content out without saying so, such as a checklist, video or question inside a note, or loose text inside a checklist. The message gives the line: move that content before or after the block and export again. Images inside a note, text or quote block, which used to stop the export, are now published.

## Owner steps before the first public release

The owner does these three once, before the first public Rubato pack:

1. Turn on immutable releases in `Praxity/rubato`. The publisher refuses to run without them.
2. Create `RUBATO_RELEASE_TOKEN`, scoped to `Praxity/rubato` with Contents write and Administration read, as described below.
3. Run the ADL Windows checks against the candidate Studio revision and keep their conformance artifacts.

Decision, 2026-10-16: Studio stays on GitHub Free and uses the repository-secret fallback described below, accepting its residual risk. Revisit when anyone other than the owner and the owner's agents gets write access to the repository that runs the Rubato publisher.

## Publish a Rubato pack

The public `cli-release.yml` workflow supports only Studio SHAs from after the
`apps/desktop` to `apps/cli` rename. Its `ref` must contain
`apps/cli/package.json`. A pre-rename SHA uses the unsupported old layout and
fails during archive building, before publication.

A private `CLI candidate` builds only a full SHA on Studio main or the head of a
branch in this repository. Admission refuses pull-request and fork refs, which
GitHub also serves through this repository.
Formal and private candidate builds run in private CI on a macOS runner
under a non-admin account.
To produce a public Rubato pack, dispatch its `main` revision with `ref` set to a
full Studio SHA and `pack_version` set to a new stable version. The SHA must be
an ancestor of Studio main, and its newest `CI` run must be a successful full
main run with a successful `merge-gate`. Run `CI` on main first when necessary.
Admission runs for every candidate, on the same Ubicloud runner class as PR CI.
A private candidate then keeps its build/publish path.
Before a public run, the owner must confirm Studio's Actions billing permits
GitHub-hosted Linux and macOS jobs. With hosted billing blocked, native smokes
and the public publisher cannot start. Fund those runners before dispatching;
private candidates need no new hosted runner.

Leave `publish_pack` false for a dry run. The workflow builds and tests both Mac
archives through the existing candidate script, creates the private candidate,
then runs package smoke checks on native hosted ARM64 and Intel Macs. Only after
those jobs succeed does a hosted Linux job run Rubato's pack publisher. Public
publication currently refuses `publish_pack=true` during hosted admission,
before any Mac build, and again in the publisher step with:
"Formal release needs the native arm64 install check on Rubato's macos-15 job; not wired yet."
Rubato's `macos-install` job on GitHub-hosted `macos-15` must pass a native arm64
install of the exact pack to publish, matched by SHA-256, before that refusal
can be removed. Its current workflow installs the committed `pack.json` and
cannot accept Studio's unpublished pack. Studio's archive smokes do not prove
that pack install. Dry runs and private candidates still work; no PR runs the
self-hosted Mac jobs. The owner's immutable-release, token and Windows ADL
steps above remain required before the first formal release.

Before the first real run, merge the Rubato publisher and provide
`RUBATO_RELEASE_TOKEN`, scoped to Rubato with Contents write and Administration
read. The publisher job always runs in environment `rubato-release` and reads
`RUBATO_RELEASE_TOKEN` only in the hosted publisher step, after admission, both
native smokes and the serialized release build. Studio is private and currently
uses GitHub Free, which cannot provide private environment secrets or deployment
branch policies, so the environment carries no protection there and the job
falls back to a Studio repository secret of the same name.

In a public repository, or once the plan supports private environments, create
`rubato-release` with a required reviewer and deployment limited to `main`, put
the secret in that environment and remove the repository secret. These are
owner setup instructions; the workflow does not change the plan or settings.
GitHub documents the [plan restrictions](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments).

Residual risk for the owner: the repository-secret fallback restricts token use
only in this workflow. Any workflow on a writable Studio branch can request
that secret. Its Rubato Contents write permission can alter repository code and
older mutable releases. The release runner uses a non-admin account on the
MacBook Pro. Any process running as that account can rewrite the archives
during the build, before digests are captured; no earlier persistent compromise
is required. The owner must trust Studio writers and all processes in that
account before adding the token. Environments do not isolate that machine.
Move builds to isolated hosted runners when billing permits as the upgrade path.

Enable Rubato release immutability in repository settings. The publisher
refuses versions at or below Latest or any published stable version, an existing
release or tag, and never replaces its assets. A failed upload leaves an inactive draft for owner inspection;
use a new version for a later attempt. Complete the Windows checks below for the
same candidate revision before choosing public publication.

Every push to main starts internal CLI build-ahead for that exact main SHA.
Internal admission accepts successful full main CI or the merged PR's candidate CI.
For a squash merge M of candidate head H, admission requires equal Git trees and
M's first parent as H's ancestor and exact tested main base. Candidate CI records
the fetched main SHA in a successful `Candidate base <SHA>` step, visible through
the run's jobs API. The commit's merged PR association supplies H; PR and job
lists are paginated. Missing associations or recorded-base evidence refuse.
Older revisions can use a successful full `CI` dispatch on main. GitHub's REST run
response does not expose dispatch inputs, so candidate identity uses the exact
`CI candidate <H>` title and H's run metadata.
The newest CI run for H must succeed with a successful `merge-gate`; a later
failure blocks admission. Formal dry runs keep the full main-CI requirement.
The installer uses the same internal-admission adapter, searches main's first 100
first-parent revisions newest first, and reuses successful or running main-push
internal candidates. It still requires a private draft prerelease for installation.
The hourly `CLI candidate freshness` check on Ubicloud measures the oldest
uncovered main push or merge using GitHub's server timestamps. After two hours,
it fails with main's SHA unless that update or a newer main update has a successful
or in-progress build-ahead. New merges do not reset the deadline. Queued runs do
not count. Two hours cover capacity wait, build and setup; committer dates do not
supply freshness evidence.

Green-main build-ahead, requested internal installs, formal dry runs and
private candidates use separate private CI concurrency groups. GitHub keeps one pending run per
group and replaces it when another arrives, even with `cancel-in-progress: false`.
Build-ahead must have its own group so it cannot cancel a pending internal install.
The single runner serializes Mac jobs. See GitHub's
[concurrency rules](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).
Builds wait up to 30 minutes for capacity. The 120-minute job budget covers that
wait, the existing 75-minute build step and 15 minutes for setup and cleanup.
CLI proof runs at 12:00 UTC, after the 07:00 macOS nightly's combined 270-minute
job budget. Internal candidates' x64 archive
receives native smoke; arm64 is build and packaging only until the owner's
version/doctor installation gate. Build job outputs capture each archive name
and SHA-256 before handoff. The private
publisher checks handoff bytes against those outputs and returns its draft's
release ID. Both native smokes and the public publisher download assets by that
ID and compare bytes to the build outputs. Downloaded checksums never supply
the expected digests.

The publisher captures Rubato main once, verifies both archive hashes, inventory,
legal notices and Studio SHA, then exports only Rubato's public install payload.
It checks installer-owned entry, notices and skill paths from the manifest.
Dry runs check remote version/immutability prerequisites without creating a
release. Real runs upload a draft, download and rehash every draft asset before
activation, and read the live release back to require immutability and the exact
asset digest set. A readback failure is a failed release job requiring owner
inspection, even though activation has already occurred.
The release contains the native archives, `pack.json`, `rubato-<version>.tar.gz`
and `SHA256SUMS`. The manifest records Studio's SHA as `tools[].sourceRevision`.
The private source checkout and build-input review provenance stay private.
Historical pack manifests and published releases are never edited. New manifests
use the current Rubato repository URL for carried pins.

## Check the Windows release candidate

Before releasing Studio code inside Rubato, run the ADL Windows checks against the
candidate revision and retain the conformance artifacts. The owner decided on
2026-10-11 to run private Windows checks by hand before release.

When hosted Windows billing is available, dispatch the unchanged suite:

```sh
gh workflow run scorm-adl-conformance-windows.yml --repo <private-ci-repository> --ref <candidate-ref>
```

Hosted uploads contain Praxity reports only. Installed-file inventories and manual
ADL UI evidence stay runner-local. Review the ADL-generated summary and detailed
logs from a private local run before making a full conformance claim; the hosted
artifact alone cannot support that review.

With no payment method and a $0 Actions budget, hosted dispatches cannot start.
On Windows, check out the candidate and the `scorm-adl-2026-05-12` ref of
the private CI asset snapshot into `adl-assets`. Install pnpm, Node 24.22.1 and
Java 8 as specified in the workflow, then run from the Studio checkout:

```powershell
pnpm install --frozen-lockfile
pnpm --filter @praxity/export-pipeline exec tsx scripts/build-test-package.ts scorm2004
.\scripts\scorm-adl-conformance-windows.ps1 -Suite both -AssetDir adl-assets -AssetRef scorm-adl-2026-05-12 -Mode install -Scorm2004PackagePath packages/export-pipeline/test-course-scorm2004.zip
```

These commands match the workflow's defaults. Installation diagnostics and the
manifest validator do not prove ADL UI suite conformance. Complete the required
interactive suite and include its logs with `-ManualUiEvidenceDir <logs-directory>`.
Review `adl-conformance-windows-artifacts/conformance-summary.json` before releasing.

## Historical desktop release notes

The rest of this page records how standalone desktop releases worked.

Write public release notes in [Praxity/desktop Releases](https://github.com/Praxity/desktop/releases).
Create a draft release for the candidate's exact tag before the desktop workflow publishes.
The public site reads those notes when it builds.

Use the exact headings `## English` and `## Français` at the start of a line.
Put a short summary and at least one of these sections inside each language:

| English | Français |
| --- | --- |
| `### New` | `### Nouveautés` |
| `### Improved` | `### Améliorations` |
| `### Fixed` | `### Corrections` |
| `### Changed` | `### Modifications` |

Omit empty sections in both languages. Every section you include needs its counterpart.
For example, notes with only `### Fixed` and `### Corrections` pass the check.
Keep download links and shared installer details above the language headings.
Write Markdown and have a person write or review the French.

The workflow checks the existing release body for the tag, including build-only candidates.
It looks up the tag, then searches one page of up to 100 releases for a matching
draft if the tag lookup returns 404. The check only reads GitHub.

The check warns when a language heading is missing, a language has no allowed
change sections, or a section lacks its counterpart. It names the missing heading
without quoting release content. It also warns if it finds no release or GitHub
returns an error. Warnings never block publication.

After publishing or editing notes, follow the site's
`context/studio-changelog.md` to refresh its snapshot and check both language pages.
