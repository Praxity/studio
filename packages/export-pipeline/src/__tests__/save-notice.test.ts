import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installSaveNotice } from "../../template/src/save-notice";

const refused = {
	en: "Your progress could not be saved. To continue, close this course and open it again.",
	fr: "Votre progression n’a pas pu être enregistrée. Pour continuer, fermez ce cours et ouvrez-le de nouveau.",
};
const island = (name: string) =>
	`<div id="block-${name}" data-block-id="${name}" data-island="${name}"><input></div>`;
const doms: JSDOM[] = [];

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	for (const dom of doms.splice(0)) dom.window.close();
	vi.useRealTimers();
});

function open(body: string, lang = "en") {
	const dom = new JSDOM(
		`<html lang="${lang}"><body><div id="praxity-live-region">Resources</div><main id="main-content">${body}</main></body></html>`,
	);
	doms.push(dom);
	const win = dom.window as unknown as Window & typeof globalThis;
	Object.assign(win, { setTimeout });
	installSaveNotice(win.document, win);
	const notices = () => [...win.document.querySelectorAll<HTMLElement>("[data-save-notice]")];
	return {
		doc: win.document,
		notices,
		texts: () => notices().map((notice) => notice.textContent),
		refuses: (answeredId?: string) => {
			win.dispatchEvent(
				new win.CustomEvent("praxity:scorm-session-ended", { detail: { answeredId } }),
			);
			vi.advanceTimersByTime(1_000);
		},
	};
}

it.each(["en", "fr"] as const)(
	"says once, at the top of the page, that the LMS refused to save (%s)",
	(lang) => {
		const f = open(`<h1>Practice</h1>${island("assessment")}`, lang);
		expect(f.texts()).toEqual([]);
		f.refuses();
		f.refuses();
		expect(f.texts()).toEqual([refused[lang]]);
		expect(f.notices()[0].lang).toBe(lang);
		expect(f.doc.querySelector("main")?.firstElementChild).toBe(f.notices()[0]);
		expect(f.doc.activeElement).toBe(f.doc.body);
	},
);

it("announces the message from its own live region, which is there before the text", () => {
	const f = open("<p>Text</p>");
	const view = f.doc.defaultView as Window & typeof globalThis;
	view.dispatchEvent(new view.CustomEvent("praxity:scorm-session-ended"));
	expect(f.notices()[0].getAttribute("role")).toBe("status");
	expect(f.texts()).toEqual([""]);
	vi.advanceTimersByTime(1_000);
	expect(f.texts()).toEqual([refused.en]);
	expect(f.doc.getElementById("praxity-live-region")?.textContent).toBe("Resources");
});

it.each(["assessment", "assessmentGroup"])(
	"leaves a refused answer to its %s, until something else is refused",
	(name) => {
		const f = open(island(name));
		f.refuses(name);
		expect(f.texts()).toEqual([]);
		f.refuses();
		expect(f.texts()).toEqual([refused.en]);
	},
);

const VIEW = 600;
const block = (id: string, attributes = "", inner = "") =>
	`<div id="block-${id}" data-block-id="${id}" ${attributes}>${inner}</div>`;
const grouped = 'data-assessment-group="g"';

function scrolled(body: string, tops: Record<string, number>, focus = "") {
	const f = open(`${block("title")}${body}`);
	const { doc } = f;
	const view = doc.defaultView as Window & typeof globalThis;
	const main = doc.getElementById("main-content") as HTMLElement;
	const height = () => (f.notices()[0] ? 50 : 0);
	Object.assign(view, { scrollY: 900, innerHeight: VIEW, CSS: { supports: () => true } });
	Object.defineProperty(doc, "scrollingElement", { value: doc.documentElement });
	Object.defineProperty(view.HTMLElement.prototype, "offsetHeight", { get: () => 50 });
	doc.elementFromPoint = (_x, y) => (y >= 0 && y < VIEW ? main : null);
	for (const [id, top] of Object.entries({ title: -900, ...tops })) {
		const node = doc.getElementById(`block-${id}`) as HTMLElement;
		node.getBoundingClientRect = () => {
			const notice = f.notices()[0];
			const pushed = notice && notice.compareDocumentPosition(node) & 4 ? height() : 0;
			return {
				top: top + pushed,
				bottom: top + pushed + 80,
				height: 80,
				left: 0,
				width: 300,
			} as DOMRect;
		};
	}
	const moves: number[] = [];
	const anchors: string[] = [];
	view.Element.prototype.scrollBy = ((options: ScrollToOptions) => {
		moves.push(options.top ?? 0);
		anchors.push(doc.documentElement.style.getPropertyValue("overflow-anchor"));
	}) as never;
	doc.querySelector<HTMLElement>(`#block-${focus || "none"} input`)?.focus();
	const focused = doc.activeElement;
	f.refuses();
	expect(f.texts()).toEqual([refused.en]);
	expect(doc.activeElement).toBe(focused);
	expect(doc.documentElement.style.getPropertyValue("overflow-anchor")).toBe("");
	return { above: f.notices()[0].nextElementSibling?.id, moves, anchors };
}

it.each([
	{
		name: "a cut-off block",
		body: block("a") + block("b") + block("c"),
		tops: { a: -40, b: 200, c: 400 },
		above: "b",
	},
	{
		name: "a block without room above it",
		body: block("a") + block("b"),
		tops: { a: 20, b: 200 },
		above: "b",
	},
	{
		name: "a block inside another",
		body: block("a", "", block("b")) + block("c"),
		tops: { a: -40, b: 200, c: 400 },
		above: "c",
	},
	{
		name: "a question in a group",
		body: block("g") + block("a", grouped) + block("b", grouped) + block("c"),
		tops: { g: -90, a: 100, b: 200, c: 400 },
		above: "c",
	},
	{
		name: "text between a group's questions",
		body: block("a", 'data-assessment-group-context="g"') + block("c"),
		tops: { a: 100, c: 400 },
		above: "c",
	},
	{
		name: "a block beside a floated image",
		body: `<div class="praxity-float-region">${block("a")}</div>${block("c")}`,
		tops: { a: 100, c: 400 },
		above: "c",
	},
])(
	"stands above the first block a scrolled learner can see, past $name",
	({ body, tops, above }) => {
		expect(scrolled(body, tops as never)).toEqual({
			above: `block-${above}`,
			moves: [50],
			anchors: ["none"],
		});
	},
);

it("goes to the top when no block the learner can see will do", () => {
	expect(scrolled(block("a"), { a: -40 })).toEqual({
		above: "block-title",
		moves: [],
		anchors: [],
	});
});

it.each([
	{ focus: "c", moves: [50] },
	{ focus: "a", moves: [] },
])("holds the block the learner is using still: $focus", ({ focus, moves }) => {
	const field = "<input>";
	const body = block("a", "", field) + block("b") + block("c", "", field);
	const seen = scrolled(body, { a: -40, b: 200, c: 400 }, focus);
	expect(seen.above).toBe("block-b");
	expect(seen.moves).toEqual(moves);
});

it("stands above the slides in a deck", () => {
	const f = open(`<div class="deck-workspace">${island("rating")}</div>`);
	f.refuses("rating");
	expect(f.doc.querySelector(".deck-workspace")?.previousElementSibling).toBe(f.notices()[0]);
});
