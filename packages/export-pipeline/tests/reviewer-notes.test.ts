import { readFile } from "node:fs/promises";
import { readLesson } from "@praxity/grammar";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";
import { compileDocument } from "../src/preview/compile-page.ts";
import { createCourseContext } from "../src/preview/course-context.ts";
import type { ReviewerNote } from "../src/reviewer-notes.ts";
import { initDeck } from "../template/src/islands/island-deck";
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
		document = 0,
	}: { locale?: string; extra?: object; html?: string[]; document?: number } = {},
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
	const slug = context.documents[document]?.slug;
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

it("resolves each link against the page's address before comparing it with the course's pages and targets", async () => {
	const notes = await reviewNotes([
		{
			id: "practice",
			title: "Practice",
			blocks: blocksOf(
				[
					"[Continue](next%2Dsteps.html), [Section](practice.html#missing), [Draft](././missing.html), [Back up](../practice.html#block-pl%61n) and [Shop](//shop.example/x).",
					"",
					"[Café](#block-caf%C3%A9) and [Here](practice.html#block-plan).",
				].join("\n"),
			).concat(
				block("plan", "text", { content: "<p>Plant in rows.</p>" }),
				block("café", "text", { content: "<p>Coffee.</p>" }),
				block("mirror", "text", {
					content: '<p><a href="\\\\cdn.praxity.io/missing.html">Mirror</a></p>',
				}),
			),
		},
		otherPage,
	]);
	expect(notes.map((note) => note.text)).toEqual([
		"Link “Section” goes to “practice.html#missing”, which isn’t on this page.",
		"Link “Draft” goes to “././missing.html”, a page this course doesn’t have.",
		"Link “Shop” goes to “//shop.example/x”, which is a placeholder address.",
	]);
});

it("names placeholder links in choice feedback at the question that shows it", async () => {
	const html: string[] = [];
	const notes = await reviewNotes(
		[
			{
				id: "practice",
				title: "Practice",
				blocks: [
					...blocksOf(
						[
							"::: choice Which one? {name=q}",
							"(x) Spring",
							"feedback: Right. See [the spring guide](#).",
							"( ) Autumn",
							"feedback: No. See [the autumn guide](https://example.com/x).",
							":::",
						].join("\n"),
					),
					block("mood", "rating", {
						label: "How useful?",
						feedback: 'See <a href="https://example.org/next">what comes next</a>.',
					}),
				],
			},
		],
		{ html },
	);
	const question = /data-block-id="([^"]+)" [^>]*data-block-type="assessment"/.exec(
		html[0] ?? "",
	)?.[1];
	expect(question).toBeTruthy();
	expect(notes).toEqual([
		{
			blockId: question,
			href: "#",
			text: "Link “the spring guide” goes to “#”, which is a placeholder address.",
		},
		{
			blockId: question,
			href: "https://example.com/x",
			text: "Link “the autumn guide” goes to “https://example.com/x”, which is a placeholder address.",
		},
		{
			blockId: "mood",
			href: "https://example.org/next",
			text: "Link “what comes next” goes to “https://example.org/next”, which is a placeholder address.",
		},
	]);
});

it("gives each noted link its position among the links of its block or resources page", async () => {
	const notes = await reviewNotes([
		{
			id: "practice",
			title: "Practice",
			blocks: blocksOf("Read [the plan](#), then [the worksheet](#)."),
		},
	]);
	expect(notes.map(({ href, link }) => ({ href, link }))).toEqual([
		{ href: "#", link: 0 },
		{ href: "#", link: 1 },
	]);
	const resources = await reviewNotes(
		[{ id: "practice", title: "Practice", blocks: blocksOf("Done.") }],
		{
			document: 1,
			extra: {
				resourceEntries: [
					{
						title: "Handbook",
						description: "",
						url: "https://example.com/handbook",
						resourceType: "link",
					},
					{
						title: "Policy",
						description: "",
						url: "https://www.canada.ca/policy",
						resourceType: "link",
					},
					{
						title: "Template",
						description: "",
						url: "https://example.org/template",
						resourceType: "link",
					},
				],
			},
		},
	);
	expect(resources).toEqual([
		{
			href: "https://example.com/handbook",
			link: 0,
			text: "Link “Handbook, (opens in a new tab)” goes to “https://example.com/handbook”, which is a placeholder address.",
		},
		{
			href: "https://example.org/template",
			link: 2,
			text: "Link “Template, (opens in a new tab)” goes to “https://example.org/template”, which is a placeholder address.",
		},
	]);
});

const cleanups: (() => void)[] = [];
afterEach(() => {
	for (const cleanup of cleanups.splice(0).reverse()) cleanup();
	vi.unstubAllGlobals();
});

it("Guided slides list no notes on the module complete screen and the slide's notes again after it", async () => {
	const html: string[] = [];
	await reviewNotes(
		[
			{ id: "one", title: "One", lessonId: "lesson", blocks: blocksOf("Nothing to fix.") },
			{ id: "two", title: "Two", lessonId: "lesson", blocks: blocksOf("Read [Draft](#).") },
		],
		{ extra: { moduleDeck: {} }, html },
	);
	const dom = new JSDOM(html[0], {
		url: "https://reviews.example/s/abcdefghijklmnop/lesson.html?praxity-inspect=1",
		runScripts: "outside-only",
		pretendToBeVisual: true,
	});
	cleanups.push(() => dom.window.close());
	const win = dom.window as unknown as Window & typeof globalThis;
	const doc = win.document;
	for (const key of [
		"window",
		"document",
		"HTMLElement",
		"Element",
		"Node",
		"Event",
		"CustomEvent",
		"AbortController",
		"MutationObserver",
		"localStorage",
		"sessionStorage",
		"location",
		"history",
	] as const)
		vi.stubGlobal(key, win[key]);
	vi.stubGlobal("getComputedStyle", win.getComputedStyle.bind(win));
	vi.stubGlobal("requestAnimationFrame", win.requestAnimationFrame.bind(win));
	vi.stubGlobal("cancelAnimationFrame", win.cancelAnimationFrame.bind(win));
	vi.stubGlobal("CSS", { escape: (value: string) => value });
	win.matchMedia = (media) =>
		Object.assign(new win.EventTarget(), {
			matches: false,
			media,
			onchange: null,
			addListener() {},
			removeListener() {},
		}) as unknown as MediaQueryList;
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	win.HTMLElement.prototype.scrollIntoView = () => {};
	const cleanup = initDeck();
	if (cleanup) cleanups.push(cleanup);
	const marker = doc.createElement("script");
	marker.setAttribute("data-praxity-review-comments", "true");
	marker.setAttribute("data-review-page-id", "lesson");
	doc.head.append(marker);
	win.fetch = vi.fn(async () => new Response("[]")) as typeof win.fetch;
	win.eval(await readFile(new URL("../template/review-comments.js", import.meta.url), "utf-8"));
	const toggle = doc.querySelector<HTMLButtonElement>(".prx-review-notes-toggle");
	const next = doc.getElementById("deck-next");
	if (!toggle || !next) throw new Error("Missing deck controls");
	const shown = () =>
		Array.from(doc.querySelectorAll(".prx-review-notes li"), (item) => item.textContent);
	const draft = "Link “Draft” goes to “#”, which is a placeholder address.";
	toggle.click();
	expect(toggle.textContent).toBe("Reviewer notes");
	next.click();
	await Promise.resolve();
	expect(toggle.textContent).toBe("Reviewer notes 1");
	expect(shown()).toEqual([draft]);
	next.click();
	await Promise.resolve();
	expect(doc.getElementById("deck-completion")?.hidden).toBe(false);
	expect(toggle.textContent).toBe("Reviewer notes");
	expect(shown()).toEqual(["No notes for this page."]);
	doc.getElementById("deck-previous")?.click();
	await Promise.resolve();
	expect(doc.getElementById("deck-completion")?.hidden).toBe(true);
	expect(toggle.textContent).toBe("Reviewer notes 1");
	expect(shown()).toEqual([draft]);
});
