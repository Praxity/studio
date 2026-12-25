# 0065: Export and inspection boundaries

## Status

Accepted. Records existing behaviour, except `lesson-diagnostics.ts`, which records the decision to
make inspect report what export refuses.

## Context

Author inspection, preview and publication have different identity and content requirements.

## Decision

### src/main/course-file-response.ts

- `serveCourseFile`: Only captured artifact bytes reach this owner. Opaque-origin fonts and other
  CORS-mode resources need this exact, credential-free grant.
- `serveOpenedFile`: Transfer an admitted descriptor to the body, or close it if no body is opened.
- `serveOpenedFile`: destroy() closes even an autoClose:false FileHandle stream. Giving the stream
  sole ownership avoids a second close, and closes only after pending IO.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.

### src/main/export/accessibility-enforcement.ts

- `assertExportAccessibility`: Enforce source and animated-media accessibility against the exact
  block set handed to the packaging pipeline. This is deliberately main-process enforcement:
  renderer pre-flight state is useful feedback, but is not an authorization boundary. The
  enforcement decision must come from main-process-owned settings; export input is intentionally
  never consulted for an override.

### src/main/export/build-export-input-from-project.ts

- `ProjectLessonPreparation`: A host-owned, disposable preparation cache. Assets have their own
  admission.
- `lessonSource`: In-memory authoring source. It is never written back by export input building.
- `inheritWorkspaceSettings`: Trusted host policy. Server sessions disable all ancestor workspace
  reads.
- `manifestPolicy`: Read-only by default. Trusted writers must explicitly opt into persistence and
  recovery.
- `lessonFiles`: Host-only lesson selection; never serialized into learner output.
- `sourceRevisions`: Host-only captured source hashes, excluded from compiler manifests.
- `readProjectAssets`: PDF still uses publication's asset-reference guards, but only its selected
  images need bytes (resolved separately by resolvePdfAssets). Admit real paths through the shared
  filesystem policy; never invent missing assets.
- `readExportManifest`: Refuses when `course.yaml` lists a lesson that isn't in the course folder.
  The refusal belongs here and not in `readCourseManifestData`, which identity, edits, narration
  and review also use and which must keep working while a file is missing. `exportProject` makes the
  same check before identity admission, because the identity refusal would otherwise advise retiring the
  missing lesson's IDs.
- `missingAssetWarnings`: The export pipeline reports missing files by node ID, because it already
  matches references to assets when it chooses what to package. The CLI turns the IDs into lesson
  files and lines. The line is where the block starts, since the parsed tree has no position for a
  reference inside a block.
- `prepareIdentity`: The caller holds the same admission that issued this identity. Recorded commits
  reuse their durable reader projections instead of reconciling twice.
- `prepareIdentity`: Legacy source must be refused before I4 publication or persistence
  checks.
- `prepareIdentity`: Practice source refusals precede identity publication. A required container can
  be structurally unresolved and must still report its source-located practice error.
- `buildLessonInputFromProject`: Only explicit native PDF inputs carry grammar-captured distractor
  Content.
- `prepareCourseLesson`: Only explicit native PDF inputs carry grammar-captured distractor Content.
- `prepareCourseLesson`: Registries are lesson-local. Scope only selected custom definitions in the
  assembled input, retaining built-in defaults when a lesson overrides one.
- `retainedCourseLesson`: Admission still runs on every build. Bind preparation to exact source
  bytes, ID-bearing projections and all settings/narration inputs, including other lessons'
  narration targets. V8 bytes preserve undefined, Maps and RegExps without JSON collisions.
- `retainedCourseLesson`: Replacing the owner state prevents an in-flight preparation repopulating
  it.
- `buildAdmittedCoursePreviewInput` is a trusted host adapter called inside the project admission
  that issued its identity. This preview path uses the admitted identity without weakening the
  persistence and publication guards in `buildExportInputFromProject`.

### src/main/export/export-project.ts

- `typstExecutablePath`: Trusted host option; never accepted from renderer IPC.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.
- `temporaryRoot`: Trusted host workspace, never renderer input.
- `inheritWorkspaceSettings`: Trusted host policy; disable for project-rooted server sessions.
- `manifestPolicy`: Read-only by default; persistence requires explicit writer admission.
- `scorm12Storage`: Present for SCORM 1.2 exports, whose progress storage is capped.
- `exportProject`: Validate the captured course before lesson projection or PDF/HTML branching. The
  selective admission owner decides which diagnostics refuse output.
- `exportProject`: Flush progress before synchronous PDF source rendering, and admit pending
  cancellation before starting the native compiler.

### src/main/export/inspect-project-v1.ts

- `startLine`: Original file lines, 1-based and inclusive. Never character or byte offsets.
- `id`: Display identity; runtime tokens cannot anchor durable notes. Use ref within this snapshot.
- `InspectionNarration.unresolvedAnchor` retains the schema-1 legacy field. Grammar 4 narration
  instead uses `InspectionNarration.unresolvedTarget`, whose `id` and `role` identify the unresolved
  target.
- `blocks`: Flat preorder, including nested blocks; parentRef reconstructs the tree.
- `walkBlocks`: Structural paths survive identity overlays and removal of legacy ID rows.
- `walkBlocks`: Assessment prose is classified by its owning assessment projection. Rewalking
  renderer fragments would turn prompts and feedback into body text.
- `narrationLocations`: YAML node ranges refer to actual authored sidecar entries, including
  multiline scripts.
  Evidence: the code comment this replaced (commit bed54f6109aa4ae868c981f53233a5ee9c5afdd7); not
  independently verified.
- `projectDialogue`: Inspect a resolved dialogue model, including legacy adapter turns without a
  speaker. Source coordinates come from the authored G4 fence, not model ranks.
- `inspectProjectSnapshot`: A read-only identity overlay allocates runtime tokens. Only persisted
  identity contributes to the fingerprint of an unchanged authored project.

### src/main/export/inspect-project.ts

- `INSPECT_SCHEMA`: Experimental: block `data` mirrors the parsed grammar and may change between
  Studio versions. Consumers pin `schema` and treat unknown fields as opaque.
- `inspectProject`: Reads a project without writing to it. Export may add IDs and migrate identity
  sidecars; inspect uses preview identities instead, so a project that Studio has never saved gets
  fresh block IDs on each run while its line numbers stay stable.

### src/main/export/lesson-diagnostics.ts

- `resolvePublishableLessons`: Export and both inspect schemas decide here whether lessons are
  valid. The source decision is `identitySourceError`, which `identity init` also uses. Rules that
  need the whole course, such as `require-not-completable`, apply only to export and inspect,
  because recording identity doesn't publish anything. They read only listed lessons and shown
  pages, so a draft can't hide a mistake or cause a refusal in the course that learners get. Inspect
  checks each unlisted lesson by itself and warns. A lesson with a syntax or setting error still
  stops both, listed or not, because every lesson file gets recorded IDs.
- `item-visibility`: The course runtime shows and hides whole blocks, so `hide`, `visible` and a rule
  on one item or card back would leave the content on screen. Showing or hiding one item would need
  rules for the open tab, step counts, card progress, narration and scoring. Web exports and
  inspect refuse it instead. They also refuse a rule that requires an item or jumps to it, because
  an item has no published block that Next or the page list could find. PDF export leaves out an
  item or card back with `hide`, and the local preview still opens. A float is refused for the same
  settings and rules, because its image and text are published as separate blocks and nothing is
  left to hide. PDF export refuses `hide` and `visible` on a float too, because it would print the
  content.
- Inspect exits 1 for a lesson error that export refuses with no way to override it. It keeps exit
  0 and warns when files are missing, when narration has lost its block and when accessibility
  blocks export, because the lessons can still be read and other tools need that evidence.
- `preparationWarnings`: Inspect runs the publication step that export runs before it renders, so a
  refusal added to the pipeline reaches inspect without a second list. Assets aren't loaded. A
  required file that is missing becomes a warning and the step runs again, so it can't hide a later
  refusal.
- A refused export throws the same `LessonDiagnosticsError` as inspect, so both list every lesson
  error with its file, line and explanation in the advice language. Codes stay in the output because
  scripts and assistants read them.
- `inspect-refusals.test.ts` maps every grammar and practice code to a sample. A new code fails the
  type check until someone adds a sample that export and inspect treat alike.

### src/main/edit-cli.ts

- `runInspectReportingCli`: The reporting example is built by
  `packages/export-pipeline/src/scorm/xapi-choice-example.ts` from the same functions the player,
  course host and xAPI runtime call, never from a statement template or a live `XapiRuntime`.
  `apps/cli/` itself adds only the invented actor, statement ID and time. A private choice returns
  device-only before any option is resolved, so its output carries no question, option or
  statement. Evidence: `packages/export-pipeline/tests/xapi-choice-example.test.ts` compares the
  example with the statement a published page sends.
- The block inventory's `slug` decides publication: a choice whose `slug` is null sits on a hidden
  page or in an unlisted lesson, which course export omits, so the command refuses it. The locale
  is the lesson's resolved design locale, as export uses, never the raw `lang` frontmatter.
  Interaction identity is provisional when `target.ref.nodeId` is null, even when the course
  identity is saved.

### src/main/export/inspection-evidence.ts

- `assetInspector`: Only explicitly referenced project files are read. External URLs are never
  fetched.
- `inspect`: Leading slash is Studio's project-root asset syntax, not a host absolute path.

Sources: the named symbols and their comments at commit
`bed54f6109aa4ae868c981f53233a5ee9c5afdd7`, with the corresponding
interface tests in `apps/cli/src/` and browser and tooling tests in
`apps/cli/e2e/` and `apps/cli/scripts/`. Paths above are relative
to `apps/cli/`. These records preserve the existing rationale; they do
not establish new platform guarantees.

## Consequences

Changes to these owners must preserve the recorded admission, lifecycle and
platform constraints. Keep checks at their owning interfaces when refactoring.
