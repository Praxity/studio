import type { LearnerBlockStateRuntime } from "@praxity/shared-blocks/learner-block-state";
import type { LearnerStateValue } from "@praxity/shared-blocks/learner-state";
import { selfCheckContentRevision } from "@praxity/shared-blocks/self-check-state";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { selfCheckDocument } from "../../template/src/self-check-document";
import { renderBlockHtml } from "../render-block-html";

const { loadBrowserModule } = vi.hoisted(() => ({ loadBrowserModule: vi.fn() }));
vi.mock("../../template/src/island-loader", () => ({ loadBrowserModule }));
vi.mock("@praxity/shared-blocks/motion", () => ({ installEntranceMotionGlobal: vi.fn() }));

const content = {
	task: "Explain.",
	model: "A reason.",
	parts: [{ id: "reason", label: "Reason", missed: "Add a reason.", evidence: null }],
};
vi.mock("../../template/src/self-check-asset", () => ({
	loadSelfCheckAsset: async () => ({ content }),
}));

const partFailed = {
	en: "Part of this page didn't load. Your answers here may not be saved, and you may not be able to continue. Copy any text you want to keep, then reload the page.",
	fr: "Une partie de cette page ne s’est pas chargée. Vos réponses pourraient ne pas être enregistrées, et vous ne pourrez peut-être pas continuer. Copiez le texte que vous voulez garder, puis rechargez la page.",
};
const doms: JSDOM[] = [];

beforeEach(() => {
	vi.resetModules();
	loadBrowserModule.mockReset();
});
afterEach(() => {
	for (const dom of doms.splice(0)) {
		dom.window.__praxitySelfCheckDocument?.dispose();
		dom.window.close();
	}
	vi.unstubAllGlobals();
});

async function open(
	islands: string[],
	{
		lang = "en",
		protocol = "https",
		failing = [] as string[],
		held = {} as Record<string, Promise<unknown>>,
		stored = undefined as LearnerStateValue | undefined,
		restored = "",
		host = undefined as ((win: Window) => Promise<unknown>) | undefined,
	} = {},
) {
	const block = {
		id: "check",
		type: "selfCheck",
		data: { required: true, content: { task: content.task, parts: [{ id: "reason" }] } },
	} as unknown as PraxityBlock;
	const markup = renderBlockHtml(block, { enabledIslands: new Set(["selfCheck"]) }).replace(
		'data-self-check-id="check"',
		`data-self-check-id="check" data-self-check-src="check.json" data-self-check-revision="${selfCheckContentRevision(content)}"`,
	);
	const config = { currentPage: 1, currentSlug: "one", blocks: [block], logic: {} };
	const dom = new JSDOM(
		`<html lang="${lang}" data-praxity-islands="${islands}" data-self-check-dependencies="check"><head><script src="island-loader.js"></script></head><body>${markup}<nav id="praxity-page-nav"><a href="two.html" data-page-number="2" data-page-slug="two">Next</a></nav><div id="praxity-live-region"></div><script id="praxity-config" type="application/json">${JSON.stringify(config)}</script></body></html>`,
		{ url: protocol === "file" ? "file:///course/page.html" : "https://course.example/page.html" },
	);
	doms.push(dom);
	const win = dom.window as unknown as Window & typeof globalThis;
	const doc = win.document;
	for (const [name, value] of Object.entries({
		window: win,
		document: doc,
		location: win.location,
		Event: win.Event,
		CustomEvent: win.CustomEvent,
		Element: win.Element,
		HTMLElement: win.HTMLElement,
		requestAnimationFrame: (effect: () => void) => setTimeout(effect),
		__PRAXITY_SELF_CHECK_BUILD__: "page-loading-test",
		__PRAXITY_SELF_CHECK_SUPPORT__: "self-check-support.js",
		__PRAXITY_SELF_CHECK_DOCUMENT__: "self-check-document.js",
	}))
		vi.stubGlobal(name, value);
	const box = doc.querySelector("textarea") as HTMLTextAreaElement;
	box.value = restored;
	await import("../../template/src/islands/self-check-implementation");
	Object.assign(win, {
		PraxitySelfCheckIsland: await import("../../template/src/islands/island-self-check"),
	});
	const { selfCheckSupport } = await import("../../template/src/islands/self-check-support");
	Object.assign(win, { __praxitySelfCheckSupport: selfCheckSupport });
	loadBrowserModule.mockImplementation(async (url: string) => {
		if (url.includes("self-check-support")) return { selfCheckSupport };
		const name = url.match(/island-([\w-]+)\.js/)?.[1] ?? "";
		await held[name];
		if (failing.includes(name)) throw new Error("offline");
		return { attachIsland: () => undefined };
	});
	const values = new Map<string, LearnerStateValue>();
	if (stored) values.set("check", stored);
	const provider = {
		get: (id: string) => values.get(id),
		set: (id: string, value: LearnerStateValue) => void values.set(id, value),
		getPolicy: () => "device",
	} as LearnerBlockStateRuntime;
	selfCheckDocument(doc, !!host);
	if (host) await host(win);
	else win.__praxityBlockState = provider;
	const failed = vi.fn();
	win.addEventListener("praxity:islands-failed", failed);
	await import("../../template/src/island-bootstrap");
	const settle = () => new Promise((done) => setTimeout(done, 30));
	await settle();
	return {
		win,
		box,
		values,
		failed,
		settle,
		next: () => doc.querySelector("nav a") as HTMLAnchorElement,
		reason: () => doc.querySelector("[data-completion-reason] > span")?.textContent,
		gateRetry: () => doc.querySelector<HTMLButtonElement>("[data-self-check-gate-retry]"),
		check: () => doc.querySelector<HTMLButtonElement>('[data-self-check-action="check"]')?.click(),
		parts: () => doc.querySelector<HTMLElement>("[data-self-check-parts]"),
	};
}

it("checks the text the browser put back when nothing was saved", async () => {
	const page = await open(["selfCheck"], { restored: "Words from before the reload" });
	expect(page.box.value).toBe("Words from before the reload");
	page.check();
	await page.settle();
	expect(page.box.value).toBe("Words from before the reload");
	expect(page.parts()?.hidden).toBe(false);
	expect(page.values.get("check")).toMatchObject({
		draft: { answer: "Words from before the reload" },
	});
});

it("shows the saved answer instead of the text the browser put back", async () => {
	const page = await open(["selfCheck"], {
		restored: "Older words",
		stored: {
			version: 1,
			kind: "self-check",
			draft: { answer: "Saved words", ticked: [], shown: false },
			submitted: null,
		},
	});
	page.check();
	await page.settle();
	expect(page.box.value).toBe("Saved words");
	expect(page.values.get("check")).toMatchObject({ draft: { answer: "Saved words" } });
});

it.each([
	["https", ["selfCheck", "tabs"]],
	["https", ["selfCheck", "logic", "tabs"]],
	["file", ["selfCheck", "logic", "tabs"]],
])("%s: opens Next when another activity's file fails, with %s", async (protocol, islands) => {
	const page = await open(islands, { protocol, failing: ["tabs"] });
	expect(page.failed).toHaveBeenCalled();
	expect(page.reason()).toBeUndefined();
	expect(page.next().getAttribute("aria-disabled")).toBeNull();
	expect(page.next().getAttribute("href")).toBe("two.html");
	expect(page.win.__praxitySelfCheckDocument?.consumers.forwardReady()).toBe(true);
});

it("keeps Next closed after a failed file until the page's rules have arrived", async () => {
	let arrive!: (value?: unknown) => void;
	const logic = new Promise((done) => {
		arrive = done;
	});
	const page = await open(["selfCheck", "logic", "tabs"], { failing: ["tabs"], held: { logic } });
	expect(page.failed).toHaveBeenCalled();
	expect(page.next().getAttribute("aria-disabled")).toBe("true");
	arrive();
	await page.settle();
	expect(page.next().getAttribute("aria-disabled")).toBeNull();
});

it.each(["en", "fr"] as const)(
	"says that part of the page is missing and offers Retry when the rules fail (%s)",
	async (lang) => {
		const page = await open(["selfCheck", "logic"], { lang, failing: ["logic"] });
		expect(page.next().getAttribute("aria-disabled")).toBe("true");
		expect(page.reason()).toBe(partFailed[lang]);
		expect(page.gateRetry()?.closest("[hidden]")).toBeNull();
		expect(page.gateRetry()?.textContent).toBe(lang === "en" ? "Retry" : "Réessayer");
	},
);

it.each(["scorm12", "scorm2004"] as const)(
	"%s: ending the course keeps the answer on the page and writes nothing more",
	async (format) => {
		const values: Record<string, string> = {};
		const calls: string[] = [];
		const act = (name: string) => {
			calls.push(name);
			return "true";
		};
		const lms = {
			Initialize: () => act("Initialize"),
			Terminate: () => act("Terminate"),
			Finish: () => act("Terminate"),
			Commit: () => act("Commit"),
			GetValue: (key: string) => values[key] ?? "",
			SetValue: (key: string, value: string) => {
				values[key] = value;
				return act("SetValue");
			},
			GetLastError: () => "0",
			GetErrorString: () => "",
			GetDiagnostic: () => "",
		};
		const page = await open(["selfCheck"], {
			host: async (win) => {
				vi.stubGlobal("sessionStorage", win.sessionStorage);
				Object.assign(win, {
					API_1484_11: lms,
					API: Object.fromEntries(Object.entries(lms).map(([name, run]) => [`LMS${name}`, run])),
				});
				for (const [id, value] of Object.entries({
					"praxity-deployment-config": { format },
					"praxity-host-config": {
						version: 1,
						courseId: "ended",
						pageId: "one",
						pageTitle: "One",
						currentPage: 1,
						totalPages: 1,
						currentSlug: "one",
						availableSlugs: ["one"],
						pageIdMap: { one: "one" },
						completionMethod: "allPages",
						pageRole: "content",
						blockStatePolicy: { check: "lms" },
						strings: {},
					},
				})) {
					const script = win.document.createElement("script");
					script.id = id;
					script.type = "application/json";
					script.textContent = JSON.stringify(value);
					win.document.body.append(script);
				}
				await (format === "scorm12"
					? import("../../template/src/hosts/scorm12")
					: import("../../template/src/hosts/scorm2004"));
			},
		});
		const type = (text: string) => {
			page.box.value = text;
			page.box.dispatchEvent(new page.win.Event("input", { bubbles: true }));
		};
		type("My reason");
		page.check();
		await page.settle();
		page.box
			.closest("[data-self-check]")
			?.querySelector<HTMLButtonElement>('[data-self-check-action="show-feedback"]')
			?.click();
		await page.settle();
		expect(values["cmi.suspend_data"]).toContain("My reason");

		const { navigatePageAction } = await import("@praxity/shared-blocks/viewer/navigate-page");
		expect(
			navigatePageAction("__end_lesson__", {
				currentPage: 1,
				currentSlug: "one",
				pages: [{ slug: "one" }],
				pageIdMap: { one: "one" },
			}),
		).toBe(true);
		await page.settle();
		expect(page.box.value).toBe("My reason");
		expect(calls.at(-1)).toBe("Terminate");
		const saved = { ...values };
		type("My reason, and more");
		await page.settle();
		page.win.dispatchEvent(new page.win.PageTransitionEvent("pagehide"));
		expect(page.box.value).toBe("My reason, and more");
		expect(calls.at(-1)).toBe("Terminate");
		expect(values).toEqual(saved);
		expect(page.failed).not.toHaveBeenCalled();
	},
);
