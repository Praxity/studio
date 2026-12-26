# Editor themes and panel accessibility

## Status

Accepted. Existing behaviour recorded during comment removal.

## Context

Course colours, editor chrome and accessible foregrounds have different owners. Substituting raw fills for corrected foregrounds can make controls or text illegible.

## Decision

- `packages/shared-blocks/src/themes/oklch.ts`, `srgbToApcaY`: APCA-W3 intentionally uses simple 2.4 power-law linearization (not WCAG's IEC 61966-2-1 piecewise function).

## Consequences

Preserve these constraints when changing this area. Sources are the named symbols and their explanatory comments at commit bed54f6, before this comment-only change. The [architecture guide](../context/architecture.md) describes ownership. Existing tests remain the behavioural gate; this record adds no new behaviour.
