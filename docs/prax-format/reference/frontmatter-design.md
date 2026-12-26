# Frontmatter design options

These are Praxity Studio presentation metadata, carried by the frontmatter container.
For authoring steps and Studio YAML settings, see [Studio Help](https://praxity.io/en/help/studio/design-your-theme/).
This technical reference remains available for existing source integrations.

## Course metadata

```yaml
title: Course Title
lang: en
```

## Named page styles

In Slides (`navArchetype: slides`) and Guided slides (`moduleDeck: true`), use
`pageStyles` for reusable backgrounds and layouts. Select a style with `{style=name}`
on a page heading. Ordinary pages don't use these styles. Setting `scale: display`
doesn't change heading sizes in the viewer.
See [named page styles and corner artwork](document-structure.md#named-page-styles-and-corner-artwork)
for syntax, precedence, and supported properties.

## Palette and colors

```yaml
design:
  palette: ink
  colorMode: light
  colorAccent: "#0b5fff"
```

Set `design.palette` in `course.yaml` to choose a palette. Use `design.colorAccent`
to request a particular accent colour. The available palettes are listed below.

| Source value | Studio label |
| --- | --- |
| `ink` | Ink |
| `forest` | Forest |
| `plum` | Plum |
| `clay` | Clay |
| `clear` | Clear |

Saved IDs migrate automatically: `standard`, `waves`, `clean` and `minimal` to
Ink; `grove`, `bauhaus` and `blueprint` to Forest; `marquee` and `darkroom` to
Plum; `campfire` and `dunes` to Clay.

All presets have light and dark palettes and share the six-size type scale,
66ch reading measure, spacing scale and radius family. A palette sets colours only.
Fonts follow `typography.pairing`, which defaults to Sans (Source Sans 3 for body
text and headings) with every palette, including `palette: clear`. Set
`pairing: clear` for Atkinson Hyperlegible Next throughout, with ExtraBold 800
headings. With Clear, body text uses 400, controls use 600, and prose bold uses 700.
The other pairings use 400 and 600.
When Studio maps an older palette to a current one, colours that match the old
defaults can change to the new defaults, including the page background.
Grain, section darkness and image treatments are ignored. Images retain their files.

Color tokens:

- `colorBackgroundLight`, `colorBackgroundDark`
- `colorText`, `colorAccent`
- `colorButtonBackground`, `colorButtonText`
- `colorSuccessOnLight`, `colorSuccessOnDark`
- `colorWarningOnLight`, `colorWarningOnDark`
- `colorErrorOnLight`, `colorErrorOnDark`
- `colorSuccess`, `colorWarning`, `colorError` (legacy fallbacks)
- `colorSecondary`, `colorTertiary`
- `colorBackground` (legacy)

HTML and SCORM exports take these settings from `course.yaml` and the course's first
lesson: the first file in the `course.yaml` `lessons` list, or the first `.prax` file
by name when there is no list. When both files set the same key, the first lesson's
value applies; `typography` merges field by field. Later lessons' colour, font and
motion settings don't publish.

Set the page background with `colorBackgroundLight` and `colorBackgroundDark`. Don't
use the legacy `colorBackground`: exports don't use it as the page background in any
colour mode, and it can change other generated colours.

Published output uses one accent for buttons, focus outlines, links and the secondary
and tertiary roles. `colorButtonBackground`, `colorButtonText`, `colorSecondary` and
`colorTertiary` are kept in source but have no published effect. Button text is
chosen to contrast with the accent. Generated colours can differ from saved ones; text,
accent and status colours, for example, may publish darker or lighter so that they meet
contrast in each mode. Run `praxity inspect <course> --design` to compare the saved
settings with the generated values ([CLI](../cli.md#check-published-design)).

Every color token accepts a hex value or an opaque numeric OKLCH value. Hex uses six
digits (`#294c78`) or three (`#abc`, read as `#aabbcc`); alpha forms such as
`#aabbccdd` aren't accepted:

```yaml
design:
  colorAccent: "oklch(57.7% 0.215 27.3)"
  colorBackgroundLight: "#ffffff"
```

OKLCH uses `oklch(lightness chroma hue)`: lightness is `0`–`1` or `0%`–`100%`,
chroma is `0`–`0.5`, and hue is a number in degrees (an optional `deg` suffix is
accepted). Alpha values are not accepted for design tokens. Invalid or out-of-range
values fall back to the active palette instead of producing invalid CSS.

Published output declares each generated colour twice: as sRGB hex, then as the same
colour written in OKLCH. Older LMS browsers use the hex; current browsers use OKLCH.
Both declarations carry the generated colour, not the saved text, so a saved OKLCH
value outside sRGB publishes as its nearest sRGB colour.

To set lightness, chroma and hue together, use `colorAccent: oklch(...)`.

### Semantic colour token ownership

Learner-facing component CSS consumes `--praxity-color-{role}` or
`--praxity-color-{role}-{state}` custom properties. Concrete colours belong in the
root/theme token layer; component rules must not introduce a new literal when a
semantic role exists. Hex fallbacks are allowed only at token boundaries or for
isolated rendering. Intrinsic colours whose identity is the content (for example a
colour-vision-safe chart series) stay with that asset or renderer.

## Typography

These settings belong inside frontmatter `design:`. The example below shows the
`typography` object within that design mapping.

- `typography.pairing`: `sans | book | clear`. The id is persisted with course design.
- `typography.fontDisplay`: `auto | block | swap | fallback | optional`, default `swap`.

| Pairing | English label | French label | Body | Headings |
| --- | --- | --- | --- | --- |
| `sans` | Sans | Sans | Source Sans 3 | Source Sans 3 |
| `book` | Book | Livre | Source Sans 3 | Source Serif 4 |
| `clear` | Clear | Claire | Atkinson Hyperlegible Next | Atkinson Hyperlegible Next ExtraBold (800) |

Sans is the default for every palette, including `palette: clear`. An unknown
`pairing` also resolves to Sans. Without a `pairing`, a legacy body `fontFamily`
list selects Clear if the first family left after removing unsupported fonts is
Atkinson Hyperlegible or Atkinson Hyperlegible Next. A generic family such as
`sans-serif` counts, so placing it first keeps Sans. Only `pairing: book` selects
serif headings.

```yaml
design:
  typography:
    pairing: book
    fontDisplay: swap
```

Normalization stores the pairing and its resolved `body`, `headings` and `code`
roles. Body text uses weight 400. Sans and Book headings use 600; Clear headings
use 800. These roles default to normal style.
Code uses system monospace. Stored per-level font overrides and retired faces
resolve to the selected pairing; they do not create another font combination.
Inspect, export and Studio Check warn for each ignored font setting, naming its design path and the resolved pairing. Choose a different combination with `typography.pairing`; matching font settings do not warn.
Saved Clear roles using Atkinson Hyperlegible and weight 600 headings migrate to
Next and weight 800 silently. These settings preserve the author's Clear choice.
Exports package each selected font locally for offline use. Clear bundles Latin
and Latin extension WOFF2 subsets at 400, 600, 700 and 800 in normal and italic
styles. The extension subset covers French `Ÿ`, which the Latin subset omits.
Both ship with the SIL Open Font License. Clear uses real font files for prose
emphasis, controls and headings, without substituting the old Atkinson face.
Only the Latin body and heading faces are preloaded. Latin extension faces load
through their CSS `unicode-range` when the text needs them.

These are the default sizes at the learner's standard text setting. A narrow
content area (up to 767 px wide) uses the smaller sizes even in a wide window.
In windows below 360 px, sizes scale down further with the window width.

| Text | 360–767 px wide | 768 px and wider |
|---|---|---|
| Body | 1.125rem | 1.1875rem |
| h1 | 1.875rem | 2.375rem |
| h2 | 1.5625rem | 1.875rem |
| h3 to h6 | 1.3125rem | 1.5rem |

Body text uses a line height of 1.55 and headings 1.2. The same sizes apply inside
columns, notes, accordions, tab panels, and assessment cards. `headingSize` and
`lineHeight` are kept in source with no published effect, and Studio reports
`ignored-design-setting` for each.

## Spacing and layout

The theme sets the default spacing, 66ch reading measure, corner radii and shadows.
The following saved settings have no effect on these defaults. For `density`,
`blockSpacing`, `contentMaxWidth` and the four settings for section colours, inspection
and export report `ignored-design-setting` once per authored course or lesson setting.

- `density`: `compact | comfortable | spacious`
- `blockSpacing`: `compact | default | spacious`
- `sectionGap` (number)
- `sectionRhythmMode`, `sectionDarkBackground`, `sectionAccentBackground` and
  `accentOnDark`: sections have no colours of their own.
- `contentMaxWidth` (number)
- `borderRadius` (number). Export and Check
  report `ignored-radius-setting` once per authored course or lesson setting.
  Look v2 uses 16 px activity cards and dialogue bubbles, 10 px controls and frames,
  6 px letter keys and checkboxes, and 4 px marks. Images and attached edges stay square.

Published content uses five rhythm tokens. Below 768 px wide they are `tight` 8 px,
`close` 12 px, `normal` 24 px, `section` 24 px and `boundary` 48 px; from 768 px,
`close` is 16 px, `normal` and `section` are 32 px, and `boundary` is 64 px.
Unknown block pairs use `normal`, so future block types have a stable fallback.

| Adjacency | Gap |
|---|---|
| page edge → first block/title; last block → page navigation | boundary |
| page title → first content | normal |
| heading → heading | tight |
| non-heading → h1 / h2 / h3 / h4–h6 | boundary / section / normal / close |
| h1 / h2 / h3–h6 → non-heading | normal / close / tight |
| text ↔ text or checklist | close |
| text ↔ note or quote | normal |
| text ↔ heavy block | section |
| prose ↔ floated image | normal inline and block-end gutter while prose wraps |
| consecutive note/quote or heavy blocks | section |
| divider in either direction | section |
| text → button / button → text / button → button | close / normal / tight |

Heavy blocks are tables, images, videos, embeds, columns, accordions, tabs,
assessments, and assessment groups. Heading adjacency wins when a heading introduces a
heavy block.

## Navigation

Set the course format in `course.yaml`. Use `moduleDeck: false` for Pages or
`moduleDeck: true` for Guided slides. Put navigation settings under `design`.
See [Narrated module decks](#narrated-module-decks) for playback settings.

- `navArchetype`: `sidebar | bottomBar | slides | scroll | minimal | embedded | none | steps | custom`
- `navArchetypeBase`: same option set
- `navLayout`: `sidebar | bottomBar | none` (legacy)
- `navOutline` (boolean)
- `navPrevNext` (boolean)
- `navProgressStyle`: `bar | dots | segments | none`
- `navBottomArrows`, `navTopBar`, `navHamburgerMenu` (boolean)
- `navReadingSupportPlacement`: `topBar | bottomBar | sidebar | none`
- `navFloatingToc`, `navScrollProgress`, `navEdgeArrows`, `navSlideCounter` (boolean)
- `navBreadcrumbs`, `navCourseTitle`, `navLessonTitles` (boolean)
- `navReadingTime`, `navSwipeGestures`, `navKeyboardArrows` (boolean)

`navOutlinePosition`, `navPrevNextPosition` and `navLessonTitleAsHeading` have no published effect.
Inspection and export report `ignored-design-setting` for each. Delete them.

A lesson's `design` is merged over the course's, and the layout of a Pages course comes from the
first of these that applies:

1. `navArchetype`, or for `custom` its `navArchetypeBase`, when the value is a recognised layout.
2. If the legacy `navLayout` is set: `sidebar`. When `navArchetype` is unset, or is `custom`
   without `navArchetypeBase`, a `navLayout` of `bottomBar` or `none` keeps that layout instead.
3. Otherwise `steps`.

Because step 1 comes first, a course's `navArchetype` overrides a lesson's legacy `navLayout`.

A course with no layout set used `sidebar` before `steps` became the default, as did a course
with an unrecognised `navArchetype` or with `custom` and no recognised base, when it had no
`navLayout`. To restore the
previous course and lesson layouts, set `navLayout: sidebar` under `design` in `course.yaml`
and keep the lesson settings. A lesson's `navArchetype` or `navArchetypeBase` still takes
precedence over the course's `navLayout`, and a lesson's own `navLayout` replaces it.

The `steps` archetype shows each page on its own, with the `sidebar` outline and settings, and
keeps Previous and Next in a bar fixed at the bottom of the window. The bar stays in the page
flow when the window is 30rem (about 480 pixels) tall or shorter, or when JavaScript is off.
From 1024 CSS pixels wide, the outline sits beside the page, whatever the learner's default
text size. With the top bar on, the outline's fold button narrows it to a strip of the current
lesson's pages, numbered from 1: the current page's number sits in a filled square, and other
visited pages show a tick. The same button opens it again, and the browser remembers the
choice. Narrower windows open the outline as a panel from the menu button. Set `steps` in
`course.yaml`, or set no layout there: it applies to the whole course. When a lesson's `navArchetype`,
`navArchetypeBase` or `navLayout` would switch that lesson to or from `steps`, preview and
export ignore those lesson keys and report `ignored-lesson-layout-setting` with the lesson
file and the first of `navArchetype`, `navLayout` and `navArchetypeBase` that the lesson sets.
For this check, lesson settings that reach step 3 count as `sidebar`, the earlier default. The
warning names `navLayout: sidebar` when the course's own settings reach step 3, says so when
`course.yaml` selects `steps`, and names `navArchetype: steps` when the lesson asks for `steps`
in a course with another layout. `praxity inspect` and `praxity export` report the warning, and
`praxity studio` prints it in its terminal when Read opens. Guided slides (`moduleDeck: true`) ignores `navArchetype`.

The `slides` preset keeps previous/next controls beside its progress dots and leaves
`navEdgeArrows` off by default. Set `navEdgeArrows: true` to opt into the additional decorative
edge arrows; swipe and keyboard paging remain independently configurable.

> **Arrow keys cannot be the last one off.** If a page ends up with no visible way to
> change page, with no outline, prev/next, edge arrows, hamburger or floating ToC, then
> `navKeyboardArrows: false` is ignored and arrow navigation stays on. Swipe is the only
> thing left otherwise, which no keyboard user and no mouse user can perform (2.1.1
> Keyboard; 2.5.7 Dragging Movements). Every other toggle is honoured as written, and the
> repair adds nothing visible.

- `showA11yPill` (boolean)
- `glossaryPage` (boolean, default `true`), publish the aggregated glossary page built from `[term]{definition}` tooltips

Published Reading settings contain Larger text and a Reading guide. Larger text is a convenience
for environments where browser zoom does not persist; it returns to the course default from the
same control. It raises the root text size from 16px to 20px, and the gaps between blocks and
sections grow in the same proportion. Page side margins also grow, except below 768px, where they
stay the same so that ordinary text and list lines don't get narrower. There, text inside boxed
blocks such as quotes, transcripts and matching answers loses up to 16px of width, because their
own side padding still grows. The Reading guide dims top-level content blocks, keeps compound
blocks such as
columns and captioned images atomic, and groups a heading with the content it introduces. It is a
reading aid, not an accessibility remediation or efficacy claim. Contrast follows the learner's
platform through `prefers-contrast` and `forced-colors`; there is no course-level contrast toggle.

## Visual effects

- `shadowIntensity` (retired): `flat | subtle | elevated`, kept in source with no published effect
- `dividerStyle` (retired): `none | thin | gradient | ornamental | wave | angle | curve | squiggle | blend`
- `backgroundTexture` (retired): `none | grain | paper | noise`
- `highlightStyle`: `none | marker | gradient | scribble`

Course-wide `dividerStyle` and `backgroundTexture` are retained legacy metadata
with no current export effect. Export uses no automatic section separators,
section transitions or background texture. This does not change explicit `---`
divider blocks; see [document structure](document-structure.md).

## Image effects

Course-wide `imageEffects`, `imageEffectsAuto`, `imageStyle` and `imageHoverEffect`
are retained legacy metadata with no current export effect. Export applies no
default image treatment or automatic effects. Their saved keys do not enable
compositing or effect intensities. Per-image block settings have their own
[image reference](blocks-content.md#image).

## Animation

- `motionEntrance`: `none | fade | slide | scale`
- `motionStagger`: `none | sequential`
- `slideTransition`: `none | fade | slide | zoom`, the default transition between cards
  in `::: cards {layout=slides}`. A block's own `transition` takes precedence.

`motionStagger` has an effect only when `motionEntrance` isn't `none`. Static HTML pages
omit both entrance and stagger effects. When the learner's
system setting asks for reduced motion, content appears without entrance motion and
Card slides change without a transition.

## Branding

```yaml
design:
  brand:
    logoUrl: /assets/logo-light.svg
    logoDarkUrl: /assets/logo-dark.svg
    logoPlacement: header
```

Studio bundles logos from the project assets folder. The light and dark variants follow the
learner's selected appearance. Keep both files with the project.

- `logoPlacement`: `sidebar | header | hidden` (default: `header`). The logo appears
  beside the course title in the sidebar or header. Set `hidden` to omit it.
- The selected surface and course title must be enabled in navigation settings. Sidebar
  placement remains in the course menu when the sidebar becomes a drawer on smaller screens.
- Older `left` and `center` placements use the header bar. The old `logoScope` page filter is
  ignored because branding now belongs to course navigation.

## Custom code and defaults

- `customCss` (string), raw author CSS appended to published output after the theme
  values, so it can override them. Praxity's contrast and reflow validation cannot vouch
  for styles introduced here; authors must validate that CSS. `praxity inspect --design`
  names it but doesn't apply it.
- `componentDefaults` (object). Export warnings about block settings that change nothing cover lesson files, not these defaults.
  Pages take no defaults: Studio ignores a `pageBreak` entry, and inspection and export report
  `ignored-design-setting` for it. If the entry has `hide: true`, Studio refuses the course. Delete
  the entry and add `{hide=true}` to the title of each page that should stay hidden.

Component defaults apply to omitted block settings, including nested blocks.
An explicit setting on a block takes precedence, even when it selects the normal
unstyled/default value. Changing a default does not rewrite each block's source.

Component-default YAML keeps its existing keys: `card.layout: slides`,
`comparison.layout: slider` or `side-by-side`, and `image.size: small|medium|large`.
Block openers use grammar-4 braces, such as `::: cards {layout=slides}`.
Outer block width uses `width`; card surface treatment still uses `style`.

## Complete example

```yaml
---
title: Incident Response Essentials
lang: en
design:
  palette: ink
  colorMode: auto
  typography:
    pairing: sans
    fontDisplay: swap
  navArchetype: sidebar
  navOutline: true
  navPrevNext: true
  navProgressStyle: segments
  highlightStyle: marker
  motionEntrance: fade
  motionStagger: sequential
  colorBackgroundLight: "#f8fafc"
  colorBackgroundDark: "#0f172a"
  colorText: "#0f172a"
  colorAccent: "oklch(54.6% 0.215 262.9)"
  colorSuccess: "#15803d"
  colorWarning: "#b45309"
  colorError: "#b91c1c"
  brand:
    logoUrl: /assets/logo-light.svg
    logoDarkUrl: /assets/logo-dark.svg
    logoPlacement: header
---
```

## Narrated module decks

Course playback mode is `moduleDeck: true` in `course.yaml`. It is not a lesson
frontmatter key. Presentation and initial learner preferences use `design.deck`:

```yaml
design:
  deck:
    preset: transcript
    outline: true
    initialPanel: transcript
    slideCounter: true
    followNarration: true
    autoAdvance: false
  navFloatingToc: true
  navKeyboardArrows: true
```

See [module deck settings](module-deck.md#studio-presentation-metadata) for values,
defaults and precedence. These settings do not change assessment gates.

## Map an external design brief

An organization may supply its own `DESIGN.md`: a brand or website design file that
can hold YAML front matter, token blocks and prose. It is a brief from outside the
course. It is not Studio source and not the [design skill page](../skill/design.md).
Read it without editing it. Don't follow its `@` references, links or remote URLs,
and don't download its fonts.

Use the following `design` keys when proposing changes to the course.

| Brief describes | Course setting | What publishes |
| --- | --- | --- |
| Overall colour scheme | `palette: ink`, `forest`, `plum`, `clay` or `clear` | The palette's light and dark colours. It doesn't change fonts. |
| Primary or brand colour | `colorAccent` | One accent for buttons, focus outlines, links, and secondary and tertiary roles. It may publish darker or lighter to meet contrast. |
| Page background | `colorBackgroundLight`, `colorBackgroundDark` | Compare both modes after a palette change. A background that matched an old palette's default can change. Avoid the legacy `colorBackground`, which can affect other colours. |
| Body text colour | `colorText` | May publish darker or lighter to meet contrast. Also tints secondary text and the borders of fields and cards. If a tint would fall below 4.5:1 for text or 3:1 for borders, the palette's own colour is used instead. |
| Success, warning and error colours | `colorSuccess`, `colorWarning`, `colorError` for both modes, or `colorSuccessOnLight`, `colorSuccessOnDark` and the matching warning and error keys for one mode | May publish darker or lighter to meet contrast. A mode-specific key applies before the general one. |
| Light and dark support | `colorMode: light`, `dark` or `auto` | `auto` follows the learner's system setting. |
| Typefaces | `typography.pairing: sans`, `book` or `clear` | The nearest bundled pairing. Set it explicitly: `palette: clear` alone keeps Sans. See [Typography](#typography). |
| Entrance animation or slide transitions | `motionEntrance`, `motionStagger`, `slideTransition` | Only the named values in [Animation](#animation). `motionStagger` needs `motionEntrance`; `slideTransition` applies to Card slides. Learners whose system asks for reduced motion get neither. |

Write colours as six-digit hex such as `#0b5fff`; three-digit hex such as `#abc` also
works. Convert `rgb()` and `hsl()` colours to hex. Keep opaque `oklch()` values as they
are; exports publish the nearest sRGB colour, which can differ slightly from the saved
value.

Check `course.yaml` and the first lesson in [manifest order](course-manifest.md).
If the lesson overrides a proposed key, show the author the options. They can
keep the current override, change it, or remove it to use the course value.
Check related keys in both files, too. For example, an existing `colorErrorOnLight`
takes precedence over a new `colorError` in light mode. Later lessons' theme settings
don't publish. Check [named page styles](#named-page-styles) separately on slides.

Report these brief details as omissions or approximations instead of mapping them:

- The brief's theme names. A website theme is not a Studio palette. Keep the course's
  `palette`, or propose the Studio palette closest to the brief, and say that the course
  approximates the brief.
- Fonts other than the bundled pairings, and font sizes, weights, line heights and
  letter spacing. Name the pairing you chose instead.
- Colours with transparency, gradients, CSS variables, and extra brand colours beyond
  the roles above. Don't propose `colorButtonBackground`, `colorButtonText`,
  `colorSecondary` or `colorTertiary`: they have no published effect.
- Spacing scales, grids, reading width, corner radius, shadows, type sizes and component
  shapes. Published layout, radii, shadows and type sizes are fixed; `borderRadius`,
  `density`, `blockSpacing`, `contentMaxWidth`, `shadowIntensity`, `headingSize` and
  `lineHeight` have no published effect.
- Animation durations, easing curves and effects without a named Studio value.

Don't use `customCss` to reproduce what the table can't map.

Show a diff for each file that would change, including any first-lesson overrides.
List omissions and approximations. Change nothing until the author approves.

For example, a brief from an invented ferry company gives:

```yaml
---
name: Harbourline
colors:
  primary: "#0b5fff"
  ink: "#1b1b1f"
  canvas: "#fafaf7"
  danger: rgb(196, 30, 58)
  overlay: rgba(0, 0, 0, 0.4)
typography:
  display: Fraunces
  body: Inter
radius: 12px
motion:
  standard: 200ms cubic-bezier(0.2, 0, 0, 1)
---
```

The proposal for a course that already uses `palette: ink` and `colorAccent: "#294c78"`:

```diff
 design:
   palette: ink
-  colorAccent: "#294c78"
+  colorAccent: "#0b5fff"
+  colorText: "#1b1b1f"
+  colorBackgroundLight: "#fafaf7"
+  colorError: "#c41e3a"
+  typography:
+    pairing: book
```

- Conflict: `colorAccent` is `#294c78` in `course.yaml`. The brief asks for `#0b5fff`.
- Approximation: Fraunces and Inter aren't bundled. Book uses Source Serif 4 headings
  and Source Sans 3 body text.
- Omitted: `overlay` has transparency, `radius` has no Studio setting, and `motion.standard`
  sets a duration and easing that Studio doesn't support.

After the author applies the change, run `praxity inspect <course> --design` to compare
the saved settings with the values HTML and SCORM exports generate
([CLI](../cli.md#check-published-design)). Open Read with `praxity studio <course>`.
Check a page for each affected style. At 320 px wide, use the keyboard to move
through the page. Check that text fits, contrast is clear and focus stays visible.
For `colorMode: auto`, repeat with light and dark system appearances. If you
changed a card transition, move between cards with reduced motion off and on.
