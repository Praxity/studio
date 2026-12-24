import { readLesson } from "@praxity/grammar";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installLoadNotice } from "../../template/src/load-notice";
import { selfCheckDocument } from "../../template/src/self-check-document";
import { renderPageContent } from "../html-gen";

const { loadBrowserModule } = vi.hoisted(() => ({ loadBrowserModule: vi.fn() }));
vi.mock("../../template/src/island-loader", () => ({ loadBrowserModule }));
vi.mock("@praxity/shared-blocks/motion", () => ({ installEntranceMotionGlobal: vi.fn() }));

const text = {
	en: "Part of this page didn't load. Your answers here may not be saved, and you may not be able to continue. Copy any text you want to keep, then reload the page.",
	fr: "Une partie de cette page ne s’est pas chargée. Vos réponses pourraient ne pas être enregistrées, et vous ne pourrez peut-être pas continuer. Copiez le texte que vous voulez garder, puis rechargez la page.",
};
const refused = {
	en: "Your progress could not be saved. To continue, close this course and open it again.",
	fr: "Votre progression n’a pas pu être enregistrée. Pour continuer, fermez ce cours et ouvrez-le de nouveau.",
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
	{
		lang = "en",
		body = islands.map((name) => island(name)).join(""),
		head = "",
		dependsOn = "",
	} = {},
) {
	const dom = new JSDOM(
		`<html lang="${lang}" data-praxity-islands="${islands}"${dependsOn && ` data-self-check-dependencies="${dependsOn}"`}><head>${head}<script src="host-standalone-A.js"></script></head><body><div id="praxity-live-region"></div><main id="main-content">${body}</main><script src="island-loader-A.js"></script></body></html>`,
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
		refuses: () => win.dispatchEvent(new win.Event("praxity:scorm-session-ended")),
		saveNotices: () =>
			[...doc.querySelectorAll<HTMLElement>("[data-save-notice]")].map(
				(notice) => notice.textContent,
			),
		hostFails: (sessionOpen: boolean) =>
			win.dispatchEvent(new win.CustomEvent("praxity:host-failed", { detail: { sessionOpen } })),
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

const pageEnd =
	'<p data-block-id="intro"></p><a id="block-end" class="praxity-page-nav-skip" href="#praxity-page-nav"></a>';

it.each(["en", "fr"] as const)(
	"tells a page that waits for an earlier self-check that its script failed (%s)",
	async (lang) => {
		const f = await open(["selfCheck"], { lang, body: pageEnd, dependsOn: "check" });
		f.hostReady();
		await f.loader();
		expect(f.noticed()).toEqual([]);
		await f.script("self-check", "fail");
		expect(f.noticed()).toEqual([["end", text[lang]]]);
		expect(f.announced).toEqual([text[lang]]);
	},
);

it.each(["island-loader", "host-standalone", "self-check-lifetime"])(
	"tells a page that waits for an earlier self-check that %s failed",
	async (name) => {
		const head = name === "self-check-lifetime" ? `<script src="${name}-A.js"></script>` : "";
		const f = await open([], { body: pageEnd, head, dependsOn: "check" });
		if (!head) f.scriptFails(name);
		await f.tick();
		expect(f.noticed()).toEqual([["end", text.en]]);
		expect(f.announced).toEqual([text.en]);
	},
);

it.each([
	["waits for no self-check", { body: pageEnd }],
	["holds the self-check", { body: `<div data-self-check></div>${pageEnd}`, dependsOn: "check" }],
])("adds nothing about the self-check script on a page that %s", async (_page, options) => {
	const f = await open(["selfCheck"], options);
	f.hostReady();
	await f.loader();
	await f.script("self-check", "fail");
	expect(f.noticed()).toEqual([]);
	expect(f.announced).toEqual([]);
});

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
	f.hostFails(true);
	expect(f.noticed()).toEqual([["rating", text.en]]);
});

it("shows nothing when the LMS session is closed or refused and every script arrived", async () => {
	const f = await open(["rating"]);
	await f.loader();
	await f.script("rating", "arrive");
	f.hostFails(false);
	await f.tick(60_000);
	expect(f.noticed()).toEqual([]);
});

it.each(["rating", "scorm-support"])(
	"still shows that %s failed when the LMS session is closed or refused",
	async (name) => {
		const f = await open(["rating"]);
		await f.loader();
		await f.script("rating", name === "rating" ? "fail" : "arrive");
		if (name !== "rating") f.scriptFails(name);
		f.hostFails(false);
		await f.tick(60_000);
		expect(f.noticed()).toEqual([["rating", text.en]]);
	},
);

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
	expect(f.doc.getElementById("praxity-live-region")?.textContent).toBe("");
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

it.each(["all", "oneOf"])(
	"stands once above a question group (%s), not above each of its questions",
	async (mode) => {
		const read = readLesson(
			`# Practice\n\n::: group Check {mode=${mode}}\n::: choice One\n(x) Yes\n( ) No\n:::\n\n::: choice Two\n(x) Yes\n( ) No\n:::\n:::\n`,
		);
		expect(read.errors).toEqual([]);
		const [page] = read.pages;
		const f = await open(["assessmentGroup", "assessment"], {
			body: renderPageContent(
				{ id: "group", title: "Group", sourceLocale: "en", totalPages: 1, pages: [page] },
				page,
				new Set(["assessment", "assessmentGroup"]),
			),
		});
		const group = f.doc.querySelector('[data-island="assessmentGroup"]');
		expect(f.doc.querySelectorAll('[data-island="assessment"]')).toHaveLength(2);
		f.hostReady();
		await f.loader();
		await f.script("assessment-group", "arrive");
		await f.script("assessment", "fail");
		f.scriptFails("island-loader");
		expect(f.noticed()).toEqual([[group?.id.replace("block-", ""), text.en]]);
	},
);

it("isn't announced for an activity a rule hides, and is announced once when the rule shows it", async () => {
	const f = await open(["rating"]);
	const rating = f.doc.getElementById("block-rating") as HTMLElement;
	rating.hidden = true;
	f.hostReady();
	await f.loader();
	await f.script("rating", "fail");
	expect(f.noticed()).toEqual([["rating", text.en]]);
	expect(f.announced).toEqual([]);
	for (const hidden of [false, true, false]) {
		rating.hidden = hidden;
		await f.tick();
	}
	expect(f.announced).toEqual([text.en]);
});

it("isn't announced when the script arrives at the same moment", async () => {
	const f = await open(["rating"]);
	f.hostFails(true);
	f.hostReady();
	await f.tick();
	expect(f.noticed()).toEqual([]);
	expect(f.announced).toEqual([]);
});

it("uses the language of the part of the page it stands in", async () => {
	const f = await open(["rating"], { body: `<div lang="fr">${island("rating")}</div>` });
	f.scriptFails("host-standalone");
	expect(f.noticed()).toEqual([["rating", text.fr]]);
	expect(f.doc.querySelector<HTMLElement>("[data-load-notice]")?.lang).toBe("fr");
});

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
	{ line: "unavailable", hidden: false, announced: "The box's own message" },
	{ line: "unavailable", hidden: true, announced: text.en },
	{ line: "loading", hidden: false, announced: text.en },
])(
	"after a saved-answer message ($line, hidden: $hidden) the region says: $announced",
	async ({ line, hidden, announced }) => {
		const f = await open(["selfCheck", "rating"], { body: `${selfCheck}${island("rating")}` });
		const box = f.doc.getElementById("block-selfCheck") as HTMLElement;
		const live = f.doc.getElementById("praxity-live-region") as HTMLElement;
		box.hidden = hidden;
		f.win.addEventListener(
			"error",
			() => {
				f.doc
					.querySelector("textarea")
					?.insertAdjacentHTML("afterend", `<p data-saved-answer="${line}"></p>`);
				live.textContent = "The box's own message";
			},
			true,
		);
		f.scriptFails("host-standalone");
		await f.tick();
		expect(f.noticed()).toEqual([["rating", text.en]]);
		expect(live.textContent).toBe(announced);
		f.hostReady();
		expect(live.textContent).toBe(announced === text.en ? "" : announced);
	},
);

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

it.each([
	{ body: "auto", inner: false, focus: "", scrolls: "HTML", top: 80 },
	{ body: "visible", inner: false, focus: "", scrolls: "HTML", top: 80 },
	{ body: "auto", inner: true, focus: "", scrolls: "SECTION", top: 80 },
	{ body: "auto", inner: false, focus: "later", scrolls: "HTML", top: 90 },
])(
	"keeps the learner's place in a browser that doesn't hold it itself: body $body, $scrolls by $top",
	async ({ body, inner, focus, scrolls, top }) => {
		const reading = `<div id="reading" data-block-id="reading">Text</div><div id="later" data-block-id="later"><button>More</button></div>`;
		const f = await open(["rating"], {
			head: `<style>body { overflow-y: ${body} }</style>`,
			body: `<section${inner ? ' style="overflow-y: auto"' : ""}>${island("rating")}${reading}</section>`,
		});
		const rect = (top: number) => ({ top, bottom: top + 100 }) as DOMRect;
		const place = (id: string, before: number, after: number) => {
			(f.doc.getElementById(id) as HTMLElement).getBoundingClientRect = () =>
				rect(f.doc.querySelector("[data-load-notice]") ? after : before);
		};
		place("block-rating", -300, -300);
		place("reading", 100, 180);
		place("later", 300, 390);
		f.doc.querySelector<HTMLElement>(`#${focus || "none"} button`)?.focus();
		Object.assign(f.win, { CSS: { supports: () => false } });
		const scrolled: unknown[] = [];
		f.win.Element.prototype.scrollBy = function (this: Element, options: unknown) {
			scrolled.push(this.tagName, options);
		} as never;
		Object.defineProperty(f.doc, "scrollingElement", { value: f.doc.documentElement });
		f.scriptFails("host-standalone");
		expect(scrolled).toEqual([scrolls, { top, behavior: "instant" }]);
	},
);

const tabs = (lines = "") => {
	const read = readLesson(
		`# Practice\n\n::: tabs\n:: Before *you* start\nTurn it off.\n:: After\nTurn it on.\n${lines}:::\n`,
	);
	expect(read.errors).toEqual([]);
	const [page] = read.pages;
	return renderPageContent(
		{ id: "tabs", title: "Tabs", sourceLocale: "en", totalPages: 1, pages: [page] },
		page,
		new Set(["tabs"]),
	);
};
const readable = (doc: Document) =>
	[...doc.querySelectorAll(".praxity-tabs-panel:not([hidden])")].map((panel) => [
		panel.querySelector(":scope > h3")?.textContent,
		panel.querySelector("p")?.textContent,
	]);
const allText = [
	["Before you start", "Turn it off."],
	["After", "Turn it on."],
];
const firstTab = [[undefined, "Turn it off."]];

it.each([
	["fails", (f: Awaited<ReturnType<typeof open>>) => f.script("tabs", "fail")],
	["takes more than 20 seconds", (f: Awaited<ReturnType<typeof open>>) => f.tick(20_000)],
])("shows each tab's text under its label when their script %s", async (_, loses) => {
	const f = await open(["tabs"], { body: tabs() });
	f.hostReady();
	await f.loader();
	expect(readable(f.doc)).toEqual(firstTab);
	await loses(f);
	expect(readable(f.doc)).toEqual(allText);
	expect(f.doc.querySelector("[role=tablist],[role=tab],[role=tabpanel],[tabindex]")).toBeNull();
	expect(f.doc.querySelector("h3 em")?.textContent).toBe("you");
	expect(f.noticed()).toEqual([]);
	expect(f.announced).toEqual([]);
	await f.script("tabs", "arrive");
	expect(readable(f.doc)).toEqual(allText);
});

it("shows the text of tabs when the loader fails, and leaves tabs that work alone", async () => {
	const f = await open(["tabs"], { body: tabs() });
	f.scriptFails("island-loader");
	expect(readable(f.doc)).toEqual(allText);

	const working = await open(["tabs"], { body: tabs() });
	working.doc.querySelector("[data-island=tabs]")?.setAttribute("data-hydrated", "");
	working.scriptFails("island-loader");
	expect(readable(working.doc)).toEqual(firstTab);
});

it.each([
	{ waits: true, sessionOpen: true, shown: allText },
	{ waits: true, sessionOpen: false, shown: allText },
	{ waits: false, sessionOpen: true, shown: firstTab },
])(
	"after a host failure, shows the text of tabs only where the loader waits for the host: $waits",
	async ({ waits, sessionOpen, shown }) => {
		const f = await open(["tabs"], { body: tabs() });
		vi.stubGlobal("__PRAXITY_SELF_CHECK_BUILD__", "test");
		if (waits) selfCheckDocument(f.doc, true);
		f.hostFails(sessionOpen);
		expect(readable(f.doc)).toEqual(shown);
	},
);

it("shows the text of tabs when the host doesn't load on a page that waits for private answers", async () => {
	const f = await open(["tabs"], { body: tabs() });
	f.doc.documentElement.dataset.praxityLearnerState = "pending";
	f.scriptFails("host-standalone");
	expect(readable(f.doc)).toEqual(allText);
});

it.each([
	{ other: "selfCheck", shown: allText },
	{ other: "writeDistractors", shown: firstTab },
])(
	"without the lifetime script, shows the text of tabs only beside a self-check, which stops them starting: $other",
	async ({ other, shown }) => {
		const f = await open(["tabs", other], {
			body: `${tabs()}${other === "selfCheck" ? selfCheck : "<div data-write-distractors></div>"}`,
			head: '<script src="self-check-lifetime-A.classic.js"></script>',
		});
		expect(readable(f.doc)).toEqual(shown);
	},
);

it("moves focus from a tab to its label, and marks the tabs as done so that rules count answers in them", async () => {
	const f = await open(["tabs"], { body: tabs() });
	const [, after] = f.doc.querySelectorAll<HTMLElement>("[role=tab]");
	after.focus();
	f.scriptFails("island-loader");
	expect(f.doc.activeElement?.outerHTML).toMatch(/^<h3 .*After.*<\/h3>$/);
	expect(f.doc.querySelector("[tabindex='0']")).toBeNull();
	expect(f.doc.querySelector("[data-island]:not([data-hydrated])")).toBeNull();
});

it.each([
	{ script: "rating", shown: firstTab, announced: [text.en] },
	{ script: "island-loader", shown: allText, announced: [] },
])(
	"a saved-answer message inside a tab silences the notice only once the tab's text is shown: $script",
	async ({ script, shown, announced }) => {
		const f = await open(["tabs", "rating"], { body: `${tabs()}${island("rating")}` });
		f.doc
			.querySelectorAll(".praxity-tabs-panel")[1]
			.insertAdjacentHTML("beforeend", '<p data-saved-answer="unavailable">Its own message</p>');
		f.hostReady();
		if (script === "rating") {
			await f.loader();
			await f.script("tabs", "arrive");
			await f.script("rating", "fail");
		} else f.scriptFails(script);
		await f.tick();
		expect(readable(f.doc)).toEqual(shown);
		expect(f.noticed()).toEqual([["rating", text.en]]);
		expect(f.announced).toEqual(announced);
	},
);

it.each(["en", "fr"] as const)(
	"says once, at the top of the page, that the LMS refused to save (%s)",
	async (lang) => {
		const f = await open([], { lang, body: "<h1>Practice</h1>" });
		f.hostReady();
		await f.tick(1_000);
		expect(f.saveNotices()).toEqual([]);
		f.refuses();
		f.refuses();
		await f.tick(1_000);
		expect(f.saveNotices()).toEqual([refused[lang]]);
		expect(f.doc.querySelector("main")?.firstElementChild?.textContent).toBe(refused[lang]);
		expect(f.doc.querySelector<HTMLElement>("[data-save-notice]")?.lang).toBe(lang);
		expect(f.announced).toEqual([refused[lang]]);
		expect(f.doc.activeElement).toBe(f.doc.body);
	},
);

it.each(["assessment", "assessmentGroup"])(
	"leaves a save refused during the page to the %s the learner can see",
	async (name) => {
		const f = await open([name], {
			body: `<section>${island(name)}</section><section hidden><p>Text</p></section>`,
		});
		const [question, text] = f.doc.querySelectorAll("section");
		f.hostReady();
		await f.loader();
		await f.script(name.replace("G", "-g"), "arrive");
		f.refuses();
		await f.tick(1_000);
		expect(f.saveNotices()).toEqual([]);
		(f.doc.getElementById("main-content") as HTMLElement).setAttribute("inert", "");
		await f.tick(1_000);
		expect(f.saveNotices()).toEqual([]);
		question.hidden = true;
		text.hidden = false;
		await f.tick(1_000);
		expect(f.saveNotices()).toEqual([refused.en]);
		question.hidden = false;
		question.setAttribute("inert", "");
		await f.tick(1_000);
		expect(f.saveNotices()).toEqual([refused.en]);
		question.removeAttribute("inert");
		await f.tick(1_000);
		expect(f.saveNotices()).toEqual([]);
		question.hidden = true;
		await f.tick(1_000);
		expect(f.saveNotices()).toEqual([refused.en]);
		expect(f.announced).toEqual([refused.en]);
	},
);

it.each(["save", "start"])(
	"tells a learner who arrives after a refused %s, above a page with a question",
	async (what) => {
		const f = await open(["assessment"]);
		if (what === "start") f.hostFails(false);
		f.refuses();
		if (what === "save") f.hostReady();
		await f.loader();
		await f.script("assessment", "arrive");
		await f.tick(1_000);
		expect(f.saveNotices()).toEqual([refused.en]);
		expect(f.announced).toEqual([refused.en]);
	},
);

it("speaks for a question whose script failed", async () => {
	const f = await open(["assessment"]);
	f.hostReady();
	await f.loader();
	await f.script("assessment", "fail");
	f.refuses();
	await f.tick(1_000);
	expect(f.saveNotices()).toEqual([refused.en]);
});

it("stands above the rating whose report the LMS refused", async () => {
	const f = await open(["rating"], {
		body: `<p>Text</p>${island("rating", '<input type="range">')}`,
	});
	f.hostReady();
	await f.loader();
	await f.script("rating", "arrive");
	f.doc.querySelector("input")?.focus();
	f.refuses();
	await f.tick(1_000);
	expect(f.doc.getElementById("block-rating")?.previousElementSibling?.textContent).toBe(
		refused.en,
	);
	expect(f.doc.activeElement).toBe(f.doc.querySelector("input"));
});

it("stands above the slides in a deck", async () => {
	const f = await open([], {
		body: '<div class="praxity-deck"><div class="deck-workspace"><p>Slide</p></div></div>',
	});
	f.refuses();
	await f.tick(1_000);
	expect(f.doc.querySelector(".deck-workspace")?.previousElementSibling?.textContent).toBe(
		refused.en,
	);
});
