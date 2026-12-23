# Grammar editor state and keyboard behaviour

## Status

Superseded. The grammar source editor these decisions covered was deleted. One of them still applies.

## Context

The editor kept source, native selection and collaborative state apart because recreating one to refresh another could lose text, caret state or collaboration history. Git history keeps the full record.

## Decision

- `packages/editor-core/src/components/LiveRegion.tsx`, `next`: Keep a queued result present before clearing for the next one. Each entry keeps its own language, urgency and focus delay.

## Consequences

Preserve these constraints when changing this area. Sources are the named symbols and their explanatory comments at commit bed54f6, before this comment-only change. The [architecture guide](../context/architecture.md) describes ownership. Existing tests remain the behavioural gate; this record adds no new behaviour.
