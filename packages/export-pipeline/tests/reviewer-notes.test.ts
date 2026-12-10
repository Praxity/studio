import { readLesson } from "@praxity/grammar";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { expect, it } from "vitest";
import { compileDocument } from "../src/preview/compile-page.ts";
import { createCourseContext } from "../src/preview/course-context.ts";
import type { ReviewerNote } from "../src/reviewer-notes.ts";
import { compilerIslandAssets } from "./fixtures/page-compiler.ts";

type Page = { id: string; title: string; lessonId?: string; blocks: PraxityBlock[] };

function blocksOf(body: string): PraxityBlock[] {
	const read = readLesson(`# Practice\n\n${body}`);
	expect(read.diagnostics).toEqual([]);
	const [page] = read.pages;
	if (!page) throw new Error("Expected a page");
	return page.blocks;
}

const block = (id: string, type: string, data: Record<string, unknown>, extra = {}) =>
	({ id, type, data, ...extra }) as PraxityBlock;

async function reviewNotes(
	pages: Page[],
	{
		locale = "en",
		extra = {},
		html: rendered = [],
	}: { locale?: string; extra?: object; html?: string[] } = {},
): Promise<ReviewerNote[]> {
	const context = await createCourseContext({
		id: "notes",
		title: "Notes",
		sourceLocale: locale,
		reviewMode: true,
		htmlOutput: { islandAssets: compilerIslandAssets },
		content: pages,
		...extra,
	} as Parameters<typeof createCourseContext>[0]);
	const slug = context.documents[0]?.slug;
	if (!slug) throw new Error("Expected a document");
	const { html } = compileDocument(context, slug);
	rendered.push(html);
	const json =
		/<script type="application\/json" data-praxity-reviewer-notes>([\s\S]*?)<\/script>/.exec(
			html,
		)?.[1];
	if (json === undefined) throw new Error("Expected Reviewer notes");
	return JSON.parse(json);
}

const otherPage: Page = { id: "next", title: "Next steps", blocks: blocksOf("Done.") };

it("names placeholder, empty and broken links read from the built page", async () => {
	const notes = await reviewNotes([
		{
			id: "practice",
			title: "Practice",
			blocks: blocksOf(
				[
					"See [the guide](https://example.com/guide), [the plan](#), [the docs](http://docs.example/) and [the trial](https://shop.invalid/try).",
					"",
					"Then [Lesson 9](lesson-9.html), [the resources](resources.html) and [the plan section](#planting-plan).",
				].join("\n"),
			).concat(block("start", "button", { text: "Start", href: "javascript:void(0)" })),
		},
		otherPage,
	]);
	expect(notes.map((note) => note.text)).toEqual([
		"Link “the guide” goes to “https://example.com/guide”, which is a placeholder address.",
		"Link “the plan” goes to “#”, which is a placeholder address.",
		"Link “the docs” goes to “http://docs.example/”, which is a placeholder address.",
		"Link “the trial” goes to “https://shop.invalid/try”, which is a placeholder address.",
		"Link “Lesson 9” goes to “lesson-9.html”, a page this course doesn’t have.",
		"Link “the resources” goes to “resources.html”, a page this course doesn’t have.",
		"Link “the plan section” goes to “#planting-plan”, which isn’t on this page.",
		"Link “Start” goes to “#”, which is a placeholder address.",
	]);
	expect(notes.every((note) => typeof note.blockId === "string")).toBe(true);
});

it("leaves working links, code examples, mail links and real addresses alone", async () => {
	const notes = await reviewNotes([
		{
			id: "practice",
			title: "Practice",
			blocks: blocksOf(
				[
					"## Planting plan",
					"",
					'Write links as `[text](#)` or `<a href="https://example.com">`.',
					"",
					"```html",
					'<a href="#">TODO</a>',
					"```",
					"",
					"Read [MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input#placeholder), [TBD](https://en.wikipedia.org/wiki/TBD), [mail us](mailto:todo@praxity.io) and [call](tel:+15555550100).",
					"",
					"Go to [next steps](next-steps.html), [page two](page-2.html), [the start](./index.html), [the top](#top) and [the plan](#block-plan).",
				].join("\n"),
			).concat(
				block("plan", "text", { content: "<p>Plant in rows.</p>" }),
				block("onward", "button", { text: "Next", action: "goToPage", targetPageId: "next" }),
			),
		},
		otherPage,
	]);
	expect(notes).toEqual([]);
});

it("names Go to page buttons whose page this course doesn't have", async () => {
	const notes = await reviewNotes([
		{
			id: "practice",
			title: "Practice",
			blocks: [
				block("gone", "button", { text: "Review", action: "goToPage", targetPageId: "page-9" }),
				block("here", "button", { text: "Back", action: "goToPage", targetPageId: "next" }),
			],
		},
		otherPage,
	]);
	expect(notes).toEqual([
		{ blockId: "gone", text: "Link “Review” goes to “page-9”, a page this course doesn’t have." },
	]);
});

it("names images the accessibility checker flags, at the rendered element that holds them", async () => {
	const notes = await reviewNotes([
		{
			id: "practice",
			title: "Practice",
			blocks: [
				block("plain", "image", { src: "assets/team%20photo.png" }),
				block("described", "image", { src: "assets/chart.png", altText: "Sales rose in May" }),
				block("decorative", "image", { src: "assets/swirl.png", decorative: true }),
				block("compare", "imageComparison", {
					beforeImage: { src: "before.jpg", altText: "Cluttered desk" },
					afterImage: { src: "after.jpg", altText: "  " },
				}),
			],
		},
	]);
	expect(notes).toEqual([
		{
			blockId: "plain",
			text: "Image “team photo.png” has no alt text and isn’t marked decorative.",
		},
		{ blockId: "compare", text: "Image “after.jpg” has no alt text and isn’t marked decorative." },
	]);
});

it("writes French notes for a French course", async () => {
	const notes = await reviewNotes(
		[
			{
				id: "practice",
				title: "Pratique",
				blocks: [
					...blocksOf("Lisez [la leçon 9](lecon-9.html) et [le plan](#plan)."),
					block("plain", "image", { src: "a.png" }),
				],
			},
		],
		{ locale: "fr-CA" },
	);
	expect(notes.map((note) => note.text)).toEqual([
		"Le lien « la leçon 9 » mène à « lecon-9.html », une page que ce cours n’a pas.",
		"Le lien « le plan » mène à « #plan », qui n’est pas sur cette page.",
		"L’image « a.png » n’a pas de texte de remplacement et n’est pas marquée comme décorative.",
	]);
});

it("records the Guided slide that holds each note", async () => {
	const notes = await reviewNotes(
		[
			{ id: "one", title: "One", lessonId: "lesson", blocks: blocksOf("Read [the plan](#).") },
			{
				id: "two",
				title: "Two",
				lessonId: "lesson",
				blocks: [block("plain", "image", { src: "two.png" })],
			},
		],
		{ extra: { moduleDeck: {} } },
	);
	expect(notes.map((note) => note.slide)).toEqual(["one", "two"]);
});

it("points notes inside choices and closed sections at an element the page renders", async () => {
	const html: string[] = [];
	const notes = await reviewNotes(
		[
			{
				id: "practice",
				title: "Practice",
				blocks: [
					...blocksOf(
						[
							"::: choice Which [planting guide](#) applies? {name=guide}",
							"(x) Spring",
							"( ) Autumn",
							":::",
						].join("\n"),
					),
					block("sections", "accordion", {
						items: [
							{
								id: "section-one",
								label: "Soil",
								children: [
									block("soil-photo", "image", { src: "soil.png" }),
									block("soil-text", "text", {
										content: '<p>Read <a href="https://example.org/soil">the soil notes</a>.</p>',
									}),
								],
							},
						],
					}),
				],
			},
		],
		{ html },
	);
	expect(notes.map((note) => note.text)).toEqual([
		"Link “planting guide” goes to “#”, which is a placeholder address.",
		"Image “soil.png” has no alt text and isn’t marked decorative.",
		"Link “the soil notes” goes to “https://example.org/soil”, which is a placeholder address.",
	]);
	for (const note of notes) expect(html[0]).toContain(`data-block-id="${note.blockId}"`);
});
