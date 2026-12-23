import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installLoadNotice } from "../../template/src/load-notice";
import { selfCheckDocument } from "../../template/src/self-check-document";

const { loadBrowserModule } = vi.hoisted(() => ({ loadBrowserModule: vi.fn() }));
vi.mock("../../template/src/island-loader", () => ({ loadBrowserModule }));
vi.mock("@praxity/shared-blocks/motion", () => ({ installEntranceMotionGlobal: vi.fn() }));

const text = {
	en: "Part of this page didn't load, so your answers here may not be saved. Copy any text you want to keep, then reload the page.",
	fr: "Une partie de cette page ne s’est pas chargée. Vos réponses pourraient ne pas être enregistrées. Copiez le texte que vous voulez garder, puis rechargez la page.",
};
const held = {
	en: " You can't continue until the whole page has loaded.",
	fr: " Vous ne pourrez pas continuer tant que la page n’est pas entièrement chargée.",
};
const ANSWERS = ["assessment", "rating", "checklist", "signature"];
const island = (name: string, inner = "") =>
	`<div id="block-${name}" data-block-id="${name}" data-island="${name}">${inner}</div>`;
const doms: JSDOM[] = [];

beforeEach(() => {
	vi.resetModules();
	loadBrowserModule.mockReset();
});
afterEach(() => {
	for (const dom of doms.splice(0)) dom.window.close();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

async function open(
	islands: string[],
	{ lang = "en", body = islands.map((name) => island(name)).join(""), head = "" } = {},
) {
	const dom = new JSDOM(
		`<html lang="${lang}" data-praxity-islands="${islands}"><head>${head}<script src="host-standalone-A.js"></script></head><body><div id="praxity-live-region"></div><main>${body}</main><script src="island-loader-A.js"></script></body></html>`,
		{ url: "https://course.example/page.html" },
	);
	doms.push(dom);
	const win = dom.window as unknown as Window & typeof globalThis;
	const doc = win.document;
	if (doc.readyState !== "complete")
		await new Promise((done) => win.addEventListener("load", done, { once: true }));
	vi.useFakeTimers();
	Object.assign(win, {
		setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args),
		clearTimeout: (...args: Parameters<typeof clearTimeout>) => clearTimeout(...args),
	});
	const loads = new Map<string, { arrive(): void; breaks(): void; fail(): void }>();
	loadBrowserModule.mockImplementation(
		(url: string) =>
			new Promise((resolve, reject) =>
				loads.set(url.match(/island-([\w-]+)\.js/)?.[1] ?? url, {
					arrive: () => resolve({ attachIsland: () => undefined }),
					breaks: () =>
						resolve({
							attachIsland: () => {
								throw new Error("broken");
							},
						}),
					fail: () => reject(new Error("offline")),
				}),
			),
	);
	for (const [name, value] of Object.entries({
		window: win,
		document: doc,
		location: win.location,
		Event: win.Event,
		CustomEvent: win.CustomEvent,
		requestAnimationFrame: (effect: () => void) => setTimeout(effect),
	}))
		vi.stubGlobal(name, value);
	const tick = (ms = 1) => vi.advanceTimersByTimeAsync(ms);
	const announced: string[] = [];
	const region = doc.getElementById("praxity-live-region") as HTMLElement;
	new win.MutationObserver(() => {
		if (region.textContent) announced.push(region.textContent);
	}).observe(region, { childList: true });
	installLoadNotice(doc, win);
	return {
		win,
		doc,
		tick,
		announced,
		loader: () => import("../../template/src/island-bootstrap"),
		hostReady: () => win.dispatchEvent(new win.CustomEvent("praxity:runtime-ready")),
		scriptFails: (name: string) => {
			const script = doc.querySelector(`script[src^="${name}"]`) ?? doc.createElement("script");
			if (!script.isConnected) {
				script.setAttribute("src", `${name}-A.js`);
				doc.head.append(script);
			}
			script.dispatchEvent(new win.Event("error"));
		},
		script: async (name: string, result: "arrive" | "breaks" | "fail") => {
			loads.get(name)?.[result]();
			await tick();
		},
		noticed: () =>
			[...doc.querySelectorAll("[data-load-notice]")].map((notice) => [
				notice.nextElementSibling?.id.replace("block-", ""),
				notice.textContent,
			]),
	};
}

it.each(["en", "fr"] as const)(
	"stands above only the activity whose script failed (%s)",
	async (lang) => {
		const f = await open(ANSWERS, { lang });
		f.hostReady();
		await f.loader();
		for (const name of ["assessment", "checklist", "signature"]) await f.script(name, "arrive");
		expect(f.noticed()).toEqual([]);
		await f.script("rating", "fail");
		expect(f.noticed()).toEqual([["rating", text[lang]]]);
		expect(f.announced).toEqual([text[lang]]);
		await f.tick(60_000);
		expect(f.noticed()).toEqual([["rating", text[lang]]]);
		expect(f.doc.activeElement).toBe(f.doc.body);
	},
);

it.each(["island-loader", "host-standalone", "scorm-support"])(
	"stands above every answer activity when %s fails, and is announced once",
	async (name) => {
		const f = await open([...ANSWERS, "tabs"]);
		f.scriptFails(name);
		await f.tick();
		expect(f.noticed()).toEqual(ANSWERS.map((name) => [name, text.en]));
		expect(f.announced).toEqual([text.en]);
	},
);

it("stands above every answer activity when the rules script fails", async () => {
	const f = await open(["checklist", "logic"], { body: island("checklist") });
	f.hostReady();
	await f.loader();
	await f.script("checklist", "arrive");
	await f.script("logic", "fail");
	expect(f.noticed()).toEqual([["checklist", text.en]]);
});

it("stands above every answer activity when the host reports a failure", async () => {
	const f = await open(["rating"]);
	f.hostReady();
	f.win.dispatchEvent(new f.win.CustomEvent("praxity:host-failed"));
	expect(f.noticed()).toEqual([["rating", text.en]]);
});

it.each(["tabs", "narration", "nav", "highlight", "code", "media"])(
	"never shows for the %s script",
	async (name) => {
		const f = await open([name, "rating"]);
		f.hostReady();
		await f.loader();
		await f.script("rating", "arrive");
		await f.script(name, "fail");
		await f.tick(60_000);
		expect(f.noticed()).toEqual([]);
	},
);

it("ignores a failed script of the page that activities don't need", async () => {
	const f = await open(["rating"]);
	f.hostReady();
	await f.loader();
	await f.script("rating", "arrive");
	f.scriptFails("course-review");
	await f.tick(60_000);
	expect(f.noticed()).toEqual([]);
});

it("shows after 20 seconds when a script hangs, and goes away silently when it arrives", async () => {
	const f = await open(["rating"]);
	f.hostReady();
	await f.loader();
	await f.tick(19_900);
	expect(f.noticed()).toEqual([]);
	await f.tick(200);
	expect(f.noticed()).toEqual([["rating", text.en]]);
	await f.script("rating", "arrive");
	expect(f.noticed()).toEqual([]);
	await f.tick(60_000);
	expect(f.announced).toEqual([text.en]);
});

it("shows after 20 seconds without the host, until the host is ready", async () => {
	const f = await open(["rating"]);
	await f.loader();
	await f.script("rating", "arrive");
	await f.tick(20_100);
	expect(f.noticed()).toEqual([["rating", text.en]]);
	f.hostReady();
	expect(f.noticed()).toEqual([]);
});

it("shows after 20 seconds without the loader, until the loader arrives", async () => {
	const f = await open(["rating"]);
	f.hostReady();
	await f.tick(20_100);
	expect(f.noticed()).toEqual([["rating", text.en]]);
	await f.loader();
	expect(f.noticed()).toEqual([]);
	await f.script("rating", "arrive");
	await f.tick(60_000);
	expect(f.noticed()).toEqual([]);
});

it("shows nothing while an activity further down the page hasn't been asked for", async () => {
	const f = await open(["rating"]);
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	f.hostReady();
	await f.loader();
	await f.tick(60_000);
	expect(f.noticed()).toEqual([]);
});

it("stands above an activity whose script arrives but can't start", async () => {
	const f = await open(["rating"]);
	vi.stubGlobal("__PRAXITY_SELF_CHECK_BUILD__", "load-notice-test");
	const owner = selfCheckDocument(f.doc);
	const provider = { get: () => undefined, set: () => {} };
	f.win.__praxityBlockState = provider as never;
	const lifetime = owner.lifetime();
	if (lifetime) owner.admit(lifetime);
	await f.loader();
	f.hostReady();
	await f.script("rating", "breaks");
	expect(f.noticed()).toEqual([["rating", text.en]]);
});

it("shows nothing when every script arrives", async () => {
	const f = await open(ANSWERS);
	const before = f.doc.querySelector("main")?.innerHTML;
	f.hostReady();
	await f.loader();
	for (const name of ANSWERS) await f.script(name, "arrive");
	await f.tick(60_000);
	expect(f.doc.querySelector("main")?.innerHTML.replaceAll(' data-hydrated=""', "")).toBe(before);
	expect(f.announced).toEqual([]);
});

it("stands once above a question group, not above each of its questions", async () => {
	const f = await open(["assessmentGroup", "assessment"], {
		body: island("assessmentGroup", island("assessment")),
	});
	f.hostReady();
	await f.loader();
	await f.script("assessment-group", "arrive");
	await f.script("assessment", "fail");
	expect(f.noticed()).toEqual([["assessmentGroup", text.en]]);
});

it.each(["en", "fr"] as const)(
	"adds above a question that the learner can't continue while a rule holds Next (%s)",
	async (lang) => {
		const f = await open(["assessment", "rating"], { lang });
		f.hostReady();
		await f.loader();
		await f.script("assessment", "fail");
		await f.script("rating", "fail");
		const reason = f.doc.createElement("p");
		reason.dataset.completionReason = "";
		f.doc.body.append(reason);
		await f.tick();
		expect(f.noticed()).toEqual([
			["assessment", text[lang] + held[lang]],
			["rating", text[lang]],
		]);
		reason.remove();
		await f.tick();
		expect(f.noticed()).toEqual([
			["assessment", text[lang]],
			["rating", text[lang]],
		]);
	},
);

const selfCheck = `<div id="block-selfCheck" data-block-id="selfCheck" data-island="selfCheck"><div data-self-check><textarea aria-describedby="needs"></textarea><p id="needs">Needs JavaScript.</p></div></div>`;

it("leaves a self-check to its own message when the host fails", async () => {
	const f = await open(["selfCheck", "rating"], {
		body: `${selfCheck}${island("rating")}`,
	});
	const answer = f.doc.querySelector("textarea") as HTMLTextAreaElement;
	answer.insertAdjacentHTML("afterend", "<p data-saved-answer>Its own message</p>");
	answer.focus();
	f.scriptFails("host-standalone");
	await f.tick();
	expect(f.noticed()).toEqual([["rating", text.en]]);
	expect(f.announced).toEqual([]);
	expect(f.doc.getElementById("needs")?.hidden).toBe(false);
});

it.each([
	{ body: `${selfCheck}${island("rating")}`, above: ["rating", "selfCheck"] },
	{ body: island("rating"), above: [] },
])(
	"stands above self-checks too when the script they share is missing: $above",
	async ({ body, above }) => {
		const f = await open(["rating"], {
			body,
			head: '<script src="self-check-lifetime-A.classic.js"></script>',
		});
		await f.tick();
		expect(f.noticed().map(([id]) => id)).toEqual(expect.arrayContaining(above));
		expect(f.noticed()).toHaveLength(above.length);
		if (!above.length) return;
		expect(f.doc.getElementById("needs")?.hidden).toBe(true);
		expect(f.doc.querySelector("textarea")?.getAttribute("aria-describedby")).toBe(
			"block-selfCheck-load-notice",
		);
	},
);

it("keeps the learner's place in a browser that doesn't hold it itself", async () => {
	const f = await open(["rating"], {
		body: `${island("rating")}<div id="reading" data-block-id="reading">Text</div>`,
	});
	const reading = f.doc.getElementById("reading") as HTMLElement;
	const rating = f.doc.getElementById("block-rating") as HTMLElement;
	const rect = (top: number, bottom: number) => ({ top, bottom }) as DOMRect;
	rating.getBoundingClientRect = () => rect(-300, -100);
	reading.getBoundingClientRect = () =>
		f.doc.querySelector("[data-load-notice]") ? rect(180, 280) : rect(100, 200);
	Object.assign(f.win, { CSS: { supports: () => false } });
	const scrollBy = vi.fn();
	f.win.Element.prototype.scrollBy = scrollBy as never;
	Object.defineProperty(f.doc, "scrollingElement", { value: f.doc.documentElement });
	f.scriptFails("host-standalone");
	expect(scrollBy.mock.calls).toEqual([[{ top: 80, behavior: "instant" }]]);
});
