# Source operations

`@praxity/operations` plans grammar 4 edits without reading or writing files.
Hosts supply the current identity resolution, a UUID allocator and SHA-256 over
UTF-8 text. Source edits, identity mappings, evidence and guarded exact inverses
return together. The operation service owns durable writes.

The [operation reference](../../docs/prax-format/reference/operations.md)
defines requests, arguments, owned ranges, identity fates and refusals.
Contract types belong to `packages/grammar/src/operations/contract.ts`.

Run `pnpm --filter @praxity/operations test`. Public-interface tests cover item
and column operations, schema-declared conversions, wrapping, merge, replacement,
escaping drafts, stale guards, mixed line endings, descendant identity and exact
inverse edits. Four 1,000-seed structural gates cover the core registry, item/column operations and
conversion/wrap/merge/replace operations and multi-file cut/paste/page operations. The converted leadership and toolkit corpus supplies
an additional byte and inverse-edit gate.

Edited descendants use content-identity's exact matching and reconciliation
kernel. The O2 gate adds 1,000 seeded edits covering similar descendants,
below-threshold rewrites, recorded copies and external unresolved duplicates.
Every case checks complete mappings, unchanged bytes and exact inverse edits.

`editInline` accepts guarded token ranges on one or more node targets. Link text
and destinations change separately through the existing URL policy. Glossary
definitions resolve to their definer, and rename-one or rename-all keeps authored
formatting across the course. Glossary requests bind every lesson revision.
The inline 1,000-seed gate checks owned ranges, UTF-8 bytes, complete identity
fates and exact inverse edits. Converted-course fixtures cover LF, CRLF and mixed endings.

Cut, paste and page edits return one result with every participating file's base
revision. `clipboard` is the next cut record; `clipboardText` supplies source for
editor Copy and Cut. Persist the cut record with source and identity through T1.
A matching cut paste keeps all IDs; later pastes allocate. A mismatched paste
leaves the cut waiting. Editor Copy, another Cut and Discard retire the old cut.

Each result's `inverse` records the edits, mapping and guards that describe the
original bytes. This package applies no inverse and performs no file I/O.
