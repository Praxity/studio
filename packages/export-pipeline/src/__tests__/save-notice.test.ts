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

it("stands above the rating whose report the LMS refused", () => {
	const f = open(`<p>Text</p>${island("rating")}${island("assessment")}`);
	f.refuses("rating");
	expect(f.texts()).toEqual([refused.en]);
	expect(f.doc.getElementById("block-rating")?.previousElementSibling).toBe(f.notices()[0]);
});

it("stands above the slides in a deck", () => {
	const f = open(`<div class="deck-workspace">${island("rating")}</div>`);
	f.refuses("rating");
	expect(f.doc.querySelector(".deck-workspace")?.previousElementSibling).toBe(f.notices()[0]);
});

it.each([
	{ from: -20, moves: [] },
	{ from: 0, moves: [] },
	{ from: 20, moves: [50] },
])(
	"stays in view on a page that isn't scrolled, in a browser that doesn't hold the learner's place: from $from",
	({ from, moves }) => {
		const f = open(island("rating"));
		const view = f.doc.defaultView as Window & typeof globalThis;
		const rating = f.doc.getElementById("block-rating") as HTMLElement;
		rating.getBoundingClientRect = () => {
			const top = 10 - from + (f.notices()[0] ? 50 : 0);
			return { top, bottom: top + 80 } as DOMRect;
		};
		Object.defineProperty(f.doc, "scrollingElement", { value: f.doc.documentElement });
		Object.defineProperty(view.Element.prototype, "scrollTop", { get: () => from });
		Object.assign(view, { CSS: { supports: () => false } });
		const scrolled: unknown[] = [];
		view.Element.prototype.scrollBy = ((options: ScrollToOptions) =>
			scrolled.push(options.top)) as never;
		f.refuses();
		expect(f.texts()).toEqual([refused.en]);
		expect(scrolled).toEqual(moves);
	},
);
