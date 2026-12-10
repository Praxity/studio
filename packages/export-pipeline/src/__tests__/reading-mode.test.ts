import { readLesson } from "@praxity/grammar";
import { adaptGrammarPreviewBlocks } from "@praxity/shared-blocks/grammar-adapter";
import { BLOCK_TYPES, type PraxityBlock, type PraxityPage } from "@praxity/shared-blocks/types";
import { describe, expect, it } from "vitest";
import { AUTHORING_CATALOG, catalogStarter } from "../../tests/fixtures/authoring-catalog";
import { type CourseConfig, renderPageFragments } from "../html-gen";
import {
	BLOCK_READING_TREATMENT,
	RESPONSE_READING_TREATMENT,
	readingTreatment,
} from "../reading-policy";
import { renderBlockHtml } from "../render-block-html";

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
	return renderPageFragments(config, page, new Set(), { reading })
		.map((fragment) => fragment.html)
		.join("\n");
}

function sourcePage(source: string): PraxityPage {
	return {
		id: "src",
		title: "Source page",
		blocks: adaptGrammarPreviewBlocks(readLesson(source).blocks).filter(
			(block) => block.type !== "pageBreak",
		),
	} as PraxityPage;
}

function renderSource(source: string, reading: boolean, extra: Partial<CourseConfig> = {}) {
	const sourced = sourcePage(source);
	return renderPageFragments(
		{ ...config, ...extra, pages: [sourced] },
		sourced,
		new Set(["assessment", "code"]),
		{ reading },
	)
		.map((fragment) => fragment.html)
		.join("\n");
}

function footnoteList(html: string): string[] {
	const list = html.match(/<ol class="praxity-footnotes"[^>]*>([\s\S]*?)<\/ol>/)?.[1] ?? "";
	return [...list.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((match) => match[1]);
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

	it("carries no island names and drops the copy control's line hooks", () => {
		const fragments = renderPageFragments(config, page, new Set(), { reading: true });
		expect(fragments.map((fragment) => fragment.island)).toEqual(fragments.map(() => undefined));
		expect(
			renderPageFragments(config, page, new Set()).find((fragment) => fragment.id === "code")
				?.island,
		).toBe("code");
		expect(html).not.toContain("data-code-line");
		expect(render(false)).toContain("data-code-line");
	});

	it("leaves out the preview error attributes", () => {
		const unresolvedNodes = new Map([["link", { code: "invalid-source" as const, line: 3 }]]);
		const errorHtml = (reading: boolean) =>
			renderPageFragments(config, page, new Set(), { reading, unresolvedNodes })
				.map((fragment) => fragment.html)
				.join("\n");
		expect(errorHtml(false)).toContain('data-source-line="3"');
		expect(errorHtml(true)).toContain('id="block-link"');
		expect(errorHtml(true)).not.toMatch(/data-preview-error|data-source-line/);
	});

	it("numbers and lists only the sources the reading copy shows", () => {
		const source = [
			"# Sources",
			'::: note Hint {visible="attempts >= 3"}',
			"Try again @source{Conditional note}.",
			":::",
			"## Later {hide}",
			"Hidden text @source{Scoped note}.",
			"## Now",
			"Public text @source{Public note}.",
			"::: choice Which gear protects eyes? {level=3}\ncorrect: Keep this feedback @source{Feedback note}.\n(x) Goggles\n( ) Gloves\n:::",
			"",
		].join("\n\n");
		const reading = renderSource(source, true);
		expect(footnoteList(reading)).toEqual(["Public note"]);
		expect(reading).toMatch(/Public text <sup class="praxity-footnote-ref">.*\[1\]<\/sup>/);
		expect(reading).not.toContain("[2]");
		expect(footnoteList(renderSource(source, false))).toEqual([
			"Conditional note",
			"Scoped note",
			"Public note",
			"Feedback note",
		]);
	});

	it.each([
		[
			"a page that ends in a hidden heading",
			"# Sources\n\nRead now @source{Public note}.\n\n## Hidden last heading {hide}\n\nLater.\n",
		],
		[
			"an authored source list inside an accordion",
			"# Sources\n\nRead now @source{Public note}.\n\n::: accordion\n:: Sources {level=3}\n@sources\n:::\n",
		],
	])("keeps the citation for a shown reference on %s", (_case, source) => {
		const reading = renderSource(source, true);
		expect(reading).toContain("[1]</sup>");
		expect(footnoteList(reading)).toEqual(["Public note"]);
	});

	it("leaves out the slide frame on a slides page", () => {
		const source = "# Slide\n\nOne idea per slide.\n";
		expect(renderSource(source, false, { moduleDeck: {} })).toContain('class="praxity-slide"');
		const reading = renderSource(source, true, { moduleDeck: {} });
		expect(reading).toContain("One idea per slide.");
		expect(reading).not.toContain("praxity-slide");
	});

	it("leaves out assessment group attributes and the group submit footer", () => {
		const source = [
			"# Check",
			"::: group Safety check {mode=all level=3}",
			"::: choice Which comes first? {scored level=3}\n(x) Stop work\n( ) Keep going\n:::",
			"Read this between the questions.",
			"::: choice Which comes next? {scored level=3}\n(x) Report it\n( ) Ignore it\n:::",
			":::",
			"",
		].join("\n\n");
		const ordinary = renderSource(source, false);
		expect(ordinary).toContain("data-assessment-group-context");
		expect(ordinary).toContain("praxity-assessment-group-submit");
		const reading = renderSource(source, true);
		expect(reading).toContain("Read this between the questions.");
		expect(reading).not.toMatch(/data-assessment-group|data-assessment-report-title/);
		expect(reading).not.toContain("praxity-assessment-group-submit");
	});

	it("leaves the ordinary page markup in place", () => {
		const ordinary = render(false);
		expect(ordinary).toContain("data-code-copy");
		expect(ordinary).toContain("praxity-table-scroll-hint");
		expect(ordinary).toContain('data-block-id="q"');
		expect(ordinary).toContain("data-focus-row");
	});
});

const PRACTICE_SOURCE = [
	"# Practice",
	"::: self-check Explain why the report needs another day.\nmodel: The model answer.\n:: Reason\nmissed: Add the reason.\nevidence: reason\n:::",
	"::: highlight Key ideas\n:: A key idea. {key}\n:: Another detail.\n:::",
	"::: write-distractors Question\nanswer: Right\n:: Label\noption: Option\n:::",
	"::: retrieval-sheet Recall\n:: Fresh recall\nanswer: First answer\n:::",
	"::: table {chart=bar}\n| Metric | June |\n|--------|------|\n| Checks | 4 |\ntitle: Checks completed\nalt: Bar chart of checks\n:::",
	"",
].join("\n\n");

const pendingBlocks: PraxityBlock[] = [
	...AUTHORING_CATALOG.flatMap(({ keyword }) => sourcePage(catalogStarter(keyword)).blocks),
	...sourcePage(PRACTICE_SOURCE).blocks,
	{
		id: "graphic",
		type: "labeledGraphic",
		data: {
			imageSrc: "https://example.com/diagram.png",
			imageAlt: "Annotated diagram",
			labels: [{ id: "one", x: 10, y: 20, title: "First", body: "First body" }],
			reveal: "all",
		},
	} as unknown as PraxityBlock,
	...(["fileUpload", "audioRecording", "videoRecording", "speech", "dictation"] as const).map(
		(kind) =>
			({
				id: `respond-${kind}`,
				type: "assessment",
				data: {
					assessmentType: kind,
					stem: [{ id: `stem-${kind}`, type: "text", data: { content: "<p>Respond.</p>" } }],
					response: { type: kind },
					feedback: {},
				},
			}) as unknown as PraxityBlock,
	),
].filter((block) => !["content", "structure"].includes(readingTreatment(block)));

function pendingKey(block: PraxityBlock): string {
	return block.type === "assessment"
		? `assessment:${(block.data as { response: { type: string } }).response.type}`
		: block.type;
}

describe("pending reading forms", () => {
	it("cover every block type and response kind without a reading form yet", () => {
		const expected = [
			...Object.entries(BLOCK_READING_TREATMENT)
				.filter(([, treatment]) => !["content", "structure", "byResponse"].includes(treatment))
				.map(([type]) => type),
			...Object.keys(RESPONSE_READING_TREATMENT).map((kind) => `assessment:${kind}`),
		].sort();
		expect([...new Set(pendingBlocks.map(pendingKey))].sort()).toEqual(expected);
	});

	it.each(
		pendingBlocks.map((block, index) => {
			const key = pendingKey(block);
			const seen = pendingBlocks.slice(0, index).filter((other) => pendingKey(other) === key);
			return [seen.length ? `${key} (variant ${seen.length + 1})` : key, block] as const;
		}),
	)("%s renders nothing", (_key, block) => {
		expect(renderBlockHtml(block, { reading: true })).toBe("");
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
