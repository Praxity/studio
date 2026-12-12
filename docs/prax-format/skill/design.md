# Set presentation and media

Read [frontmatter design](../reference/frontmatter-design.md) for supported presentation keys. HTML and SCORM take course-wide colour, font and motion defaults from `course.yaml` and the first lesson in [manifest order](../reference/course-manifest.md). When both set the same key, the first lesson takes precedence. Later lessons' theme settings don't publish. See [module decks](../reference/module-deck.md) for playback metadata.

Choose a palette value: ink, forest, plum, clay or clear. A palette sets colours only; choose fonts with `typography.pairing`, so `palette: clear` alone keeps Sans. Retired values migrate on load. Keep learner text in source content. Theme colour and font values belong in YAML design.

An organization may supply its own `DESIGN.md` brief. Follow [map an external design brief](../reference/frontmatter-design.md#map-an-external-design-brief) and leave the brief unchanged. Propose a diff for `course.yaml` and any first-lesson override that needs to change. List omissions and approximations and let the author settle conflicts. After the author applies the changes, run `praxity inspect <course> --design` to compare saved settings with generated values. Check the affected pages in `praxity studio <course>`.

In Slides and Guided slides, use `pageStyles` for reusable backgrounds and layouts. Select a style with `# Title {style=name}`. Ordinary pages don't use these styles. Use `hideTitle` to retain a page label without displaying an H1. See [page styles](../reference/document-structure.md#named-page-styles-and-corner-artwork).

Use [image settings](../reference/blocks-content.md#image) for size, alignment, ratio, fit and effects. Give meaningful images alt text. Decorative images use empty alt and decorative. Use figure for a caption and float for prose beside an image. Keep assets in the project so preview and export work offline.

For line drawings, use a transparent PNG or SVG without a white background rectangle. Check the drawing in both light and dark palettes, including its strokes and text. Published output preserves the authored image, so an opaque white background remains a white box on a dark page.

Apply [use decorative images sparingly](learners.md#use-decorative-images-sparingly) before adding images. Apply [add narration to graphics](learners.md#add-narration-to-graphics) when writing their spoken scripts.

Use [inline icons](../inline-icons.md) beside visible labels. Supply captions and transcripts for [video](../reference/blocks-content.md#video) and [audio](../reference/blocks-content.md#audio). Check contrast, keyboard use and narrow-screen reflow after presentation changes.
