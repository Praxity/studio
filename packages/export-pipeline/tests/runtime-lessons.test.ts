import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const lessons = [
	{ id: "arrive", pageIds: ["a1", "a2"] },
	{ id: "leave", pageIds: ["b1", "b2"] },
];
const pageIds = lessons.flatMap((lesson) => lesson.pageIds);
let local: Storage;
let session: Storage;
let reply: number;
let sent: string[];

async function open(
	pageId: string,
	{ learner = "robin", deck = false, signedInFor = 3_600_000 } = {},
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
		`<head><meta name="praxity-learner" content="${learner}" data-signed-in-for="${signedInFor}"></head><body><main></main>${deck ? '<section id="deck-completion" hidden></section><button id="deck-next"></button>' : ""}<script id="praxity-host-config" type="application/json">${JSON.stringify(host)}</script><script id="praxity-deployment-config" type="application/json">${JSON.stringify({ format: "runtime", version: "version-1", lessons })}</script></body>`,
		{ url: `https://course.example.org/${pageId}.html?praxity-resume=0` },
	);
	Object.defineProperty(window, "localStorage", { value: local });
	Object.defineProperty(window, "sessionStorage", { value: session });
	Object.defineProperty(window.document, "readyState", { value: "complete" });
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

it("reports each lesson once when it opens, and when the learner goes on from its last page", async () => {
	for (const page of ["a1", "a2", "b1", "a2", "b1"]) await open(page);
	expect(sent).toEqual(["opened arrive", "opened leave", "finished arrive"]);
});

it("doesn't count a lesson the learner leaves early", async () => {
	for (const page of ["a1", "b1", "a2", "a1"]) await open(page);
	expect(sent).toEqual(["opened arrive", "opened leave"]);
});

it("counts Next, and not a link in the course menu, as finishing a lesson", async () => {
	const follow = async (link: string) => {
		const { document } = await open("a2");
		document.body.insertAdjacentHTML("beforeend", link);
		(document.body.lastElementChild as HTMLElement).click();
		await open("b1");
	};
	await follow('<a data-page-slug="b1">Leave</a>');
	expect(sent).toEqual(["opened arrive", "opened leave"]);
	await follow('<a data-page-direction="next">Next</a>');
	expect(sent).toEqual(["opened arrive", "opened leave", "finished arrive"]);
});

it("doesn't finish the last lesson because its pages were opened", async () => {
	for (const page of ["b1", "b2", "b1", "b2"]) await open(page);
	expect(sent).toEqual(["opened leave"]);
});

it("finishes a lesson when the course ends there", async () => {
	const win = await open("a1");
	win.__praxityFinishCourse?.(() => true);
	await settle();
	expect(sent).toEqual(["opened arrive", "finished arrive"]);
});

it("follows slides, and finishes a lesson when its end screen shows", async () => {
	const win = await open("b1", { deck: true });
	const show = (pageId: string) =>
		win.dispatchEvent(new win.CustomEvent("praxity:active-page-change", { detail: { pageId } }));
	show("b1");
	show("b2");
	await settle();
	expect(sent).toEqual(["opened leave"]);
	const end = win.document.getElementById("deck-completion");
	if (end) end.hidden = false;
	await settle();
	expect(sent).toEqual(["opened leave", "finished leave"]);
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
