import { BLOCK_TYPES, type PraxityBlock, type PraxityPage } from "@praxity/shared-blocks/types";
import { describe, expect, it } from "vitest";
import { renderPageFragments } from "../html-gen";
import {
	BLOCK_READING_TREATMENT,
	RESPONSE_READING_TREATMENT,
	readingTreatment,
} from "../reading-policy";

const blocks: PraxityBlock[] = [
	{ id: "h", type: "heading", data: { level: 2, content: "Safety basics" } },
	{
		id: "link",
		type: "text",
		data: {
			content: '<p>Read <a href="https://example.com/guide">the safety guide</a> first.</p>',
		},
	},
	{
		id: "tbl",
		type: "table",
		data: {
			title: "Protective gear",
			headers: ["Item", "When to wear it"],
			rows: [["Gloves", "Handling chemicals"]],
		},
	},
	{
		id: "img",
		type: "image",
		data: { src: "https://example.com/goggles.png", alt: "Clear safety goggles" },
	},
	{
		id: "fr",
		type: "text",
		locale: "fr",
		data: { content: "<p>Portez des lunettes de protection.</p>" },
	},
	{ id: "code", type: "code", data: { language: "javascript", code: "wear(goggles);" } },
	{ id: "hidden", type: "text", data: { hide: true, content: "<p>Shown after the quiz.</p>" } },
	{
		id: "tabs",
		type: "tabs",
		data: {
			items: [
				{
					id: "t1",
					label: "Later tab",
					children: [{ id: "tab-text", type: "text", data: { content: "<p>Tab body</p>" } }],
				},
			],
		},
	},
	{
		id: "q",
		type: "assessment",
		data: {
			assessmentType: "choice",
			stem: [{ id: "stem", type: "text", data: { content: "<p>Which gear protects eyes?</p>" } }],
			response: {
				type: "choice",
				selectionMode: "single",
				inputMethod: "click",
				options: [
					{ id: "a", label: "Goggles", isCorrect: true },
					{ id: "b", label: "Gloves" },
				],
				display: "list",
				shuffle: false,
			},
			feedback: {},
		},
	},
];

const page: PraxityPage = { id: "p1", title: "Gear", blocks } as PraxityPage;
const config = { id: "course", title: "Course", sourceLocale: "en", totalPages: 1, pages: [page] };

function render(reading: boolean): string {
	return renderPageFragments(config, page, new Set(), undefined, undefined, false, reading)
		.map((fragment) => fragment.html)
		.join("\n");
}

describe("reading mode", () => {
	const html = render(true);

	it("keeps headings, table header cells, named links, alt text and passage language", () => {
		expect(html).toMatch(/<h2[^>]*>Safety basics<\/h2>/);
		expect(html).toContain('<th scope="col"');
		expect(html).toMatch(/<th scope="col"[^>]*>Item<\/th>/);
		expect(html).toMatch(/<a href="https:\/\/example\.com\/guide"[^>]*>the safety guide<\/a>/);
		expect(html).toContain('alt="Clear safety goggles"');
		expect(html).toMatch(/<div id="block-fr"[^>]*lang="fr"[^>]*>.*Portez des lunettes/);
	});

	it("leaves out scripts, island payloads, script-only controls and hidden content", () => {
		expect(html.replace(/<[^>]+>/g, "")).toContain("wear(goggles);");
		expect(html).not.toMatch(/<script|<button|data-block-json|data-island|data-focus-row/);
		expect(html).not.toContain("data-code-copy");
		expect(html).not.toContain("praxity-table-scroll-hint");
		expect(html).not.toContain("Shown after the quiz.");
	});

	it("renders nothing yet for blocks whose reading form is pending", () => {
		expect(render(false)).toContain("Tab body");
		expect(html).not.toContain("Later tab");
		expect(html).not.toContain("Tab body");
		expect(html).not.toContain("Which gear protects eyes?");
		expect(html).not.toContain("Goggles<");
		expect(html).not.toMatch(/block-tabs|block-q"/);
	});

	it("leaves the ordinary page markup in place", () => {
		const ordinary = render(false);
		expect(ordinary).toContain("data-code-copy");
		expect(ordinary).toContain("praxity-table-scroll-hint");
		expect(ordinary).toContain('data-block-id="q"');
		expect(ordinary).toContain("data-focus-row");
	});
});

describe("reading policy", () => {
	it("classifies every block type", () => {
		expect(Object.keys(BLOCK_READING_TREATMENT).sort()).toEqual([...BLOCK_TYPES].sort());
	});

	it("classifies every assessment response kind", () => {
		expect(Object.keys(RESPONSE_READING_TREATMENT).sort()).toEqual(
			[
				"audioRecording",
				"categorize",
				"choice",
				"dictation",
				"fileUpload",
				"fillBlank",
				"hotspot",
				"matching",
				"matrix",
				"sequence",
				"speech",
				"textResponse",
				"videoRecording",
			].sort(),
		);
	});

	it("refuses a block type or response kind it does not know", () => {
		expect(() => readingTreatment({ id: "x", type: "mystery", data: {} } as never)).toThrow(
			'Block "x" has no reading form for type "mystery".',
		);
		expect(() =>
			readingTreatment({
				id: "y",
				type: "assessment",
				data: { response: { type: "essay" } },
			} as never),
		).toThrow('Assessment "y" has no reading form for response "essay".');
	});
});
