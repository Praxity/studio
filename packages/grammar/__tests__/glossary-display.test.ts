import { isInlineHtml, prepareInlineBlocks } from "@praxity/content-model/inline-preparation";
import { expect, it } from "vitest";
import { lessonDisplayBlocks, readLesson } from "../src/index.ts";
import { glossaryCourse } from "./glossary-courses.ts";

const glossary = new Map([["PPE", "ZZ"]]);
const withoutDefinitions = (value: string) =>
	value
		.replaceAll(
			/<span class="inline-tooltip-trigger" data-tooltip-content="ZZ">(.*?)<\/span>/g,
			"$1",
		)
		.replaceAll(" (ZZ)", "")
		.replaceAll("{ZZ}", "{}")
		.replaceAll("[**PPE**]{}", "PPE")
		.replaceAll("<strong>PPE</strong>", "PPE")
		.replaceAll("[PPE]{}", "PPE");

function displayed(owner: Record<string, unknown>): Record<string, unknown> {
	const { _inline, _inlineTrees, _reportLabel, _htmlFields, ...fields } = owner;
	return { ...fields, ...(_inline as object | undefined) };
}
function differences(filled: unknown, plain: unknown, path = ""): string[] {
	if (typeof filled === "string" && typeof plain === "string")
		return withoutDefinitions(filled) === withoutDefinitions(plain)
			? []
			: [`${path}: ${JSON.stringify(filled)} is not ${JSON.stringify(plain)}`];
	if (!filled || !plain || typeof filled !== "object" || typeof plain !== "object")
		return filled === plain ? [] : [`${path}: ${filled} is not ${plain}`];
	const [left, right] = [filled, plain].map((value) =>
		Array.isArray(value) ? { ...value } : displayed(value as Record<string, unknown>),
	) as Record<string, unknown>[];
	return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap((key) =>
		differences(left[key], right[key], `${path}/${key}`),
	);
}

it("adds only definitions to what a course showed before", () => {
	let definitions = 0;
	let notices = 0;
	for (let seed = 1; seed <= 230; seed++) {
		const read = readLesson(glossaryCourse(seed));
		expect(read.hasErrors, `course ${seed}: ${JSON.stringify(read.errors)}`).toBe(false);
		const filled = prepareInlineBlocks(lessonDisplayBlocks(read, glossary));
		expect(differences(filled, prepareInlineBlocks(read.blocks)), `course ${seed}`).toEqual([]);
		definitions += JSON.stringify(filled).split("ZZ").length - 1;
		notices += read.unfilledMentions.length;
	}
	expect(definitions).toBeGreaterThan(1000);
	expect(notices).toBeGreaterThan(50);
});

it("reports each mention that stays without a definition", () => {
	const read = readLesson(
		"# Page\n\n::: choice Which?\n(x) Use `<em>` as [PPE]{}\n( ) Use [PPE]{}\n:::\n\n::: note Wear <strong>all</strong> [PPE]{}\nText.\n:::\n",
	);
	expect(read.unfilledMentions).toEqual([
		{ term: "PPE", line: 4 },
		{ term: "PPE", line: 8 },
	]);
	const text = JSON.stringify(lessonDisplayBlocks(read, glossary));
	expect(text.match(/PPE \(ZZ\)/g)).not.toBeNull();
	expect(isInlineHtml("Use `<em>` as [PPE]{}")).toBe(true);
});
