import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const lessons = [
	{ id: "arrive", pageIds: ["a1", "a2"] },
	{ id: "leave", pageIds: ["b1", "b2"] },
	{ id: "after", pageIds: ["c1"] },
];
const pageIds = lessons.flatMap((lesson) => lesson.pageIds);
let local: Storage;
let session: Storage;
let reply: number;
let sent: string[];

async function open(
	pageId: string,
	{
		learner = "robin",
		deck = false,
		signedInFor = 3_600_000,
		visit = "navigate",
		query = "?praxity-resume=0",
	} = {},
) {
	const host = {
		version: 1,
		courseId: "course",
		pageId,
		pageTitle: pageId,
		currentPage: pageIds.indexOf(pageId) + 1,
		totalPages: pageIds.length,
		currentSlug: pageId,
		availableSlugs: pageIds,
		pageIdMap: Object.fromEntries(pageIds.map((id) => [id, id])),
		completionMethod: "allPages",
		pageRole: "content",
		strings: {},
		deck,
	};
	const { window } = new JSDOM(
		`<head><meta name="praxity-learner" content="${learner}" data-signed-in-for="${signedInFor}"></head><body><main></main><a id="next" data-page-direction="next" data-page-slug="next">Next</a><a id="previous" data-page-direction="previous" data-page-slug="previous">Previous</a><a id="menu" data-page-slug="menu">Lesson</a><a id="author">Read more</a>${deck ? '<a class="deck-glossary-link" href="/start?to=%2Fleave.html">Your answers and sign-out</a><section id="deck-completion" hidden></section><button id="deck-next"></button>' : ""}<script id="praxity-host-config" type="application/json">${JSON.stringify(host)}</script><script id="praxity-deployment-config" type="application/json">${JSON.stringify({ format: "runtime", version: "version-1", lessons })}</script></body>`,
		{ url: `https://course.example.org/${pageId}.html${query}` },
	);
	Object.defineProperty(window, "localStorage", { value: local });
	Object.defineProperty(window, "sessionStorage", { value: session });
	Object.defineProperty(window.document, "readyState", { value: "complete" });
	Object.defineProperty(window.performance, "getEntriesByType", {
		value: () => [{ type: visit }],
	});
	Object.assign(window, {
		fetch: async (_url: string, init: RequestInit) => {
			const { kind, lessonId } = JSON.parse(init.body as string);
			sent.push(`${kind.slice(7)} ${lessonId}`);
			return new Response(null, { status: reply });
		},
	});
	for (const name of ["window", "document", "MutationObserver"] as const)
		vi.stubGlobal(name, window[name]);
	vi.stubGlobal("localStorage", local);
	vi.resetModules();
	await import("../template/src/hosts/runtime");
	await settle();
	return window as unknown as Window & typeof globalThis;
}
const settle = () => new Promise((done) => setTimeout(done));

beforeEach(() => {
	const { window } = new JSDOM("", { url: "https://course.example.org" });
	local = window.localStorage;
	session = window.sessionStorage;
	reply = 204;
	sent = [];
});
afterEach(() => vi.unstubAllGlobals());

async function select(id: "next" | "previous" | "menu" | "author", from: string) {
	(await open(from)).document.getElementById(id)?.click();
}

it("reports a lesson once when it opens, and when the learner selects Next on its last page", async () => {
	await select("next", "a1");
	await select("next", "a2");
	await select("previous", "b1");
	await select("next", "a2");
	await open("b1");
	expect(sent).toEqual(["opened arrive", "finished arrive", "opened leave"]);
});

it("brings the learner back to the slide they were on", async () => {
	const window = await open("b1", { deck: true });
	const link = window.document.querySelector(".deck-glossary-link");
	const show = (pageId: string) =>
		window.dispatchEvent(
			new window.CustomEvent("praxity:active-page-change", { detail: { pageId } }),
		);
	show("b1");
	show("b2");
	expect(link?.getAttribute("href")).toBe("/start?to=%2Fleave.html%23b2");
});

it.each(["previous", "menu", "author"] as const)(
	"doesn't finish a lesson when the learner leaves its last page another way: %s",
	async (link) => {
		await select("next", "a1");
		await select(link, "a2");
		await open("b1");
		expect(sent).toEqual(["opened arrive", "opened leave"]);
	},
);

it("doesn't finish a lesson when Next leads on from an earlier page", async () => {
	await select("next", "a1");
	await open("b1");
	expect(sent).toEqual(["opened arrive", "opened leave"]);
});

it("finishes a lesson when a rule makes Next skip the lesson after it", async () => {
	await select("next", "a2");
	await open("c1");
	expect(sent).toEqual(["opened arrive", "finished arrive", "opened after"]);
});

it("doesn't finish a lesson when the browser's Back or Forward leaves it", async () => {
	await select("menu", "a1");
	await select("previous", "b1");
	await open("a2");
	await open("b1", { visit: "back_forward" });
	await select("next", "a2");
	await open("b1", { visit: "back_forward" });
	await open("b1", { visit: "reload" });
	expect(sent).toEqual(["opened arrive", "opened leave"]);
});

it("doesn't finish a lesson when Next kept the learner on its last page", async () => {
	await select("next", "a2");
	await open("a2", { visit: "reload" });
	await open("b1");
	const { document } = await open("a2");
	document.getElementById("next")?.click();
	document.getElementById("menu")?.click();
	await open("b1");
	expect(sent).toEqual(["opened arrive", "opened leave"]);
});

it.each(["focusin", "pointerdown"])(
	"doesn't finish a lesson when the learner leaves by a link that appeared after the page loaded: %s",
	async (press) => {
		const { document, Event } = await open("a2");
		document.getElementById("next")?.click();
		const late = document.createElement("a");
		document.querySelector("main")?.append(late);
		late.dispatchEvent(new Event(press, { bubbles: true }));
		late.click();
		await open("b1");
		expect(sent).toEqual(["opened arrive", "opened leave"]);
	},
);

it("finishes a lesson only for the learner who selected Next", async () => {
	await select("next", "a2");
	await open("b1", { learner: "alex" });
	expect(sent).toEqual(["opened arrive", "opened leave"]);
	await open("b1");
	expect(sent).toEqual(["opened arrive", "opened leave", "finished arrive", "opened leave"]);
});

it("doesn't finish the last lesson because its pages were opened", async () => {
	for (const page of ["c1", "b2", "c1"]) await open(page);
	expect(sent).toEqual(["opened after", "opened leave"]);
});

it("follows slides, and finishes a lesson when its end screen shows", async () => {
	const win = await open("b1", { deck: true });
	expect(sent).toEqual([]);
	const show = (pageId: string) =>
		win.dispatchEvent(new win.CustomEvent("praxity:active-page-change", { detail: { pageId } }));
	show("b1");
	show("b2");
	const end = win.document.getElementById("deck-completion");
	if (end) end.hidden = true;
	await settle();
	expect(sent).toEqual(["opened leave"]);
	if (end) end.hidden = false;
	await settle();
	expect(sent).toEqual(["opened leave", "finished leave"]);
});

it("opens the lesson when its slides can't start, and not again when they have", async () => {
	const failed = (win: Window & typeof globalThis) =>
		win.dispatchEvent(new win.CustomEvent("praxity:islands-failed"));
	const started = await open("a1", { deck: true });
	started.document.getElementById("deck-completion")?.setAttribute("data-ready", "true");
	failed(started);
	await settle();
	expect(sent).toEqual([]);
	failed(await open("b1", { deck: true }));
	await settle();
	expect(sent).toEqual(["opened leave"]);
});

it("doesn't open the first lesson when the course sends a returning learner to a later page", async () => {
	await open("b1");
	session.clear();
	await open("a1", { query: "" });
	expect(sent).toEqual(["opened leave"]);
});

it("reports a lesson again after a lost connection, and for each learner", async () => {
	reply = 503;
	await open("a1");
	reply = 204;
	await open("a1");
	await open("a1", { learner: "alex" });
	await open("a1");
	expect(sent).toEqual(["opened arrive", "opened arrive", "opened arrive"]);
	expect(Object.keys(local).filter((key) => key.startsWith("praxity-answer:"))).toEqual([]);
});

it("reports a lesson once in a visit, and again in the next one", async () => {
	await open("a1");
	await open("a1");
	expect(sent).toEqual(["opened arrive"]);
	session.clear();
	await open("a1");
	expect(sent).toEqual(["opened arrive", "opened arrive"]);
});

it.each([
	{ status: 412, signedInFor: 3_600_000 },
	{ status: 401, signedInFor: 0 },
])(
	"doesn't speak of unsaved answers when only a lesson couldn't be reported: $status",
	async ({ status, signedInFor }) => {
		reply = status;
		const win = await open("a1", { signedInFor });
		expect(win.document.querySelector("dialog")?.textContent).toBe("");
		reply = 204;
		await open("a1");
		expect(sent).toEqual(["opened arrive", "opened arrive"]);
	},
);
