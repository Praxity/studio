import { expect, it } from "vitest";
import { readLesson } from "../../../grammar/src/index.ts";
import { adaptGrammarPreviewBlocks } from "../grammar-adapter";

it.each([
	["fr", "fr", "Français"],
	["fr-CA", "fr-CA", "Français"],
	["en", "en", "English"],
	["es", "und", ""],
])("captions in a %s course are marked %s", (locale, language, label) => {
	const { blocks } = readLesson(
		"# Film\n::: video /assets/film.mp4 {captions=/assets/film.vtt}\ntranscript: Words.\n:::\n",
	);
	const [first, ...rest] = blocks;
	const adapted = adaptGrammarPreviewBlocks([
		{ ...first, data: { ...first.data, lessonLocale: locale } },
		...rest,
	]);
	expect(adapted.find((block) => block.type === "video")?.data.captionTracks).toMatchObject([
		{ kind: "captions", language, label },
	]);
});
