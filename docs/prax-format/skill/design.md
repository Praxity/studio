# Set presentation and media

Read [frontmatter design](../reference/frontmatter-design.md) for supported presentation keys. Course design applies to each lesson unless its frontmatter overrides it. For colours, fonts and motion, HTML and SCORM exports instead apply the values from `course.yaml` and the course's first lesson to every lesson; when both set a key, the first lesson's value applies. Later lessons' theme settings don't publish. [Course manifest](../reference/course-manifest.md) owns shared design and cast. [Module decks](../reference/module-deck.md) owns playback metadata.

Choose a palette value: ink, forest, plum, clay or clear. A palette sets colours only; choose fonts with `typography.pairing`, so `palette: clear` alone keeps Sans. Retired values migrate on load. Keep learner text in source content. Theme colour and font values belong in YAML design.

An organization may supply its own `DESIGN.md` brief. It is a separate file from this page. To use it, follow [map an external design brief](../reference/frontmatter-design.md#map-an-external-design-brief). Leave the brief unchanged. Propose a `course.yaml` diff with a list of omissions and approximations, and let the author settle conflicts with existing settings. After the author applies it, run `praxity inspect <course> --design` to compare the saved settings with the generated values, then check the affected pages in `praxity studio <course>` as that section describes.

Use named pageStyles for reusable page treatments and select them with `# Title {style=name}`. Use hideTitle to retain a page label without displaying an H1. See [page styles](../reference/document-structure.md#named-page-styles-and-corner-artwork).

Use [image settings](../reference/blocks-content.md#image) for size, alignment, ratio, fit and effects. Give meaningful images alt text. Decorative images use empty alt and decorative. Use figure for a caption and float for prose beside an image. Keep assets in the project so preview and export work offline.

For line drawings, use a transparent PNG or SVG without a white background rectangle. Check the drawing in both light and dark palettes, including its strokes and text. Published output preserves the authored image, so an opaque white background remains a white box on a dark page.

Apply [use decorative images sparingly](learners.md#use-decorative-images-sparingly) before adding images. Apply [add narration to graphics](learners.md#add-narration-to-graphics) when writing their spoken scripts.

Use [inline icons](../inline-icons.md) beside visible labels. Supply captions and transcripts for [video](../reference/blocks-content.md#video) and [audio](../reference/blocks-content.md#audio). Check contrast, keyboard use and narrow-screen reflow after presentation changes.
