# Editor themes and panel accessibility

## Status

Accepted. Existing behaviour recorded during comment removal.

## Context

Course colours, editor chrome and accessible foregrounds have different owners. Substituting raw fills for corrected foregrounds can make controls or text illegible.

## Decision

- `packages/editor-core/src/lib/themes/oklch.ts`, `srgbToApcaY`: APCA-W3 intentionally uses simple 2.4 power-law linearization (not WCAG's IEC 61966-2-1 piecewise function).
- `packages/editor-core/src/lib/themes/resolve-theme.ts`, `deriveSectionPalettes`: Derive section palette colors from a theme's base colors. Each palette is a set of CSS custom properties that override the theme defaults within a <section> element. Text colors are auto-derived to meet WCAG 2.x 4.5:1 contrast ratio against the section background.
- `packages/editor-core/src/lib/themes/resolve-theme.ts`, `deriveSectionBackgroundOklch`: Both base and accent are achromatic, stay achromatic (e.g. Minimal)
- `packages/editor-core/src/lib/themes/resolve-theme.ts`, `deriveSectionSurface`: Use a larger lift for very dark backgrounds to ensure card boundaries are perceptible (target >= 1.3:1 surface-to-background contrast). At low L values, L+0.06 only produces ~1.15:1 due to luminance compression.

## Consequences

Preserve these constraints when changing this area. Sources are the named symbols and their explanatory comments at commit bed54f6, before this comment-only change. The [architecture guide](../context/architecture.md) describes ownership. Existing tests remain the behavioural gate; this record adds no new behaviour.
