# 0001: Content identity evidence

## Status

Accepted. Records existing behaviour.

## Context

Identity resolution must preserve history when identical source, moved content and provisional read views overlap.

## Decision

### `packages/content-identity/__tests__/canonical-semantics.test.ts`

- Test "preserves pre-memo lesson metadata and complete root revisions": retain literal `describeDocument` outputs captured at commit `49089c1b4`, before semantic memoisation, so expected values stay independent of the current implementation.

### `packages/content-identity/__tests__/inline-projection.test.ts`

- Test "keeps every persisted descriptor byte from main for split choice descriptions": retain the complete literal descriptors, including `canonical`, `matchText`, `revisionContent` and ranges used by persisted identity and retirement.

### `packages/content-identity/__tests__/self-check-canonical.test.ts`

- Test "keeps existing I4 canonical bytes and hashes for every converted non-self-check fixture": adding reader-only records must preserve the literal canonical baseline of pre-existing descriptors.

### `packages/content-identity/scripts/history-replay.ts`

- `HistoryConversionProof`: The conversion archive retains this binding with its conversion evidence; it is not manifest authority.
- `replayHistory`: Resolve each transition independently from its complete previous snapshot, rather than carrying predictions from an earlier transition forward. The caller-supplied `HistoryCorpus.transitions[].pairs` labels are the expected old-to-new correspondence; missing labelled occurrences refuse replay. Verification: `packages/content-identity/__tests__/history-replay.test.ts`, tests "scores proven converted occurrences against independent labels through the resolver", "wrong author labels remain visible in the report" and "each transition gets its complete previous snapshot even after a lesson disappears".

### `packages/content-identity/scripts/replay-history.ts`

- `module initialization`: The CLI pins the canonical serialized transition labels to SHA-256 `d89c0815a83ec1f19a202a153df27cd1bc53f53d49291b22d155b667ad58df3e` and the ordered occurrence inventory to `8ba40ccd50e45decde237a8438c8b958f3ba671fd018a7b2b96b0df20f71d7c3`. It loads the corpus from the first argument and conversion proofs from the optional third argument or the adjacent `proofs/` directory. Changing expected labels requires a separately reviewed replacement corpus, never a local gate override. These hashes admit only the pinned input bytes; they do not independently verify the historical labels. The matching rule and its verification are defined by `replayHistory` and the named regression tests rather than an external evaluator.
- `module initialization`: Archive wrong/lost cases before checking the gate, including a failing result.

### `packages/content-identity/src/canonical.ts`

- `whitespace`: Unicode White_Space plus BOM, shared by descriptors, lexical scores and fragments.
- `serializeIdentity`: Field names recur across every node. Their escaped JSON tokens belong to this serialization only, so callers and later admissions cannot stale them.
- `semantic.body`: Code and math remain literal. The lexer owns their shielding.
- `describeDocument.visit.canonical`: Lessons/pages own metadata/title. Children have separate identities and revisions.
- `describeDocument.visit`: The inline compiler shields code, variables, glossary and other inline syntax from blanks.
- `describeDocument.type`: Offsets and fragment ordinals locate projections; their content matches identity.
- `lexicalScore`: L uses multiset token counts and Unicode scalar trigrams.

### `packages/content-identity/src/files.ts`

- `assertIdentitySnapshotNamespace`: Namespace checks also apply when a store binds an already validated snapshot to a head.
- `assertLegacyIdentitySnapshot`: Parsing the extension does not authorize the legacy matcher to consume it.
- `parseIdentityReadSnapshot`: Package-private parser for the read session's own graphs, never durable ingress.
- `hashIdentitySnapshot`: Plans and retained store records use the same canonical bytes and content address.
- `parseIdentitySnapshotRecord`: Fresh validated data. The retaining store owns this record and its canonical bytes.

### `packages/content-identity/src/mappings.ts`

- `invertIdentityMapping.pendingIds`: Restore prior pending status; a newly invalid draft still undoes to active.

### `packages/content-identity/src/merge.ts`

- `mergeIdentity`: Merge decisions are pure. The caller reads git and installs only a conflict-free result.
- `mergeIdentity.push`: A head must retain retirement history; absence cannot prove deletion.
- `mergeIdentity.lineage`: Numeric offsets shift after disjoint insertions. The merged parse owns order and spans; neither is evidence of a competing entity or content edit.
- `mergeIdentity.documentHashes`: This pool combines records from different source revisions. It cannot claim unchanged-file evidence from either branch, especially for duplicate siblings.
- `mergeIdentity.deleted`: Resolution returns heads for current documents only, so a deleted lesson's record gets its head from the merged paths. A deletion settles only when the other side left the lesson untouched or both sides retired all its content; three reviews of a wider rule found changes it missed, each of which gave kept content new IDs.
- `mergeIdentity.lost`: A deletion on one branch used to win silently over any change on the other that left the entity's own content alone, such as a move or a reorder. The kept text then got a new ID, and learners' saved answers stopped matching. The merge now refuses when it retires an ID and gives a new one to the same content in a place where the base or a branch had it. The rule compares the result, not the kinds of change, because three attempts to list the changes that count each missed some. Content alone wasn't enough: a new question with the same "Yes" and "No" options, or a new page with the same title, was refused when its branch hadn't recorded its IDs. Page titles and reader roles never count on their own, because a kept page also brings back its blocks. In a course with a deleted lesson, content alone still decides. Main completed no merge there, so the wider rule refuses nothing that used to work. Text reworded or moved while resolving the merge isn't found, nor is any change that its branch didn't record. The merge reads only the branches' identity files, so it can't tell an unrecorded second copy on the same page from the deleted text, and refuses it. Verification: `packages/content-identity/__tests__/course-merge.test.ts`, test "refuses a new ID for content one branch deleted and the merged course keeps", and `apps/cli/src/main/__tests__/identity-merge-deleted-lesson.test.ts`.
- `mergeIdentity`: Merge commits point at both real branch heads, never at the synthetic reconciliation input.

### `packages/content-identity/src/reconcile.ts`

- `fragments`: Block fuzzy continuation when ordered adjacent fragments of the same type jointly cover at least 95% of a donor, start before its 5% boundary and reach its 95% boundary. Include one-word tails and short donors in split/merge detection; no fragment may be reused. Verification: `packages/content-identity/__tests__/reconciliation.test.ts`, tests "short donors also reject exact contiguous split/merge coverage", "a repeated one-word tail still proves contiguous split/merge coverage" and "small fragments %j require a recorded survivor in both directions".
- `fragments.paths`: Repeated words may give a tail several possible positions. Memoize coverage instead of enumerating every path; monotonic sibling order forbids reusing a part.
- `matchSimilar.targets`: The target set limits accepted matches to the current depth; all unmatched descriptors still compete in the frozen matrix.
- `matchSimilar.oldSiblings.sort`: An absent pending record can share an ordinal and start with a shifted sibling.
- `matchSimilar.score`: Integer weights keep the inclusive .90 boundary exact when L=1 and A=0.
- `matchSimilar.otherOld`: Keep sub-threshold competitors. Filtering them first defeats the mutual margin.
- `matchSimilar.RELEVANT_SCORE`: A match needs .90 and a .15 margin, so a competitor below .75 can never change the result. Pairs under .74 are dropped, and `profileScore` skips the trigram comparison when token overlap alone rules a pair out. This keeps matching fast after large edits without changing any accepted match.
- `matchSimilar`: One machine epsilon compensates for subtraction at an exact .15 margin.

### `packages/content-identity/src/resolve.ts`

- `createIdentityPlan`: One plan owns its inputs. Nothing is retained between operations or file admissions.
- `createIdentityPlan.prepare.descriptors`: Callers own their copies; only this closure can supply prepared evidence to identity resolution.
- `resolveIdentity`: All decisions stay in memory. Hosts own reads, writes, locks and transaction durability.
- `isDurableIdentity`: Never-active records carry no learner history. Consumer metadata still protects an ID.
- `committedIdentityView`: The identity store may retain this view only after proving the complete committed store and sources. Recorded operation fates describe the previous edit, not a later unchanged admission.
- `createIdentityResolver`: Retain validated evidence privately. Callers still supply the complete document inventory.
- `createIdentityResolver.stable`: Pending or changed baseline records do not prove that an untouched head stays fixed.
- `createIdentityReadSession`: Hosts admit bytes before each call and revoke this session on admission errors.
- `createIdentityReadSession.resolveRead.provisionalNamespace`: An absent store has one provisional course namespace until the host installs it.
- `createIdentityReadSession.resolveRead.shown`: The admitted pre-write source proves these locations describe the same nodes.
- `createIdentityReadSession.resolveRead.matched`: These graphs exist only for matching the last read. They never feed the candidate.
- `createIdentityReadSession.resolveRead.allocateRuntime`: A held author snapshot still uses this retired locator.
- `createIdentityReadSession.resolveRead.corresponded`: Retired nodes received UUIDs in this write too; operation fates handle their removal.
- `createIdentityReadSession.prepareWrite`: Prepare under the write admission; publish only after installing these exact bytes.
- `resolve.parseSnapshot`: Only the private continuation call admits the session's own display graph.
- `resolve`: Surrounding placement evidence cannot promote a never-active copy over its donor.
- `resolve`: Copy evidence authorizes the donor's ordered subtree. No external ordinal matching.
- `resolve.resumesCut`: A mapped fresh subtree never steals an exact identity from its original.
- `resolve`: Lesson head path is namespace evidence, not a positional content identity.
- `resolve.currentByPath`: A deleted lesson's record does not occupy its file name. A copy saved under that name is still a copy, and another lesson may take the name.
- `resolve.add`: Keeping the old path proves a whole-file copy, even when the original was edited concurrently. Its descendants cannot compete for the original IDs.
- `resolve.renameDonors`: Whole-source evidence distinguishes simultaneous renames with identical metadata. A donor path still in the complete inventory is a copy, never a rename.
- `resolve`: An unchanged, uniquely identified file proves its entire ordered tree, including repeated siblings. Pending records still require explicit resolution.
- `resolve.matchExact`: Unique course-wide exact content and exact matches under already matched owners.
- `resolve.matchExact.sort`: Equal durable multiplicity preserves saved source order despite edits elsewhere.
- `resolve.matchExact`: Ordinals are allowed only for an entire unchanged sibling sequence with stable multiplicities.
- `resolve.matchExact.previous.sort`: Projections follow authored children; their shifted ordinals can overlap an absent child.
- `resolve.depths`: Owners precede descendants. Each sibling stage gets one frozen score/anchor matrix; consuming its winners never gives rejected siblings a second, weaker margin test.
- `resolve.conservedRenames`: Metadata-identical lesson roots can remain ambiguous even after every child has a conservative course-wide match. A complete conserved subtree proves the rename without relaxing any child score or choosing a positional winner.
- `resolve.candidateGroups`: An inverse's unplaced pending donor still makes restored copies ambiguous.
- `resolve`: Resolve durable owners before assigning their identical descendants.
- `resolve`: Keep as many IDs at their saved owner as possible before pairing moved copies.
- `resolve.priorGroups`: Placement evidence preserves source locations, but cannot settle an earlier external duplicate. Its provisional IDs and displaced donor remain pending.
- `resolve.contested`: Unique exact text took a saved ID wherever it was, so a copy took the ID of an original that had since changed, and learners' saved answers followed it. A saved node under another owner now keeps its ID only when its saved place is vacant. Otherwise the ID stays unmatched, and every writer refuses. The rule is narrow on purpose: refusing every moved block whose old page had anything new also refused moving a paragraph and writing another. A block that stays on its page is exempt, because putting a saved question in an accordion beside a new one is an ordinary edit. A copied container whose original wrapper is gone, and a page duplicated inside its lesson, still take the saved IDs. Verification: `packages/content-identity/__tests__/contested-identity.test.ts` and `apps/cli/src/main/__tests__/identity-contested-copy.test.ts`.
- `unclearLessons`: A lesson kept its ID by file name, so inserting or swapping lessons silently gave lesson, page and question IDs to another lesson. When another file holds as much or more of the saved text, the lesson ID now stays unmatched and every writer refuses. Matching lessons by their text was tried twice and still moved answers between lessons that share pages, so this rule only refuses. A tie counts as doubt. A file that still holds all its own saved text can't be the other file; without that, moving a page between short lessons was refused. An exact rename stays automatic. Some edits that kept their IDs now stop when made in one go: copying a lesson and only adding to the original, giving two lessons with the same pages new titles, moving half or more of a lesson to a new file or to one that also lost saved text, exchanging pages between short lessons, and renaming a file while editing it. Only the lesson's own ID is released, so `--rederive` keeps whatever else still matches. `mergeIdentity` is unaffected. Verification: `packages/content-identity/__tests__/contested-identity.test.ts` and `apps/cli/src/main/__tests__/identity-lesson-order.test.ts`.
- `resolve.MIN_REWORDED_LEXICAL`: Moving a paragraph and writing another is an everyday edit, so plain text competes only when it still resembles the saved text. No existing threshold means this: `.80` and `.90` decide reuse of an ID, while `.50` decides whether two texts may share an origin. A copied paragraph whose original is reworded further still takes the ID.
- `resolve.vacatedLesson`: Renumbering puts another lesson's pages at a saved path. Pages may leave when nothing saved there remains, exactly or at the reuse threshold.
- `resolve.pendingDescriptors`: Pending descendants invalidate their export owner, even if that owner's parse was valid.
- `resolve.savedOrders`: Keep one complete saved order through a copy-count change, rather than mixing absent donors' old ordinals with their unchanged siblings' shifted positions.
- `resolve`: Retain records absent from current source. Invalid parses cannot prove deletion.
- `resolve`: Without operation evidence, an absent lesson remains reviewable rather than disappearing.
- `resolve`: Retained descendants of a moved parent belong to its new lesson, at every depth. The pass repeats until nothing moves, because records are visited in ID order and a part can come before its own parent.

### `apps/cli/src/main/identity-store.ts`, deleted lessons

- `resolveAdmittedCourseIdentity.headLessons`: The store keeps a deleted lesson's record so that its IDs are never used again, and every record needs a file name of its own. When another lesson takes the deleted lesson's file name, the old record's name becomes `retired-<lesson ID>.prax`. No such file exists, and the format does not change. Verification: `apps/cli/src/main/__tests__/identity-reused-lesson-name.test.ts`.

### `packages/content-identity/src/types.ts`

- `IdentityNode.canonicalVersion`: Absent for legacy descriptors. Writers still emit the legacy format by default.
- `IdentitySnapshot.courseId`: Required namespace guard, including snapshots read without their heads.
- `CanonicalDescriptor.path`: Tree child indexes; virtual blanks and reader parts append after real children.
- `CanonicalDescriptor.revisionContent`: Full subtree semantics, independent of its matching descriptor.
- `CanonicalDescriptor.readerRole`: Reader projections with no separate source-tree node.
- `IdentityOperation.placements`: Binds result identities to the resulting parse, guarded by file revisions.
- `IdentityOperation.inverse`: History restores recorded IDs, including retired IDs, without reallocating.
- `IdentityDependencies.allocateRuntimeId`: Optional read-view allocator; returns rt- followed by 32 lowercase hex characters.
- `IdentityDependencies.digest`: Synchronous SHA-256 of UTF-8 text. Hosts supply the implementation.
- `ResolveIdentityInput.activeHistoryIds`: IDs active in validated history, plus IDs protected by author artifacts. Omit to keep all IDs durable.
- `ResolveIdentityInput.course`: Omit only for a new namespace or recovery from validated snapshots.
- `ResolveIdentityInput.priorHeads`: Snapshot lessonId is the lesson-head filename stem.
- `ResolveIdentityInput.mergeBase`: Validated history for operation. Identity resolution never chooses between branch heads.
- `ResolveIdentityInput.readerRoles`: Include the grammar reader's virtual parts. Inferred from prior role records.
- `IdentityReadView`: Display identity only. No heads, snapshots or operation mappings can be persisted.
- `IdentityReadView.correspondence`: Author host state only, never durable lineage or operation authority.
- `IdentityMergeResult.resolution`: No writable result exists until every conflict is resolved.

Sources: the corresponding comments and implementations at commit `bed54f6109aa4ae868c981f53233a5ee9c5afdd7`, and the regression cases in `packages/content-identity/__tests__/`.

## Consequences

Changes to these boundaries must preserve the recorded distinctions and their existing regression coverage. Removing source comments does not change these contracts.
