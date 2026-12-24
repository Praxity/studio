import { escapeHtml } from "@praxity/content-model/constants";
import { isInlineHtml, prepareInlineBlocks } from "@praxity/content-model/inline-preparation";
import { lessonDisplayBlocks, readCourseGlossary, readLesson } from "@praxity/grammar";
import { preparePageFootnotes } from "@praxity/shared-blocks/page-footnotes";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { expect, it } from "vitest";
import { buildCoursePdfSource } from "../../format-renderers/src/pipelines/course-pdf";
import { renderBlockHtml } from "../src/render-block-html";
import { glossaryCourse } from "./fixtures/glossary-courses";

const courses = Array.from({ length: 300 }, (_, index) => index).flatMap((index) => {
	const { source, definingSource, terms, labelTerms } = glossaryCourse(index + 1);
	const read = readLesson(source);
	const defining = readLesson(definingSource);
	if (read.hasErrors || defining.hasErrors) return [];
	const glossary = readCourseGlossary(
		["practice.prax", "terms.prax"],
		new Map([
			["practice.prax", read],
			["terms.prax", defining],
		]),
	);
	const definitions = new Map(
		[...terms].map(([term, definition]) => [term, definition.replaceAll("\n", " ")]),
	);
	return {
		seed: index + 1,
		read,
		labelTerms,
		definitions,
		filled: lessonDisplayBlocks(read, glossary),
	};
});

const written = (definition: string) => {
	const tagless = definition.replaceAll(/<\/?\w+>/g, "");
	return [
		...new Set(
			[definition, tagless, tagless.replaceAll(/\s+/g, " ")].flatMap((text) => [
				escapeHtml(text).replaceAll("&quot;", '"'),
				text,
			]),
		),
	];
};
function withoutDefinitions(value: string, definitions: ReadonlyMap<string, string>): string {
	let result = value.replaceAll("&quot;", '"');
	for (const [term, definition] of definitions) {
		for (const form of written(definition)) {
			result = result
				.replaceAll(`<span class="inline-tooltip-fallback"> (${form})</span>`, "")
				.replaceAll(` (${form})`, "");
			const open = `<span class="inline-tooltip-trigger" data-tooltip-content="${form}">`;
			for (let start = result.indexOf(open); start >= 0; start = result.indexOf(open)) {
				const end = result.indexOf("</span>", start);
				result =
					result.slice(0, start) + result.slice(start + open.length, end) + result.slice(end + 7);
			}
		}
		result = result.replaceAll(`<strong>${term}</strong>`, term).replaceAll(`**${term}**`, term);
	}
	return result;
}
const withoutBraces = (value: string) => value.replaceAll(/\[(T\d+q)\]\{\}/g, "$1");

function strings(value: unknown, path = ""): [string, string][] {
	if (typeof value === "string") return [[path, value]];
	if (!value || typeof value !== "object") return [];
	const { _inline, _inlineTrees, _htmlFields, ...fields } = value as Record<string, unknown>;
	return Object.entries({ ...fields, ...(_inline as object | undefined) }).flatMap(([key, entry]) =>
		strings(entry, `${path}/${key}`),
	);
}
const cardTitleWithTag = (blocks: PraxityBlock[], path: string) => {
	const { type, data } = blocks[Number(path.split("/")[1])] ?? {};
	return type === "card" && path.endsWith("/data/title") && isInlineHtml(String(data.title));
};
const shown = (blocks: PraxityBlock[]) => [
	...strings(prepareInlineBlocks(blocks)).filter(
		([path]) => !path.endsWith("/template") && !cardTitleWithTag(blocks, path),
	),
	...preparePageFootnotes(blocks, "page", { footnote: "Footnote", footnotes: "Footnotes" }).map(
		(block, index): [string, string] => [`html ${index}`, renderBlockHtml(block)],
	),
];
const pdf = (blocks: PraxityBlock[]) => {
	try {
		return buildCoursePdfSource({
			title: "Course",
			locale: "en",
			lessons: [{ id: "lesson", title: "Lesson", locale: "en", blocks }],
		}).typstSource;
	} catch (error) {
		return error as Error;
	}
};

it("generates enough valid courses", () => {
	expect(courses.length).toBeGreaterThan(230);
});

it("changes nothing a course showed before except by adding definitions", () => {
	const faults = courses.flatMap(({ seed, read, definitions, filled }) => {
		const before = new Map(shown(read.blocks));
		return shown(filled).flatMap(([path, value]) => {
			const plain = withoutBraces(withoutDefinitions(before.get(path) ?? "", definitions));
			const stripped = withoutDefinitions(value, definitions);
			const start = [...plain].findIndex((_, index) => plain[index] !== stripped[index]);
			const near = (text: string) => text.slice(Math.max(0, start - 40), start + 120);
			return stripped === plain
				? []
				: [`course ${seed} ${path}: ${near(stripped)} | ${near(plain)}`];
		});
	});
	expect(faults).toEqual([]);
});

it("defines every mention in page text and shows only the term in a label", () => {
	const faults = courses.flatMap(({ seed, definitions, labelTerms, filled }) => {
		const text = shown(filled).map(([, value]) => value.replaceAll("&quot;", '"'));
		return [...definitions].flatMap(([term, definition]) => {
			const defined = written(definition).some((form) =>
				text.some((value) => value.includes(form)),
			);
			const named = text.some((value) => new RegExp(`\\b${term}\\b`).test(value));
			return named && defined !== labelTerms.has(term)
				? []
				: [`course ${seed} ${term}: named ${named}, defined ${defined}`];
		});
	});
	expect(faults).toEqual([]);
});

it("prints every course that printed before", () => {
	const faults = courses.flatMap(({ seed, read, filled }) => {
		const result = pdf(filled);
		return result instanceof Error && !(pdf(read.blocks) instanceof Error)
			? [`course ${seed}: ${result.message}`]
			: [];
	});
	expect(faults).toEqual([]);
});

const lesson = (source: string) => {
	const read = readLesson(source);
	return { read, glossary: () => readCourseGlossary(["a.prax"], new Map([["a.prax", read]])) };
};

it("expects only the term when a mention is the answer to a blank", () => {
	const { read, glossary } = lesson(
		"# Page\n\nWear [PPE]{Protective gear}.\n\n::: fill-blank Complete it\nWear {[PPE]{}|gloves} and {[PPE]{}}.\n:::\n",
	);
	const question = lessonDisplayBlocks(read, glossary()).find(({ type }) => type === "assessment");
	expect(question?.data.response).toMatchObject({
		blanks: [{ answer: "PPE", alternatives: ["gloves"] }, { answer: "PPE" }],
	});
});

it("shows the definition for a mention with only a space in its braces", () => {
	const { read, glossary } = lesson("# Page\n\nWear [PPE]{Protective gear}. Check [PPE]{ }.\n");
	const html = lessonDisplayBlocks(read, glossary())
		.map((block) => renderBlockHtml(block))
		.join("");
	expect(html.match(/ \(Protective gear\)/g)).toHaveLength(2);
});

it("does not take text split by a blank line as a definition", () => {
	const { glossary } = lesson("# Page\n\n[PPE]{Protective\n\ngear}\n\nWear [PPE]{}.\n");
	expect(glossary).toThrow("undefined-glossary-term");
});
