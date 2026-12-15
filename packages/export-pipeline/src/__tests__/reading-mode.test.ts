import { readLesson } from "@praxity/grammar";
import { adaptGrammarPreviewBlocks } from "@praxity/shared-blocks/grammar-adapter";
import { getPracticeHostStrings } from "@praxity/shared-blocks/i18n/practice-host-strings";
import { BLOCK_TYPES, type PraxityBlock, type PraxityPage } from "@praxity/shared-blocks/types";
import { describe, expect, it } from "vitest";
import { AUTHORING_CATALOG, catalogStarter } from "../../tests/fixtures/authoring-catalog";
import { type CourseConfig, generateHtmlPage, renderPageFragments } from "../html-gen";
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

function block(id: string, type: string, data: Record<string, unknown>): PraxityBlock {
	return { id, type, data } as unknown as PraxityBlock;
}

function text(id: string, content: string): PraxityBlock {
	return block(id, "text", { content: `<p>${content}</p>` });
}

function renderBlocks(source: PraxityBlock[], reading: boolean): string {
	const blockPage = { id: "w2", title: "Containers", blocks: source } as PraxityPage;
	return renderPageFragments({ ...config, pages: [blockPage] }, blockPage, new Set(), { reading })
		.map((fragment) => fragment.html)
		.join("\n");
}

function visibleText(html: string): string {
	return html
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

const CONTROLS =
	/<button|<iframe|<input|<noscript|<script|\shidden[\s>]|role="tab|data-card-|autoplay/;

describe("reading forms for containers", () => {
	const tabs = block("tabs", "tabs", {
		items: [
			{ id: "t1", label: "First tab", children: [text("t1-text", "First panel")] },
			{
				id: "t2",
				label: "Second tab",
				children: [
					block("cards", "card", {
						layout: "single",
						items: [
							{
								id: "c1",
								label: "Ladder rule",
								front: [text("front", "Front face")],
								back: [text("back", "Back face")],
							},
							{ id: "c2", label: "Second slide", front: [text("slide-2", "Second slide body")] },
						],
					}),
					block("later", "heading", { level: 3, content: "Later", hide: true }),
					text("later-text", "Hidden section text"),
					block("after", "heading", { level: 2, content: "After the section" }),
				],
			},
		],
	});

	it("shows every panel's label and contents, both card faces and every slide, without controls", () => {
		const reading = renderBlocks([tabs], true);
		expect(visibleText(reading)).toBe(
			"First tab First panel Second tab Ladder rule Front face Back face Second slide Second slide body After the section",
		);
		expect(reading).not.toMatch(CONTROLS);
		expect(renderBlocks([tabs], false)).toMatch(/role="tab"[\s\S]*Hidden section text/);
		expect(
			renderBlockHtml(tabs, { reading: true, hiddenBlockIds: new Set(["later", "later-text"]) }),
		).not.toMatch(/Later|Hidden section text/);
	});

	it("leaves out hidden children and numbers only the sources it shows", () => {
		const source = [
			"# Sources",
			"::: tabs",
			":: Now {level=3}",
			"Shown text @source{Tab note}.",
			"### Later {hide}",
			"Hidden text @source{Hidden tab note}.",
			":::",
			"",
		].join("\n\n");
		const reading = renderSource(source, true);
		expect(reading).toContain("Shown text");
		expect(reading).not.toContain("Hidden text");
		expect(footnoteList(reading)).toEqual(["Tab note"]);
		expect(footnoteList(renderSource(source, false))).toEqual(["Tab note", "Hidden tab note"]);
	});

	const hiddenItems = [
		"# Reading",
		"::: choice Choose one {name=pick}\n(x) Maple\n( ) Oak\n:::",
		'::: rule\nif: block:pick.result is "correct"\nthen: show @detail\n:::',
		"::: tabs",
		":: Public label",
		"Public body @source{Public note}.",
		":: Private label {hide name=detail}",
		"Private body @source{Private note}.",
		":::",
		"::: accordion",
		":: Open step",
		"Open body",
		':: Later step {visible="attempts >= 3"}',
		"Later body",
		":::",
		"::: cards",
		":: Card front",
		"Front text",
		"::: back {hide}",
		"Back answer",
		":::",
		":: Private card {hide}",
		"Private card body @source{Private card note}.",
		":::",
		"",
	].join("\n\n");

	it("leaves out an item that starts hidden, with its label, contents and sources", () => {
		const ordinary = renderSource(hiddenItems, false);
		expect(ordinary).toMatch(
			/Private label[\s\S]*Private body[\s\S]*Later body[\s\S]*Back answer[\s\S]*Private card body/,
		);
		const reading = renderSource(hiddenItems, true);
		expect(visibleText(reading)).toBe(
			"Reading Choose one Maple Oak I don't know Public label Public body Footnote [1] . Open step Open body Card front Front text Public note",
		);
		expect(reading).not.toMatch(/Private|Later|Back answer/);
		expect(footnoteList(reading)).toEqual(["Public note"]);
	});

	it("keeps a hidden item in the ordinary document's markup, as the runtime has always shown it", () => {
		const sourced = sourcePage(hiddenItems);
		const html = generateHtmlPage({
			page: sourced,
			config: { ...config, pages: [sourced] },
			index: 0,
			currentSlug: "src",
			slugList: [],
			slugMap: new Map(),
			islandAssets: {
				loaderFilename: "loader.js",
				islandFilenames: Object.fromEntries(
					["accordion", "assessment", "card", "logic", "nav", "tabs", "pageProgress"].map(
						(name) => [name, `${name}.js`],
					),
				),
			},
		});
		const markup = html.replace(/<script id="praxity-config"[\s\S]*?<\/script>/, "");
		expect(markup).not.toContain('id="praxity-config"');
		expect(markup).toMatch(/Public label[\s\S]*Private label[\s\S]*Private body/);
		expect(markup).toMatch(/Private card[\s\S]*Private card body/);
	});

	it("expands accordions, columns and sequences in reading order", () => {
		const reading = renderBlocks(
			[
				block("acc", "accordion", {
					items: [
						{ id: "a1", label: "Before you start", children: [text("a1-text", "Check the area")] },
						{ id: "a2", label: "While you work", children: [text("a2-text", "Keep it clear")] },
						{ id: "a3", label: "After", children: [text("a3-text", "Tidy up")] },
					],
				}),
				block("cols", "columns", {
					preset: "beforeAfter",
					items: [
						{ id: "l", children: [text("l-text", "Cluttered bench")] },
						{ id: "r", children: [text("r-text", "Clear bench")] },
					],
				}),
				block("seq", "sequence", {
					orientation: "horizontal",
					scrollable: true,
					items: [
						{ id: "s1", label: "Stop", children: [text("s1-text", "Stop the machine")] },
						{ id: "s2", label: "Report", children: [text("s2-text", "Tell your lead")] },
					],
				}),
			],
			true,
		);
		expect(visibleText(reading)).toBe(
			"Before you start Check the area While you work Keep it clear After Tidy up Before Cluttered bench After Clear bench 1 Stop Stop the machine 2 Report Tell your lead",
		);
		expect(reading).toMatch(/<h3 class="praxity-disclosure-heading">.*Before you start/);
		expect(reading).not.toMatch(CONTROLS);
		expect(reading).not.toMatch(/tabindex|data-orientation="horizontal"/);
	});

	it("passes the reading form to the children of every container", () => {
		const twoTabs = (id: string) =>
			block(id, "tabs", {
				items: [
					{ id: `${id}-1`, label: `${id} first`, children: [text(`${id}-1-text`, `${id} one`)] },
					{ id: `${id}-2`, label: `${id} second`, children: [text(`${id}-2-text`, `${id} two`)] },
				],
			});
		const code = (id: string) => block(id, "code", { language: "javascript", code: `${id}();` });
		const clip = (id: string) =>
			block(id, "video", { src: "clip.mp4", title: `${id} clip`, autoplay: true });
		const containers = [
			block("cols", "columns", {
				items: [
					{ id: "l", children: [twoTabs("columnTabs")] },
					{ id: "r", children: [clip("columnVideo")] },
				],
			}),
			block("seq", "sequence", {
				items: [{ id: "s1", label: "Stop", children: [code("sequenceCode")] }],
			}),
			block("acc", "accordion", {
				items: [{ id: "a1", label: "Open", children: [twoTabs("accordionTabs")] }],
			}),
			block("cards", "card", {
				title: "Ladder cards",
				media: "inset",
				items: [
					{
						id: "c1",
						label: "Ladder rule",
						front: [
							block("lead", "image", { src: "https://example.com/ladder.png", alt: "Ladder" }),
							code("frontCode"),
						],
						back: [twoTabs("backTabs")],
					},
					{ id: "c2", label: "Second card", front: [clip("frontVideo")] },
				],
			}),
		];
		const ordinary = renderBlocks(containers, false);
		const reading = renderBlocks(containers, true);
		const shown = visibleText(reading);
		for (const id of ["columnTabs", "accordionTabs", "backTabs"]) {
			expect(ordinary).toContain(`${id} two`);
			expect(shown).toContain(`${id} first ${id} one ${id} second ${id} two`);
		}
		for (const id of ["sequenceCode", "frontCode"]) expect(shown).toContain(`${id} ( ) ;`);
		for (const id of ["columnVideo", "frontVideo"]) expect(shown).toContain(`${id} clip`);
		expect(reading).toMatch(/<h2[^>]*>Ladder cards<\/h2>/);
		expect(reading).toMatch(/class="praxity-card-media"[^>]*><div id="block-lead"[^>]*><figure/);
		expect(reading).toContain('alt="Ladder"');
		for (const control of ['role="tab"', "data-code-copy", " autoplay", "data-focus-row"])
			expect(ordinary).toContain(control);
		expect(reading).not.toMatch(CONTROLS);
		expect(reading).not.toMatch(/data-code-copy|data-focus-row|data-block-id/);
	});

	it("renders nothing for a comparison inside a container", () => {
		const columns = block("cols", "columns", {
			items: [
				{ id: "l", children: [text("bench", "Tidy the bench.")] },
				{
					id: "r",
					children: [
						block("cmp", "imageComparison", {
							display: "slider",
							beforeImage: { src: "https://example.com/before.png", alt: "Bench before" },
							afterImage: { src: "https://example.com/after.png", alt: "Bench after" },
							beforeLabel: "Messy",
							afterLabel: "Sorted",
						}),
					],
				},
			],
		});
		expect(renderBlocks([columns], false)).toContain('type="range"');
		const reading = renderBlocks([columns], true);
		expect(visibleText(reading)).toBe("Tidy the bench.");
		expect(reading).not.toMatch(/before\.png|after\.png|Bench before|Bench after/);
	});

	it("renders nothing for an authored comparison, whatever its layout or place", () => {
		const source = [
			"# Comparisons",
			"::: tabs",
			":: Bench",
			"Tidy the bench.",
			"::: comparison {layout=slider}",
			":: Messy",
			"![Bench before](https://example.com/before.png)",
			":: Sorted",
			"![Bench after](https://example.com/after.png)",
			":::",
			":::",
			"::: comparison Shift routine {layout=side-by-side}",
			":: Old way",
			"Sweep at the end of the week.",
			":: New way",
			"Sweep at the end of each shift.",
			":::",
			"",
		].join("\n\n");
		expect(renderSource(source, false)).toMatch(/before\.png[\s\S]*Sweep at the end of the week/);
		const reading = renderSource(source, true);
		expect(visibleText(reading)).toBe("Comparisons Bench Tidy the bench. Shift routine");
		expect(reading).toMatch(/<h2[^>]*>(?:(?!<\/h2>)[\s\S])*Shift routine/);
		expect(reading).not.toMatch(/before\.png|after\.png|Messy|Sorted|Old way|Sweep/);
	});

	it("shows the graphic with its pins numbered and their text as a list", () => {
		const graphic = block("graphic", "labeledGraphic", {
			imageSrc: "https://example.com/valve.png",
			imageAlt: "Valve assembly",
			reveal: "sequential",
			labels: [
				{ id: "p1", x: 10, y: 20, title: "Handle", body: "Turn clockwise to close." },
				{ id: "p2", x: 60, y: 40, title: "Gauge", description: "Reads pressure." },
			],
		});
		const reading = renderBlocks([graphic], true);
		expect(reading).toContain('alt="Valve assembly"');
		expect(reading).toContain(
			'<ol class="praxity-labeled-graphic-list"><li><strong>Handle</strong><div>Turn clockwise to close.</div></li><li><strong>Gauge</strong><div>Reads pressure.</div></li></ol>',
		);
		expect(reading).toMatch(/aria-hidden="true">1<\/span>[\s\S]*aria-hidden="true">2<\/span>/);
		expect(reading).not.toMatch(CONTROLS);
		expect(reading).not.toMatch(/popover|data-labeled-graphic-progress/);
	});
});

describe("reading forms for media", () => {
	it("shows a direct video's title, caption and transcript, without autoplay", () => {
		const video = block("video", "video", {
			src: "https://example.com/clip.mp4",
			title: "Lockout walkthrough",
			caption: "Filmed at the north site.",
			transcript: "<p>Narrator: Check the gauge.</p>",
			autoplay: true,
		});
		expect(renderBlocks([video], false)).toMatch(/<video[^>]* autoplay/);
		const reading = renderBlocks([video], true);
		expect(reading).toMatch(/<video controls preload="metadata"/);
		expect(visibleText(reading)).toBe(
			"Lockout walkthrough Open Lockout walkthrough , (opens in a new tab) https://example.com/clip.mp4 Filmed at the north site. Transcript Narrator: Check the gauge.",
		);
		expect(reading).toMatch(
			/<a href="https:\/\/example\.com\/clip\.mp4"[^>]*>Open Lockout walkthrough/,
		);
		const local = renderBlocks(
			[block("local", "video", { src: "media/clip.mp4", title: "Local" })],
			true,
		);
		expect(local).toMatch(/<video controls/);
		expect(local).not.toContain("<a ");
		expect(reading).not.toMatch(CONTROLS);
		expect(reading).not.toContain("data-disclosure");
	});

	it("links external media and embeds instead of framing them", () => {
		const reading = renderBlocks(
			[
				block("yt", "video", { src: "https://www.youtube.com/watch?v=abc123", title: "Demo" }),
				block("embed", "embed", { src: "https://www.youtube.com/watch?v=xyz789", title: "Tour" }),
			],
			true,
		);
		expect(reading).toMatch(/<a href="https:\/\/www\.youtube[^"]*abc123"[^>]*>Open Demo/);
		expect(reading).toMatch(/<a href="https:\/\/www\.youtube[^"]*xyz789"[^>]*>Open Tour/);
		expect(reading).toContain('<h3 class="praxity-block-title">Tour</h3>');
		expect(reading).not.toMatch(CONTROLS);
		expect(reading).not.toContain("data-embed");
	});

	it("shows audio without its player island or autoplay", () => {
		const reading = renderBlocks(
			[
				block("audio", "audio", {
					src: "https://example.com/brief.mp3",
					title: "Shift briefing",
					transcript: "<p>Lead: Start at the gate.</p>",
					autoplay: true,
				}),
			],
			true,
		);
		expect(reading).toMatch(/<audio controls preload="metadata"/);
		expect(visibleText(reading)).toBe(
			"Shift briefing Open Shift briefing , (opens in a new tab) https://example.com/brief.mp3 Transcript Lead: Start at the gate.",
		);
		expect(reading).toMatch(
			/<a href="https:\/\/example\.com\/brief\.mp3"[^>]*>Open Shift briefing/,
		);
		expect(reading).not.toMatch(CONTROLS);
		expect(reading).not.toContain("data-audio-player");
		const local = renderBlocks(
			[block("local", "audio", { src: "media/brief.mp3", title: "Local", transcript: "Text" })],
			true,
		);
		expect(local).toMatch(/<audio controls/);
		expect(local).not.toContain("<a ");
	});

	it("adds no media link to the ordinary page", () => {
		const ordinary = renderBlocks(
			[
				block("video", "video", { src: "https://example.com/clip.mp4", title: "Walkthrough" }),
				block("audio", "audio", { src: "https://example.com/brief.mp3", title: "Briefing" }),
				block("told", "audio", {
					src: "https://example.com/told.mp3",
					title: "Told",
					transcript: "Text",
				}),
			],
			false,
		);
		expect(ordinary).not.toContain("praxity-media-fallback");
		expect(ordinary).not.toMatch(/>Open (Walkthrough|Briefing|Told)/);
		expect(ordinary.match(/praxity-audio-download/g)).toHaveLength(1);
		expect(ordinary).toMatch(
			/<a href="https:\/\/example\.com\/brief\.mp3"[^>]*class="praxity-audio-download"/,
		);
	});

	it("links HTTP media and keeps a local audio file's download link", () => {
		const reading = renderBlocks(
			[
				block("video", "video", { src: "http://example.com/clip.mp4", title: "Walkthrough" }),
				block("audio", "audio", { src: "http://example.com/brief.mp3", title: "Briefing" }),
				block("local", "audio", { src: "media/brief.mp3", title: "Local" }),
			],
			true,
		);
		expect(reading).toMatch(/<a href="http:\/\/example\.com\/clip\.mp4"[^>]*>Open Walkthrough/);
		expect(reading).toMatch(/<a href="http:\/\/example\.com\/brief\.mp3"[^>]*>Open Briefing/);
		expect(reading).toContain(
			'<a href="media/brief.mp3" download class="praxity-audio-download">Download</a>',
		);
		expect(reading.match(/praxity-audio-download/g)).toHaveLength(1);
		expect(reading).not.toMatch(CONTROLS);
	});

	it("keeps a page button's label as text, runs nothing and keeps a link button's link", () => {
		const reading = renderBlocks(
			[
				block("go", "button", {
					text: "Review the checklist",
					action: "goToPage",
					targetPageId: "p9",
				}),
				block("form", "button", { text: "Open the form", href: "https://example.com/form" }),
			],
			true,
		);
		expect(visibleText(reading)).toBe("Review the checklist Open the form");
		expect(reading).toMatch(/<a href="https:\/\/example\.com\/form"[^>]*>Open the form<\/a>/);
		expect(reading).not.toMatch(/<button|data-action|data-target-page/);
	});

	it("shows a chart's values as a visible table", () => {
		const chart = block("chart", "chart", {
			chartType: "bar",
			title: "Checks completed",
			data: { labels: ["June", "July"], series: [{ name: "Checks", values: [4, 7] }] },
		});
		expect(renderBlocks([chart], false)).toMatch(/praxity-sr-only"><table/);
		const reading = renderBlocks([chart], true);
		expect(reading).not.toContain("praxity-sr-only");
		expect(reading).toMatch(
			/<table class="praxity-chart-data">.*<th scope="row">June<\/th><td>4<\/td>.*<th scope="row">July<\/th><td>7<\/td>/,
		);
	});
});

const QUESTION_SOURCE = [
	"# Check",
	"::: choice Which action is safest first? {level=3}",
	"incorrect: Review the procedure.",
	"Read the procedure card first.",
	"(x) Stop work and isolate the hazard",
	"feedback: Isolation prevents further injury.",
	"( ) Keep working",
	"feedback: Continuing leaves the hazard in place.",
	":::",
	"",
	"::: fill-blank Check the exit {style=dropdown}",
	"Before work begins, check that the exit is {*clear|blocked}.",
	":::",
	"",
	"::: fill-blank Read the route codes {style=word-bank}",
	"The map labels route {C} and route {C}.",
	"bank: C | C | D",
	":::",
	"",
	"::: fill-blank Name the form",
	"correct: The permit form is right.",
	"Complete the \\*star\\* {permit|licence} form \\{x\\}.",
	":::",
	"",
	"::: choice Which step comes first? {private scored=false required=false}",
	"( ) Plan",
	"( ) Act",
	":::",
	"",
].join("\n");

function visibleLines(html: string): string[] {
	return html
		.replace(/<span class="praxity-sr-only">[^<]*<\/span>/g, "")
		.split(/<\/(?:p|li|ul)>/)
		.map((part) =>
			part
				.replace(/<[^>]+>/g, "")
				.replace(/&#39;/g, "'")
				.trim(),
		)
		.filter(Boolean);
}

function questionBlocks(source = QUESTION_SOURCE): PraxityBlock[] {
	return sourcePage(source).blocks.filter((block) => block.type === "assessment");
}

describe("question reading forms", () => {
	const [choice, dropdown, wordBank, typed] = questionBlocks();

	it("lists a choice question's stem, description and offered options in authored order", () => {
		expect(visibleLines(renderBlockHtml(choice, { reading: true }))).toEqual([
			"Which action is safest first?",
			"Read the procedure card first.",
			"Stop work and isolate the hazard",
			"Keep working",
			"I don't know",
		]);
	});

	it("marks a dropdown blank and lists its choices without the authored answer-first order", () => {
		const reading = renderBlockHtml(dropdown, { reading: true });
		expect(visibleLines(reading)).toEqual([
			"Check the exit",
			"Before work begins, check that the exit is (1) ______.",
			"Choices for blank 1",
			"blocked",
			"clear",
		]);
		expect(reading).toContain('<span class="praxity-sr-only">Blank 1</span>');
		expect(reading).not.toContain("*");
	});

	it("shows one word bank with its repeated word as authored", () => {
		const reading = renderBlockHtml(wordBank, { reading: true });
		expect(visibleLines(reading)).toEqual([
			"Read the route codes",
			"Word bank: C, C, D. Use each entry once.",
			"The map labels route (1) ______ and route (2) ______.",
		]);
		expect(reading.match(/Word bank/g)).toHaveLength(1);
		expect(renderBlockHtml(wordBank)).toContain(
			'<div class="praxity-fill-blank-template"><p class="praxity-word-bank">Word bank: C, C, D. Use each entry once.</p>',
		);
	});

	it("marks a typed blank without its answers", () => {
		const reading = renderBlockHtml(typed, { reading: true });
		expect(visibleLines(reading)).toEqual([
			"Name the form",
			"Complete the *star* (1) ______ form {x}.",
		]);
		expect(reading).not.toMatch(/permit|licence/);
		expect(visibleText(renderBlockHtml(typed, {}))).toContain("Complete the *star* form {x}.");
	});

	it("uses French labels for a French lesson", () => {
		const reading = renderSource(QUESTION_SOURCE, true, { sourceLocale: "fr" });
		expect(reading).toContain('<span class="praxity-sr-only">Blanc 1</span>');
		expect(reading).toContain('<p class="praxity-reading-blank-choices">Choix pour le blanc 1</p>');
		expect(reading).toContain("<li>Je ne sais pas</li>");
		expect(reading).toContain("Banque de mots : C, C, D.");
		expect(reading).not.toMatch(/Choices for blank|Blank 1|I don/);
	});

	it("sorts dropdown choices for a lesson language the resolver does not support", () => {
		expect(
			visibleLines(renderBlockHtml(dropdown, { reading: true, sourceLocale: "x-private" })).slice(
				-2,
			),
		).toEqual(["blocked", "clear"]);
	});

	it.each(["tabs", "accordion"])(
		"leaves out the feedback and its source for a question inside %s",
		(container) => {
			const source = [
				"# Nested check",
				"",
				`::: ${container} Notes`,
				":: Read first",
				"::: choice Which label is current?",
				"correct: Nested result @source{Nested feedback note}.",
				"Check the date @source{Label note}.",
				"(x) Dated label",
				"( ) Old label",
				":::",
				":::",
				"",
			].join("\n");
			const ordinary = renderSource(source, false);
			expect(ordinary).toContain("Nested result");
			expect(footnoteList(ordinary)).toEqual(["Label note", "Nested feedback note"]);
			const reading = renderSource(source, true);
			expect(visibleText(reading)).toMatch(
				/Read first Which label is current\? Check the date .*Dated label Old label/,
			);
			expect(reading).not.toMatch(/Nested result|Nested feedback note/);
			expect(footnoteList(reading)).toEqual(["Label note"]);
		},
	);

	const optionNote = '<span data-footer-content="Option feedback note">Check the stamp.</span>';
	const labelChoice = (incorrect: string, optionFeedback: string) =>
		[
			"::: choice Which label is current?",
			`incorrect: ${incorrect}`,
			"Check the date @source{Label note}.",
			"(x) Dated label",
			"( ) Old label",
			`feedback: ${optionFeedback}`,
			":::",
		].join("\n");

	it.each([
		[
			"a choice's result and option feedback",
			labelChoice("Read the procedure @source{Incorrect note}.", optionNote),
			["Incorrect note", "Option feedback note"],
		],
		[
			"a choice's option feedback holding the Sources marker",
			labelChoice("Read the procedure.", '<span data-footer-insert="true">@footer.insert</span>'),
			[],
		],
		[
			"a fill-in-the-blank question's result feedback",
			[
				"Read the form list @source{Label note}.",
				"",
				"::: fill-blank Name the form",
				"incorrect: Use the permit form @source{Blank incorrect note}.",
				"Complete the {permit|licence} form.",
				":::",
			].join("\n"),
			["Blank incorrect note"],
		],
		[
			"a choice in a tab inside an accordion",
			[
				"::: accordion Steps",
				":: Outer step",
				"::: tabs Notes",
				":: Read first",
				labelChoice("Read the procedure @source{Incorrect note}.", optionNote),
				":::",
				":::",
			].join("\n"),
			["Incorrect note", "Option feedback note"],
		],
	])("leaves out the feedback sources of %s", (_name, question, feedbackNotes) => {
		const source = ["# Feedback sources", "", question, ""].join("\n");
		expect(footnoteList(renderSource(source, false))).toEqual(
			expect.arrayContaining(feedbackNotes),
		);
		const reading = renderSource(source, true);
		expect(footnoteList(reading)).toEqual(["Label note"]);
		expect(reading).not.toMatch(/Read the procedure|Use the permit form|Check the stamp/);
	});

	it("leaves out keys, feedback, saved-answer notices, controls and script notices", () => {
		const ordinary = renderSource(QUESTION_SOURCE, false);
		const reading = renderSource(QUESTION_SOURCE, true);
		const deviceNotice = getPracticeHostStrings("en").practiceDeviceMode;
		for (const text of [
			"Isolation prevents further injury.",
			"Continuing leaves the hazard in place.",
			"Review the procedure.",
			"The permit form is right.",
			deviceNotice,
			"needs JavaScript",
		])
			expect(ordinary.includes(text) && !reading.includes(text), text).toBe(true);
		expect(ordinary).toMatch(/<select|<input|<form|<noscript|data-assessment-feedback/);
		expect(reading).not.toMatch(
			/<select|<input|<button|<form|<fieldset|<noscript|<script|data-assessment-feedback|data-practice|data-dont-know|data-block-json|data-island|isCorrect|aria-pressed|praxity-choice-key|\bvalue=/,
		);
		expect(reading).toContain("<li>Plan</li><li>Act</li>");
	});

	it("leaves out the review answer key that the ordinary review page shows", () => {
		const ordinary = renderSource(QUESTION_SOURCE, false, { reviewMode: true });
		const reading = renderSource(QUESTION_SOURCE, true, { reviewMode: true });
		expect(ordinary).toContain("prx-answer-key");
		expect(ordinary).toContain("Isolation prevents further injury.");
		expect(reading).not.toContain("prx-answer-key");
		expect(reading).not.toContain("Isolation prevents further injury.");
		expect(reading).toContain("<li>Stop work and isolate the hazard</li>");
	});

	it("lists each dropdown blank's own choices beside its number", () => {
		const reading = renderSource(HINT_SOURCE, true);
		expect(visibleLines(reading.slice(reading.indexOf("Identify the route")))).toEqual(
			expect.arrayContaining([
				"Route (1) ______ leads to (2) ______.",
				"Choices for blank 1",
				"alpha",
				"zulu",
				"Choices for blank 2",
				"East",
				"West",
			]),
		);
		expect(reading).toContain(
			'<p class="praxity-reading-blank-choices">Choices for blank 1</p><ul><li>alpha</li><li>zulu</li></ul><p class="praxity-reading-blank-choices">Choices for blank 2</p><ul><li>East</li><li>West</li></ul>',
		);
		expect(reading).toContain('<span aria-hidden="true">(1) ______</span>');
		expect(reading).toContain('<span aria-hidden="true">(2) ______</span>');
	});

	it.each([
		["dropdown", "Identify the route", "Use the codes on the map"],
		["word-bank", "Read the route codes", "Pick a code for each route"],
		["typed", "Name the form", "One word, as printed on the form"],
	])("shows the %s hint once, as text after the question", (_style, stem, hint) => {
		const reading = renderSource(HINT_SOURCE, true);
		const lines = visibleLines(reading);
		expect(lines.filter((line) => line === hint)).toHaveLength(1);
		expect(lines[lines.indexOf(hint) - 1]).toMatch(new RegExp(`${stem}$`));
		expect(reading).toContain(`<p class="praxity-assessment-choice-hint">${hint}</p>`);
	});

	it("says that several answers may apply and keeps rich option text", () => {
		const reading = renderSource(MULTIPLE_SOURCE, true);
		expect(visibleLines(reading.slice(reading.indexOf("Which items need a label?")))).toEqual(
			expect.arrayContaining([
				"Select all that apply",
				"Bottles of solvent",
				"Gloves * spare",
				"Rags [used]",
			]),
		);
		expect(reading).toContain(
			'<p class="praxity-assessment-choice-hint">Select all that apply</p><ul class="praxity-reading-choices"><li><strong>Bottles</strong> of solvent</li><li>Gloves * spare</li><li><em>Rags</em> [used]</li></ul>',
		);
		expect(reading.match(/Select all that apply/g)).toHaveLength(1);
		expect(renderSource(QUESTION_SOURCE, true)).not.toContain("Select all that apply");
		const french = renderSource(MULTIPLE_SOURCE, true, { sourceLocale: "fr" });
		expect(french).toContain(
			'<p class="praxity-assessment-choice-hint">Sélectionner toutes les réponses applicables</p>',
		);
		expect(french).not.toContain("Select all that apply");
	});
});

const HINT_SOURCE = [
	"# Hints",
	"::: fill-blank Identify the route {style=dropdown}",
	"placeholder: Use the codes on the map",
	"Route {*zulu|alpha} leads to {*West|East}.",
	":::",
	"",
	"::: fill-blank Read the route codes {style=word-bank}",
	"placeholder: Pick a code for each route",
	"The map labels route {C} and route {D}.",
	"bank: C | D | E",
	":::",
	"",
	"::: fill-blank Name the form",
	"placeholder: One word, as printed on the form",
	"Complete the {permit} form.",
	":::",
	"",
].join("\n");

const MULTIPLE_SOURCE = [
	"# Labels",
	"::: choice Which items need a label? {level=3}",
	"[x] **Bottles** of solvent",
	"[ ] Gloves \\* spare",
	"[x] *Rags* \\[used\\]",
	":::",
	"",
].join("\n");

const PRACTICE_SOURCE = [
	"# Practice",
	"::: self-check Explain why the report needs another day.\nmodel: The model answer.\n:: Reason\nmissed: Add the reason.\nevidence: reason\n:::",
	"::: highlight Key ideas\n:: A key idea. {key}\n:: Another detail.\n:::",
	"::: write-distractors Question\nanswer: Right\n:: Label\noption: Option\n:::",
	"::: retrieval-sheet Recall\n:: Fresh recall\nanswer: First answer\n:::",
	"",
].join("\n\n");

const PENDING_FAMILIES = [
	"imageComparison",
	"assessmentGroup",
	"checklist",
	"rating",
	"signature",
	"selfCheck",
	"highlight",
	"writeDistractors",
	"retrievalSheet",
	"assessment:matching",
	"assessment:sequence",
	"assessment:categorize",
	"assessment:hotspot",
	"assessment:matrix",
	"assessment:textResponse",
	"assessment:fileUpload",
	"assessment:audioRecording",
	"assessment:videoRecording",
	"assessment:speech",
	"assessment:dictation",
];

const pendingBlocks: PraxityBlock[] = [
	...AUTHORING_CATALOG.flatMap(({ keyword }) => sourcePage(catalogStarter(keyword)).blocks),
	...sourcePage(PRACTICE_SOURCE).blocks,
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
].filter((block) => PENDING_FAMILIES.includes(pendingKey(block)));

function pendingKey(block: PraxityBlock): string {
	return block.type === "assessment"
		? `assessment:${(block.data as { response: { type: string } }).response.type}`
		: block.type;
}

describe("pending reading forms", () => {
	it("cover every block type and response kind without a reading form yet", () => {
		expect([...new Set(pendingBlocks.map(pendingKey))].sort()).toEqual(
			[...PENDING_FAMILIES].sort(),
		);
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

function catalogBlock(keyword: string, type: string): PraxityBlock {
	const found = sourcePage(catalogStarter(keyword)).blocks.find((block) => block.type === type);
	if (!found) throw new Error(`Catalog starter "${keyword}" has no ${type} block.`);
	return found;
}

const READY_FAMILIES: ReadonlyArray<readonly [string, () => PraxityBlock, string | RegExp]> = [
	["text", () => catalogBlock("text", "text"), "Write your content here."],
	["heading", () => catalogBlock("heading", "heading"), "Section title"],
	["note", () => catalogBlock("note", "note"), "Important information for learners."],
	["quote", () => catalogBlock("quote", "quote"), "A meaningful quote goes here. Author Name"],
	["dialogue", () => catalogBlock("dialogue", "dialogue"), "Start with the goal"],
	["divider", () => catalogBlock("divider", "divider"), /<hr/],
	["code", () => catalogBlock("code", "code"), "console . log"],
	["equation", () => catalogBlock("equation", "equation"), "E = mc^2"],
	["table", () => catalogBlock("data-table", "table"), "Row 2 C"],
	["stats", () => catalogBlock("stats", "stats"), "41% Describe what the statistic means."],
	["image", () => catalogBlock("image", "image"), /<img /],
	[
		"heroCover",
		() => block("hero", "heroCover", { title: "Working at height", subtitle: "Module 2" }),
		"Working at height Module 2",
	],
	[
		"document",
		() => block("doc", "document", { url: "https://example.com/sds.pdf", title: "Data sheet" }),
		"Data sheet",
	],
	[
		"resourceEntry",
		() =>
			block("res", "resourceEntry", {
				includeInResourcesPage: true,
				resourceType: "link",
				url: "https://example.com/sds",
				title: "Supplier sheet",
			}),
		"Supplier sheet",
	],
];

describe("ready reading forms", () => {
	it.each(READY_FAMILIES)("%s keeps its authored content", (family, fixture, expected) => {
		const source = fixture();
		expect(source.type).toBe(family);
		const reading = renderBlockHtml(source, { reading: true });
		expect(reading).not.toBe("");
		if (typeof expected === "string") expect(visibleText(reading)).toContain(expected);
		else expect(reading).toMatch(expected);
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
