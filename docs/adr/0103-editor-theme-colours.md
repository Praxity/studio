# Editor themes and panel accessibility

## Status

Accepted. Existing behaviour recorded during comment removal.

## Context

Course colours, editor chrome and accessible foregrounds have different owners. Substituting raw fills for corrected foregrounds can make controls or text illegible.

## Decision

- `packages/editor-core/src/lib/themes/normalize-design-variants.ts`, `normalizeDesignVariants`: `glossaryPage` survives an archetype change. Do not reset it from a navigation preset with `BOOLEAN_NAV_KEYS`.
- `packages/editor-core/src/lib/themes/normalize-design-variants.ts`, `normalizeDesignVariants`: Default enum-valued navigation keys from the archetype preset, as for boolean navigation keys. Reading the global default table here meant a `slides` course silently resolved `navProgressStyle: "bar"` instead of the preset's `"dots"`, so CourseViewer never rendered ProgressDots at all, the dots were absent from the DOM, not hidden by CSS.
- `packages/editor-core/src/lib/themes/normalize-design-variants.ts`, `normalizeDesignVariants`: Pairing migration reads persisted fields before palette defaults are merged.
- `packages/editor-core/src/lib/themes/normalize-design-variants.ts`, `normalizeDesignVariants`: Remove the retired `showBrandingPill` setting from normalized state. Old .prax files may carry it; later saves must not restore it.
- `packages/editor-core/src/lib/themes/normalize-design-variants.ts`, `normalizeDesignVariants`: Defaults for unset nav keys come from the archetype's preset. Filling sidebar defaults here reads as explicit author overrides downstream and silently cancels `navArchetype` (e.g. frontmatter-only `slides`).
- `packages/editor-core/src/lib/themes/normalize-design-variants.ts`, `normalizeDesignVariants`: Defaults belong to the effective navigation resolver, not authored lesson data. Materializing them here would override course settings on any later design edit.
- `packages/editor-core/src/lib/themes/oklch.ts`, `srgbToApcaY`: APCA-W3 intentionally uses simple 2.4 power-law linearization (not WCAG's IEC 61966-2-1 piecewise function).
- `packages/editor-core/src/lib/themes/resolve-theme.ts`, `deriveSectionPalettes`: Derive section palette colors from a theme's base colors. Each palette is a set of CSS custom properties that override the theme defaults within a <section> element. Text colors are auto-derived to meet WCAG 2.x 4.5:1 contrast ratio against the section background.
- `packages/editor-core/src/lib/themes/resolve-theme.ts`, `deriveSectionBackgroundOklch`: Both base and accent are achromatic, stay achromatic (e.g. Minimal)
- `packages/editor-core/src/lib/themes/resolve-theme.ts`, `deriveSectionSurface`: Use a larger lift for very dark backgrounds to ensure card boundaries are perceptible (target >= 1.3:1 surface-to-background contrast). At low L values, L+0.06 only produces ~1.15:1 due to luminance compression.
- `packages/editor-core/src/styles/editor-tokens.css`, `:root[data-praxity-chrome-theme="light"] [data-praxity-chrome]`: Frame tokens belong to admitted editor chrome, never to course content.
## Consequences

Preserve these constraints when changing this area. Sources are the named symbols and their explanatory comments at commit bed54f6, before this comment-only change. The [architecture guide](../context/architecture.md) describes ownership. Existing tests remain the behavioural gate; this record adds no new behaviour.
