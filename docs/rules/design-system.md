# Design System Rules

## Token reference

Studio ships a local Read preview and optional review comments. The thin-canvas controls and `canvas-styles.ts` were retired on 2026-11-22.
The old editor's app themes and their colour tokens were deleted on 2026-12-23.
The native textarea and protected shadow controls were removed with the browser editor.
The editor's panels, settings pages and menus were deleted. Do not rebuild them.

Learner themes are resolved separately by
`packages/shared-blocks/src/themes/resolve-design-tokens.ts`. Review controls take their
colours from `packages/export-pipeline/template/review-comments.css`.

### Colors

| Context | Tokens | Purpose |
|---|---|---|
| Mantine components | `--mantine-*` | Learner islands |
| Learner output | `--praxity-*` | Course theme and layout |

### Text contrast

Readable text must meet 4.5:1 against its surface, or 3:1 for large text.
Meaningful icons and control boundaries need 3:1. Check both appearances and
actual rendered surfaces; a fixed gray shade does not establish contrast.

Use `c="dimmed"` for secondary Mantine text. Retained components must provide their own theme mapping for
`--mantine-color-dimmed` and `--mantine-color-placeholder`.
Badge text and meaningful badge boundaries need separate contrast checks.

### Spacing, shadows and radii

Use Mantine spacing, shadow and radius props for Mantine components. Reuse
existing review styles for review controls.

### Typography

Desktop chrome uses the system sans-serif stack. The source editor uses
`"SF Mono", "JetBrains Mono", "Fira Code", ui-monospace, monospace`.
Learner fonts and heading sizes come from the course design and shared resolver.

| Desktop size | Pixels at the default root size |
|---|---|
| `xs` | 12 |
| `sm` | 13 |
| `md` | 14 |
| `lg` | 16 |
| `xl` | 18 |

Use semantic heading levels with a visual size override where needed.
Do not derive content hierarchy from chrome font sizes.

## Rules

### Do

- Use Mantine component props for all styling: `p`, `m`, `gap`, `radius`, `shadow`, `color`, `size`
- Use `Stack` and `Group` for layout (not raw flexbox divs)
- Use `Paper` or `Card` for surface containers (shadows/radius come from theme defaults)
- Reference `--praxity-*` in learner CSS
- Reference `--mantine-*` vars in CSS files for component-level tokens

### Don't

- Don't use `style={{ }}` for spacing, colors, typography, or radii — use Mantine props
- Don't hard-code hex colors — use Mantine color references or CSS variables
- Don't hard-code px values for spacing — use Mantine spacing tokens
- Don't add shadows manually — use the `shadow` prop
- Use the current learner token names

### Exceptions (inline styles are OK for)

- Dynamic calculated values (e.g., `style={{ width: computedWidth }}`)
- One-off positioning (e.g., `position: absolute` with specific offsets)
- Canvas/diagram rendering with programmatic coordinates
- Animation keyframe targets

## Reference Products (design inspiration)

When building new surfaces or redesigning existing ones, use these as visual references:

| Surface | Reference | What to study |
|---------|-----------|---------------|
| Editor/canvas | Tally | Compact inline editors, content-first, minimal chrome |
| Dashboard/lists | Linear | Dense list views, filter bars, sidebar nav |
| Settings pages | Clerk | Toggle rows, form sections, clean hierarchy |
| Course detail | Vercel dashboard | Project detail views, tabs, settings within projects |
| Published output | Stripe docs | Clean reading, progressive disclosure, typography |
