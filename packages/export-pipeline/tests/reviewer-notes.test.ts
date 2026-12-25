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
					"Go to [next steps](next-steps.html), [page two](page-2.html), [the start](./index.html), [the top](#top), [the plan](#block-plan), [Start over](practice.html) and [Principles](#top:~:text=Principles).",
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
		{ text: "Link “Review” goes to “page-9”, a page this course doesn’t have." },
	]);
});

it("names images the accessibility checker flags, at the rendered element that holds them", async () => {
	const notes = await reviewNotes([
		{
			id: "practice",
			title: "Practice",
			blocks: [
				...blocksOf("## Team"),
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
		{ text: "Image “team photo.png” has no alt text and isn’t marked decorative." },
		{ text: "Image “after.jpg” has no alt text and isn’t marked decorative." },
	]);
});

it("writes French notes for a French course", async () => {
	const notes = await reviewNotes(
		[
			{
				id: "practice",
				title: "Pratique",
				blocks: [
					...blocksOf("Lisez [la leçon 9](lecon-9.html), [le plan](#plan) et [](#)."),
					block("plain", "image", { src: "a.png" }),
					block("inline", "image", { src: "data:image/png;base64,iVBORw0KGgo=" }),
				],
			},
		],
		{ locale: "fr-CA" },
	);
	expect(notes.map((note) => note.text)).toEqual([
		"Le lien « la leçon 9 » mène à « lecon-9.html », une page que ce cours n’a pas.",
		"Le lien « le plan » mène à « #plan », qui n’est pas sur cette page.",
		"Un lien sans texte mène à « # », une adresse d’exemple.",
		"L’image « a.png » n’a pas de texte de remplacement et n’est pas marquée comme décorative.",
		"Une image sans nom de fichier n’a pas de texte de remplacement et n’est pas marquée comme décorative.",
	]);
});

it("names a placeholder link that is a card's title", async () => {
	const notes = await reviewNotes(
		[
			{
				id: "practice",
				title: "Pratique",
				blocks: blocksOf(
					["::: cards", "", ":: [Semis](#)", "Arrosez.", "", ":: Automne", "Récoltez.", ":::"].join(
						"\n",
					),
				),
			},
		],
		{ locale: "fr-CA" },
	);
	expect(notes.map((note) => note.text)).toEqual([
		"Le lien « Semis » mène à « # », une adresse d’exemple.",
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

it("finds notes inside a question stem and inside a closed section", async () => {
	const notes = await reviewNotes([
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
	]);
	expect(notes.map((note) => note.text)).toEqual([
		"Link “planting guide” goes to “#”, which is a placeholder address.",
		"Image “soil.png” has no alt text and isn’t marked decorative.",
		"Link “the soil notes” goes to “https://example.org/soil”, which is a placeholder address.",
	]);
});

it("resolves each link against the page's address before comparing it with the course's pages and targets", async () => {
	const notes = await reviewNotes([
		{
			id: "practice",
			title: "Practice",
			blocks: blocksOf(
				[
					"[Continue](next%2Dsteps.html), [Section](practice.html#missing), [Draft](././missing.html) and [Back up](../practice.html#block-pl%61n).",
					"",
					"[Working](practice.html), [Up](../practice.html) and [Nested](draft/lesson.html).",
					"",
					"[Café](#block-caf%C3%A9), [Here](practice.html#block-plan) and [Quote](#missing:~:text=x).",
				].join("\n"),
			).concat(
				block("plan", "text", { content: "<p>Plant in rows.</p>" }),
				block("café", "text", { content: "<p>Coffee.</p>" }),
				block("mirror", "text", {
					content:
						'<p><a href="\\\\cdn.praxity.io/missing.html">Mirror</a> <a href="//shop.example/x">Shop</a></p>',
				}),
			),
		},
		otherPage,
	]);
	expect(notes.map((note) => note.text)).toEqual([
		"Link “Section” goes to “practice.html#missing”, which isn’t on this page.",
		"Link “Draft” goes to “././missing.html”, a page this course doesn’t have.",
		"Link “Back up” goes to “../practice.html#block-pl%61n”, a page this course doesn’t have.",
		"Link “Up” goes to “../practice.html”, a page this course doesn’t have.",
		"Link “Nested” goes to “draft/lesson.html”, a page this course doesn’t have.",
		"Link “Quote” goes to “#missing:~:text=x”, which isn’t on this page.",
		"Link “Shop” goes to “//shop.example/x”, which is a placeholder address.",
	]);
});

it("names placeholder links in choice and rating feedback", async () => {
	const notes = await reviewNotes([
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
	]);
	expect(notes).toEqual([
		{ text: "Link “the spring guide” goes to “#”, which is a placeholder address." },
		{
			text: "Link “the autumn guide” goes to “https://example.com/x”, which is a placeholder address.",
		},
		{
			text: "Link “what comes next” goes to “https://example.org/next”, which is a placeholder address.",
		},
	]);
});

it("names placeholder links on the resources page by the text the reader sees", async () => {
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
			text: "Link “Handbook” goes to “https://example.com/handbook”, which is a placeholder address.",
		},
		{
			text: "Link “Template” goes to “https://example.org/template”, which is a placeholder address.",
		},
	]);
});

it("names a link with no text by its address and says when an image has no file name", async () => {
	const notes = await reviewNotes([
		{
			id: "practice",
			title: "Practice",
			blocks: [
				...blocksOf(
					["::: tabs", ":: First", "Sow thinly.", ":: Second", "[](#)", ":::"].join("\n"),
				),
				block("inline", "image", { src: "data:image/png;base64,iVBORw0KGgo=" }),
			],
		},
	]);
	expect(notes).toEqual([
		{ text: "A link with no text goes to “#”, which is a placeholder address." },
		{ text: "An image with no file name has no alt text and isn’t marked decorative." },
	]);
});

it("quotes the first 59 characters of the link text a reader sees", async () => {
	const notes = await reviewNotes([
		{
			id: "practice",
			title: "Practice",
			blocks: blocksOf(
				"Read [the guide to mixing two parts compost with one part sand for trays](#).",
			).concat(
				block("imported", "text", {
					content:
						'<p>Water daily and read <a href="#"><span hidden>Draft: </span>the   watering\n guide</a>.</p>',
				}),
			),
		},
	]);
	expect(notes.map((note) => note.text)).toEqual([
		"Link “the guide to mixing two parts compost with one part sand fo…” goes to “#”, which is a placeholder address.",
		"Link “the watering guide” goes to “#”, which is a placeholder address.",
	]);
});

const cleanups: (() => void)[] = [];
afterEach(() => {
	for (const cleanup of cleanups.splice(0).reverse()) cleanup();
	vi.unstubAllGlobals();
});

function reviewWindow(page: string) {
	const dom = new JSDOM(page, {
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
	return { win, doc };
}

async function startReview(doc: Document) {
	const win = doc.defaultView as Window & typeof globalThis;
	const marker = doc.createElement("script");
	marker.setAttribute("data-praxity-review-comments", "true");
	marker.setAttribute("data-review-page-id", "lesson");
	doc.head.append(marker);
	win.fetch = vi.fn(async () => new Response("[]")) as typeof win.fetch;
	win.eval(await readFile(new URL("../template/review-comments.js", import.meta.url), "utf-8"));
}

it("Guided slides list no notes on the module complete screen and the slide's notes again after it", async () => {
	const html: string[] = [];
	await reviewNotes(
		[
			{ id: "one", title: "One", lessonId: "lesson", blocks: blocksOf("Nothing to fix.") },
			{ id: "two", title: "Two", lessonId: "lesson", blocks: blocksOf("Read [Draft](#).") },
		],
		{ extra: { moduleDeck: {} }, html },
	);
	const { doc } = reviewWindow(html[0] ?? "");
	const cleanup = initDeck();
	if (cleanup) cleanups.push(cleanup);
	await startReview(doc);
	const toggle = doc.querySelector<HTMLButtonElement>(".prx-review-notes-toggle");
	const next = doc.getElementById("deck-next");
	if (!toggle || !next) throw new Error("Missing deck controls");
	const shown = () =>
		Array.from(doc.querySelectorAll(".prx-review-notes-list li"), (item) => item.textContent);
	const draft = "Link “Draft” goes to “#”, which is a placeholder address.";
	toggle.click();
	expect(toggle.textContent).toBe("Reviewer notes (0)");
	expect(doc.querySelector(".prx-review-notes-list")?.getAttribute("role")).toBe("list");
	next.click();
	await Promise.resolve();
	expect(toggle.textContent).toBe("Reviewer notes (1)");
	expect(shown()).toEqual([draft]);
	next.click();
	await Promise.resolve();
	expect(doc.getElementById("deck-completion")?.hidden).toBe(false);
	expect(toggle.textContent).toBe("Reviewer notes (0)");
	expect(shown()).toEqual(["No notes for this page."]);
	doc.getElementById("deck-previous")?.click();
	await Promise.resolve();
	expect(doc.getElementById("deck-completion")?.hidden).toBe(true);
	expect(toggle.textContent).toBe("Reviewer notes (1)");
	expect(shown()).toEqual([draft]);
});
