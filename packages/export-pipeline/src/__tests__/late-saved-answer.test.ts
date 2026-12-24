import type { LearnerBlockStateRuntime } from "@praxity/shared-blocks/learner-block-state";
import { createWriteDistractorsRules } from "@praxity/shared-blocks/write-distractors-content";
import { createWriteDistractorsSession } from "@praxity/shared-blocks/write-distractors-session";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CourseHostConfig } from "../../template/src/hosts/course-host";
import { bufferPrivateBlockState } from "../../template/src/hosts/privacy-bootstrap";
import { privacySupport } from "../../template/src/hosts/privacy-support";
import { createPrivateBlockStateRuntime } from "../../template/src/hosts/private-block-state";
import { selfCheckDocument } from "../../template/src/self-check-document";
import { disposeSelfCheckDocument, selfCheckRuntime } from "../../template/src/self-check-runtime";
import { attachWriteDistractors } from "../patterns/write-distractors/enhance";
import { renderWriteDistractors } from "../patterns/write-distractors/render";
import { installDistractorReveal } from "../patterns/write-distractors/reveal";
import { Scorm12Runtime } from "../scorm/api/scorm12";
import { Scorm2004Runtime } from "../scorm/api/scorm2004";
import { LocalStorageRuntime } from "../scorm/local-storage-runtime";

const { loadBrowserModule } = vi.hoisted(() => ({ loadBrowserModule: vi.fn() }));
vi.mock("../../template/src/island-loader", () => ({ loadBrowserModule }));
vi.mock("@praxity/shared-blocks/motion", () => ({ installEntranceMotionGlobal: vi.fn() }));

type Activity = "selfCheck" | "writeDistractors";
type Script = Activity | "draft" | "support";
const revision = `sha256:${"a".repeat(64)}`;
const saved = {
	selfCheck: (answer: string) => ({
		version: 1,
		kind: "self-check",
		draft: { answer, ticked: [], shown: false },
		submitted: null,
	}),
	writeDistractors: (answer: string) => ({
		version: 1,
		kind: "write-distractors",
		contentRevision: revision,
		value: {
			answer,
			hadIt: null,
			options: [{ text: "", misconception: "", custom: "" }],
			shown: false,
		},
	}),
};
const messages = {
	en: {
		loading: "Checking for a saved answer. You can write here in a moment.",
		ready: "The answer box is ready.",
		shown: "Your earlier answer is shown.",
		below: "Your previous work could not be restored. Any readable text is kept below for copying.",
		changed:
			"This activity has changed. Your previous comparison is no longer current. Any readable text is kept below for copying.",
		notSaved: "Your latest work is not saved. Keep a copy before leaving this page.",
		device:
			"An earlier answer may be saved on this device, but it can't be shown right now. What you type now will not be saved. Keep a copy, then reload this page to try again.",
		lms: "If you answered this before, your answer may still be saved, but it can't be shown right now. What you type now will not be saved. Keep a copy, then reload this page to try again.",
	},
	fr: {
		loading: "Recherche d’une réponse enregistrée. Vous pourrez écrire ici dans un instant.",
		ready: "La zone de réponse est prête.",
		shown: "Votre réponse précédente est affichée.",
		below:
			"Votre travail précédent n'a pas pu être restauré. Tout texte lisible est conservé ci-dessous pour être copié.",
		changed:
			"Cette activité a changé. Votre comparaison précédente n'est plus à jour. Tout texte lisible est conservé ci-dessous pour être copié.",
		notSaved:
			"Votre travail le plus récent n'est pas enregistré. Gardez-en une copie avant de quitter cette page.",
		device:
			"Une réponse précédente est peut-être enregistrée sur cet appareil, mais elle ne peut pas être affichée pour le moment. Ce que vous saisissez maintenant ne sera pas enregistré. Gardez-en une copie, puis rechargez cette page pour réessayer.",
		lms: "Si vous avez déjà répondu ici, votre réponse est peut-être encore enregistrée, mais elle ne peut pas être affichée pour le moment. Ce que vous saisissez maintenant ne sera pas enregistré. Gardez-en une copie, puis rechargez cette page pour réessayer.",
	},
};
const doms: JSDOM[] = [];

beforeEach(() => {
	vi.useFakeTimers();
	vi.resetModules();
	loadBrowserModule.mockReset();
});
afterEach(() => {
	for (const dom of doms.splice(0)) {
		disposeSelfCheckDocument(dom.window.document);
		dom.window.close();
	}
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

function open(
	activities: Activity[],
	{ lang = "en" as "en" | "fr", policy = "device" as "device" | "lms" } = {},
) {
	const page = {
		courseId: "course",
		strings: {},
		blockStatePolicy: { selfCheck: policy, writeDistractors: "device" },
	} as unknown as CourseHostConfig;
	const markup = {
		selfCheck: `<div data-self-check data-self-check-id="selfCheck" data-self-check-revision="revision" data-self-check-src="check.json" lang="${lang}"><textarea id="answer" aria-describedby="help"></textarea><p id="help"></p></div>`,
		writeDistractors: renderWriteDistractors(
			{ question: "Question", count: 1, items: [{ id: "one" }] },
			{
				prefix: "wd",
				lang,
				headingLevel: 2,
				reference: {
					blockId: "writeDistractors",
					path: "wd.js",
					contentRevision: revision,
					sha256: "a",
				},
			},
		),
	};
	const dom = new JSDOM(
		`<html lang="${lang}" data-praxity-islands="${activities}"><head><script src="island-loader.js"></script></head><body>${activities.map((name) => markup[name]).join("")}<div id="praxity-live-region" aria-live="polite"></div><script id="praxity-host-config" type="application/json">${JSON.stringify(page)}</script></body></html>`,
		{ url: "https://course.example/page.html", pretendToBeVisual: true },
	);
	doms.push(dom);
	const win = dom.window as unknown as Window & typeof globalThis;
	const doc = win.document;
	Object.assign(win, {
		setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args),
		clearTimeout: (...args: Parameters<typeof clearTimeout>) => clearTimeout(...args),
		__praxitySelfCheckCore: {
			implementation: () => new Promise(() => {}),
			start: () => selfCheckRuntime(doc),
		},
	});
	for (const [name, value] of Object.entries({
		window: win,
		document: doc,
		location: win.location,
		Event: win.Event,
		CustomEvent: win.CustomEvent,
		requestAnimationFrame: (effect: () => void) => setTimeout(effect),
		__PRAXITY_SELF_CHECK_BUILD__: "late-answer-test",
		__PRAXITY_SELF_CHECK_SUPPORT__: "self-check-support.js",
		__PRAXITY_DISTRACTORS_DRAFT__: "write-distractors-draft.js",
		__PRAXITY_DISTRACTORS_SUPPORT__: "write-distractors-support.js",
	}))
		vi.stubGlobal(name, value);
	const loads = {} as Record<Script, { deliver(): Promise<void>; fail(): Promise<void> }>;
	const rules = {
		...createWriteDistractorsRules({
			question: "Question",
			rightAnswer: "Right answer",
			count: 1,
			misconceptions: [{ id: "one", label: "One" }],
			authorOptions: [{ misconception: "one", text: "Wrong option" }],
		}),
		contentRevision: revision,
	};
	const content = { load: (_id: string) => Promise.resolve(rules) };
	const modules = {
		selfCheck: {},
		writeDistractors: { attachIsland: () => attachWriteDistractors(doc) },
		draft: { createWriteDistractorsSession },
		support: {
			loadWriteDistractorsAsset: (reference: { blockId: string }) =>
				content.load(reference.blockId),
			installDistractorReveal,
		},
	};
	const scripts = {
		"island-self-check": "selfCheck",
		"island-write-distractors": "writeDistractors",
		"write-distractors-draft": "draft",
		"write-distractors-support": "support",
	} as const;
	loadBrowserModule.mockImplementation((url: string) => {
		const name = Object.entries(scripts).find(([file]) => url.includes(file))?.[1];
		if (!name) return new Promise(() => {});
		return new Promise((resolve, reject) => {
			loads[name] = {
				deliver: () => settle(() => resolve(modules[name])),
				fail: () => settle(() => reject(new Error("denied"))),
			};
		});
	});
	const root = (name: Activity) =>
		doc.querySelector<HTMLElement>(
			name === "selfCheck" ? "[data-self-check]" : "[data-write-distractors]",
		) as HTMLElement;
	const answer = (name: Activity) =>
		root(name).querySelector<HTMLTextAreaElement>("textarea") as HTMLTextAreaElement;
	return {
		doc,
		win,
		page,
		loads,
		content,
		answer,
		notice: (name: Activity) => root(name).querySelector("[data-saved-answer]")?.textContent,
		live: () => doc.getElementById("praxity-live-region")?.textContent,
		async start() {
			selfCheckDocument(doc, true);
			await import("../../template/src/island-bootstrap");
		},
		admit(provider: LearnerBlockStateRuntime) {
			return settle(() => {
				win.__praxityBlockState = provider;
				const owner = win.__praxitySelfCheckDocument;
				const lifetime = owner?.lifetime();
				if (lifetime) owner?.admit(lifetime);
				win.dispatchEvent(new win.Event("praxity:runtime-ready"));
			});
		},
		type(name: Activity, text: string) {
			const box = answer(name);
			box.focus();
			if (box.readOnly) return settle(() => {});
			box.value = text;
			return settle(() => box.dispatchEvent(new win.Event("input", { bubbles: true })));
		},
		storage: () => JSON.stringify({ ...win.localStorage }),
		device() {
			return createPrivateBlockStateRuntime(
				new LocalStorageRuntime(win.localStorage, "course"),
				page,
				win,
			);
		},
	};
}
async function settle(effect: () => void) {
	effect();
	await vi.advanceTimersByTimeAsync(0);
}
function scormApi(win: Window) {
	const values = new Map<string, string>([
		["cmi.core.entry", "resume"],
		["cmi.entry", "resume"],
	]);
	const get = (key: string) => values.get(key) ?? "";
	const set = (key: string, value: string) => {
		values.set(key, value);
		return "true";
	};
	const yes = () => "true",
		none = () => "0";
	Object.assign(win, {
		API: {
			LMSInitialize: yes,
			LMSFinish: yes,
			LMSCommit: yes,
			LMSGetLastError: none,
			LMSGetValue: get,
			LMSSetValue: set,
		},
		API_1484_11: {
			Initialize: yes,
			Terminate: yes,
			Commit: yes,
			GetLastError: none,
			GetValue: get,
			SetValue: set,
		},
	});
}
const pages: Activity[][] = [
	["selfCheck"],
	["writeDistractors"],
	["selfCheck", "writeDistractors"],
];
const other = (name: Activity): Activity =>
	name === "selfCheck" ? "writeDistractors" : "selfCheck";

describe.each(pages.map((activities) => ({ activities })))("a page with $activities", (table) => {
	const { activities } = table;
	const read = async (f: ReturnType<typeof open>, name: Activity) => {
		await f.loads[name].deliver();
		if (name === "writeDistractors") await f.loads.draft?.deliver();
	};

	it("keeps each box closed until its own script has read the stored answer", async () => {
		const f = open(activities);
		const provider = f.device();
		for (const name of activities) {
			provider.set(name, saved[name]("Sam wrote this") as never);
			f.answer(name).value = "Older words the browser put back";
		}
		const before = f.storage();
		await f.start();
		await f.admit(provider);
		for (const name of activities) {
			await f.type(name, "Too early");
			expect(f.answer(name).readOnly).toBe(true);
		}
		const waiting = new Set(activities);
		for (const name of activities) {
			await read(f, name);
			waiting.delete(name);
			for (const each of activities) {
				expect(f.answer(each).readOnly).toBe(waiting.has(each));
				if (!waiting.has(each)) expect(f.answer(each).value).toBe("Sam wrote this");
			}
		}
		expect(f.storage()).toBe(before);
		for (const name of activities) {
			await f.type(name, "Sam rewrote this");
			expect(provider.get(name)).toEqual(saved[name]("Sam rewrote this"));
		}
	});

	it("shows and announces nothing on a normal load with nothing saved", async () => {
		const f = open(activities);
		await f.start();
		await vi.advanceTimersByTimeAsync(1_100);
		await f.admit(f.device());
		for (const name of activities) await f.loads[name].deliver();
		await vi.advanceTimersByTimeAsync(30_000);
		for (const name of activities) {
			expect(f.answer(name).readOnly).toBe(false);
			expect(f.notice(name)).toBeUndefined();
		}
		expect(f.live()).toBe("");
	});

	it("opens every box for good after 20 seconds, and a late script changes nothing", async () => {
		const f = open(activities);
		const provider = f.device();
		for (const name of activities) provider.set(name, saved[name]("Sam wrote this") as never);
		const before = f.storage();
		await f.start();
		await f.admit(provider);
		await vi.advanceTimersByTimeAsync(19_900);
		for (const name of activities) expect(f.answer(name).readOnly).toBe(true);
		await vi.advanceTimersByTimeAsync(200);
		for (const name of activities) {
			expect(f.notice(name)).toBe(messages.en.device);
			await f.type(name, "New words");
			await f.loads[name].deliver();
			await f.type(name, "New words and more");
			expect(f.answer(name).value).toBe("New words and more");
			expect(f.notice(name)).toBe(messages.en.device);
		}
		expect(f.loads.draft).toBeUndefined();
		expect(f.storage()).toBe(before);
	});

	it("opens every box when the host fails, and admits nothing later", async () => {
		const f = open(activities, { policy: "lms" });
		await f.start();
		await settle(() => f.win.dispatchEvent(new f.win.Event("praxity:host-failed")));
		for (const name of activities) {
			expect(f.answer(name).readOnly).toBe(false);
			expect(f.notice(name)).toBe(name === "selfCheck" ? messages.en.lms : messages.en.device);
		}
	});

	it("keeps words that storage refused when the learner comes back with Back", async () => {
		const f = open(activities);
		const provider = f.device();
		await f.start();
		await f.admit(provider);
		for (const name of activities) await f.loads[name].deliver();
		vi.spyOn(Object.getPrototypeOf(f.win.localStorage), "setItem").mockImplementation(() => {
			throw new f.win.DOMException("Full", "QuotaExceededError");
		});
		for (const name of activities) await f.type(name, "Only in the box");
		await f.loads.draft?.deliver();
		const transition = (type: string) =>
			settle(() => f.win.dispatchEvent(new f.win.PageTransitionEvent(type, { persisted: true })));
		await transition("pagehide");
		for (const name of activities) expect(f.answer(name).readOnly).toBe(true);
		await transition("pageshow");
		await f.admit(provider);
		for (const name of activities) {
			expect(f.answer(name).value).toBe("Only in the box");
			expect(f.answer(name).readOnly).toBe(false);
		}
	});

	it.each(activities)("a failure in the %s script opens only its own box", async (name) => {
		const f = open(activities);
		const provider = f.device();
		for (const each of activities) provider.set(each, saved[each]("Sam wrote this") as never);
		const before = f.storage();
		await f.start();
		await f.admit(provider);
		await f.loads[name].fail();
		await f.type(name, "New words");
		expect(f.answer(name).value).toBe("New words");
		expect(f.notice(name)).toBe(messages.en.device);
		if (activities.length > 1) {
			expect(f.answer(other(name)).readOnly).toBe(true);
			await read(f, other(name));
			expect(f.answer(other(name)).value).toBe("Sam wrote this");
			expect(f.answer(other(name)).readOnly).toBe(false);
			expect(f.notice(name)).toBe(messages.en.device);
		}
		expect(f.storage()).toBe(before);
	});
});

describe.each(["en", "fr"] as const)("%s wording", (lang) => {
	it("waits 1.2 seconds, then says the page is checking, and says when the learner's box opens", async () => {
		const f = open(["selfCheck", "writeDistractors"], { lang });
		await f.start();
		await vi.advanceTimersByTimeAsync(1_199);
		expect(f.notice("selfCheck")).toBeUndefined();
		await vi.advanceTimersByTimeAsync(1);
		expect(f.notice("selfCheck")).toBe(messages[lang].loading);
		expect(f.live()).toBe(messages[lang].loading);
		expect(f.answer("selfCheck").getAttribute("aria-describedby")).toBe("help answer-saved-answer");
		await f.admit(f.device());
		await f.loads.selfCheck.deliver();
		expect(f.notice("selfCheck")).toBeUndefined();
		expect(f.live()).toBe(messages[lang].loading);
		f.answer("writeDistractors").focus();
		await f.loads.writeDistractors.deliver();
		expect(f.notice("writeDistractors")).toBeUndefined();
		expect(f.live()).toBe(messages[lang].ready);
	});

	it("says so at once when the learner enters a closed box", async () => {
		const f = open(["selfCheck", "writeDistractors"], { lang });
		await f.start();
		f.answer("selfCheck").focus();
		expect(f.notice("selfCheck")).toBe(messages[lang].loading);
		expect(f.live()).toBe(messages[lang].loading);
		expect(f.notice("writeDistractors")).toBeUndefined();
	});

	it("keeps saying so in the learner's box until no box is waiting", async () => {
		const f = open(["selfCheck", "writeDistractors"], { lang });
		await f.start();
		await f.admit(f.device());
		f.answer("writeDistractors").focus();
		await f.loads.selfCheck.deliver();
		expect(f.answer("selfCheck").readOnly).toBe(false);
		expect(f.notice("writeDistractors")).toBe(messages[lang].loading);
		expect(f.live()).toBe(messages[lang].loading);
		f.answer("writeDistractors").blur();
		await f.loads.writeDistractors.deliver();
		await f.loads.draft?.deliver();
		expect(f.answer("writeDistractors").readOnly).toBe(false);
		expect(f.live()).toBe("");
	});

	it("says each box is ready to a learner who moves from one to the other", async () => {
		const f = open(["selfCheck", "writeDistractors"], { lang });
		await f.start();
		await vi.advanceTimersByTimeAsync(1_300);
		f.answer("selfCheck").focus();
		await f.admit(f.device());
		await f.loads.selfCheck.deliver();
		expect(f.live()).toBe(messages[lang].ready);
		f.answer("writeDistractors").focus();
		expect(f.live()).toBe(messages[lang].loading);
		await f.loads.writeDistractors.deliver();
		await f.loads.draft?.deliver();
		expect(f.live()).toBe(messages[lang].ready);
	});

	it.each(["device", "lms"] as const)("explains an unread %s answer", async (policy) => {
		const f = open(["selfCheck"], { lang, policy });
		await f.start();
		await vi.advanceTimersByTimeAsync(20_100);
		expect(f.notice("selfCheck")).toBe(messages[lang][policy]);
		expect(f.live()).toBe(messages[lang][policy]);
		expect(f.answer("selfCheck").getAttribute("aria-describedby")).toBe("help answer-saved-answer");
	});
});

it.each([
	["privacy-bootstrap-ABCDEFGH.js", false],
	["scorm-support-ABCDEFGH.js", false],
	["host-runtime-ABCDEFGH.js", false],
	["island-loader-ABCDEFGH.js", false],
	["private-choice-bootstrap-ABCDEFGH.js", true],
	["review-comments.js", true],
])("%s failing leaves the box closed: %s", async (file, closed) => {
	const f = open(["selfCheck"]);
	await f.start();
	const script = f.doc.createElement("script");
	script.src = file;
	script.type = "text/plain";
	f.doc.head.append(script);
	script.dispatchEvent(new f.win.Event("error"));
	expect(f.answer("selfCheck").readOnly).toBe(closed);
});

it("closes a box that the browser reads after the head script", async () => {
	const f = open(["selfCheck"]);
	const readyState = vi.spyOn(f.doc, "readyState", "get").mockReturnValue("loading");
	const root = f.doc.querySelector("[data-self-check]") as HTMLElement;
	root.remove();
	await f.start();
	f.doc.body.prepend(root);
	await vi.advanceTimersByTimeAsync(0);
	expect(f.answer("selfCheck").readOnly).toBe(true);
	await vi.advanceTimersByTimeAsync(25_000);
	expect(f.answer("selfCheck").readOnly).toBe(true);
	readyState.mockReturnValue("interactive");
	f.doc.dispatchEvent(new f.win.Event("readystatechange"));
	await vi.advanceTimersByTimeAsync(19_900);
	expect(f.answer("selfCheck").readOnly).toBe(true);
	await vi.advanceTimersByTimeAsync(200);
	expect(f.answer("selfCheck").readOnly).toBe(false);
});

it("leaves the boxes unmarked after Back until the browser has put text back or the learner enters", async () => {
	const f = open(["selfCheck", "writeDistractors"]);
	Object.assign(f.win.performance, { getEntriesByType: () => [{ type: "back_forward" }] });
	const selfCheck = f.answer("selfCheck");
	const writeDistractors = f.answer("writeDistractors");
	await f.start();
	expect([selfCheck.readOnly, writeDistractors.readOnly]).toEqual([false, false]);
	writeDistractors.focus();
	expect([selfCheck.readOnly, writeDistractors.readOnly]).toEqual([false, true]);
	selfCheck.value = "Put back";
	await settle(() => f.win.dispatchEvent(new f.win.Event("pageshow")));
	expect([selfCheck.readOnly, writeDistractors.readOnly]).toEqual([true, true]);
	await f.admit(f.device());
	await f.loads.selfCheck.deliver();
	expect(selfCheck.readOnly).toBe(false);
	expect(selfCheck.value).toBe("Put back");
});

it("leaves a box open that opened before the page was shown after Back", async () => {
	const f = open(["selfCheck"]);
	Object.assign(f.win.performance, { getEntriesByType: () => [{ type: "back_forward" }] });
	await f.start();
	await settle(() => f.win.dispatchEvent(new f.win.Event("praxity:host-failed")));
	await settle(() => f.win.dispatchEvent(new f.win.Event("pageshow")));
	expect(f.answer("selfCheck").readOnly).toBe(false);
	f.answer("selfCheck").focus();
	expect(f.answer("selfCheck").readOnly).toBe(false);
});

it("warns in every box when a shared script fails while the page is still being read", async () => {
	const f = open(["selfCheck"]);
	const readyState = vi.spyOn(f.doc, "readyState", "get").mockReturnValue("loading");
	const root = f.doc.querySelector("[data-self-check]") as HTMLElement;
	root.remove();
	await f.start();
	const script = f.doc.createElement("script");
	script.src = "host-scorm12-ABCDEFGH.js";
	script.type = "text/plain";
	f.doc.head.append(script);
	script.dispatchEvent(new f.win.Event("error"));
	f.doc.body.prepend(root);
	await vi.advanceTimersByTimeAsync(0);
	readyState.mockReturnValue("interactive");
	f.doc.dispatchEvent(new f.win.Event("readystatechange"));
	expect(f.answer("selfCheck").readOnly).toBe(false);
	expect(f.notice("selfCheck")).toBe(messages.en.device);
});

it.each([
	["scorm12", Scorm12Runtime],
	["scorm2004", Scorm2004Runtime],
] as const)("%s opens with the answer the LMS kept", async (_format, Runtime) => {
	const f = open(["selfCheck"], { policy: "lms" });
	scormApi(f.win);
	const runtime = new Runtime("course");
	runtime.initialize();
	const provider = createPrivateBlockStateRuntime(runtime, f.page, f.win);
	provider.set("selfCheck", saved.selfCheck("Sam wrote this") as never);
	await f.start();
	await f.admit(provider);
	await f.type("selfCheck", "Too early");
	await f.loads.selfCheck.deliver();
	expect(f.answer("selfCheck").value).toBe("Sam wrote this");
	expect(provider.get("selfCheck")).toEqual(saved.selfCheck("Sam wrote this"));
});

describe("write the wrong options, when the script that keeps drafts is late", () => {
	const waiting = async () => {
		const f = open(["writeDistractors"]);
		const provider = f.device();
		provider.set("writeDistractors", saved.writeDistractors("Sam wrote this") as never);
		await f.start();
		await f.admit(provider);
		await f.loads.writeDistractors.deliver();
		expect(f.answer("writeDistractors").readOnly).toBe(true);
		return { ...f, provider, before: f.storage() };
	};

	it("attaches nothing when that script arrives after the time limit", async () => {
		const f = await waiting();
		await vi.advanceTimersByTimeAsync(20_100);
		await f.type("writeDistractors", "New words");
		await f.loads.draft.deliver();
		await f.type("writeDistractors", "New words and more");
		expect(f.answer("writeDistractors").value).toBe("New words and more");
		expect(f.notice("writeDistractors")).toBe(messages.en.device);
		expect(f.storage()).toBe(f.before);
	});

	describe.each([
		["en", "Your latest work is not saved. Keep a copy before leaving this page."],
		[
			"fr",
			"Votre travail le plus récent n'est pas enregistré. Gardez-en une copie avant de quitter cette page.",
		],
	] as const)("and nothing was saved before (%s)", (lang, warning) => {
		const writing = async () => {
			const f = open(["writeDistractors"], { lang });
			const provider = f.device();
			await f.start();
			await f.admit(provider);
			await f.loads.writeDistractors.deliver();
			const line = f.doc.querySelector("[data-distractor-save]") as HTMLElement;
			const status = f.doc.querySelector("[data-distractor-status]") as HTMLElement;
			const warned = () => [line.hidden ? "" : line.textContent, status.textContent];
			await f.type("writeDistractors", "First words");
			return { ...f, provider, line, warned };
		};

		it("says the words are not saved while that script is on its way", async () => {
			const f = await writing();
			await vi.advanceTimersByTimeAsync(1_000);
			expect(f.warned()).toEqual(["", ""]);
			await f.type("writeDistractors", "First words and more");
			await vi.advanceTimersByTimeAsync(300);
			expect(f.warned()).toEqual([warning, warning]);
			await f.loads.draft.deliver();
			await vi.advanceTimersByTimeAsync(100);
			expect(f.line.hidden).toBe(true);
			expect(f.answer("writeDistractors").value).toBe("First words and more");
			expect(f.storage()).toContain("First words and more");
		});

		it("says it again for words written later in another activity", async () => {
			const f = open(["writeDistractors"], { lang });
			const first = f.doc.querySelector("[data-write-distractors]") as HTMLElement;
			first.insertAdjacentHTML(
				"afterend",
				first.outerHTML.replaceAll("writeDistractors", "second").replaceAll("wd-", "second-"),
			);
			await f.start();
			await f.admit(f.device());
			await f.loads.writeDistractors.deliver();
			await f.type("writeDistractors", "First words");
			await vi.advanceTimersByTimeAsync(5_000);
			const second = f.doc.querySelector("textarea[id^=second-]") as HTMLTextAreaElement;
			const line = f.doc.querySelectorAll<HTMLElement>("[data-distractor-save]")[1];
			expect(line.hidden).toBe(true);
			second.value = "Other words";
			await settle(() => second.dispatchEvent(new f.win.Event("input", { bubbles: true })));
			await vi.advanceTimersByTimeAsync(1_300);
			expect(line.hidden).toBe(false);
			expect(line.textContent).toBe(warning);
		});

		it("says only that the script failed when it fails promptly", async () => {
			const f = await writing();
			await f.loads.draft.fail();
			await vi.advanceTimersByTimeAsync(5_000);
			expect(f.warned()).toEqual(["", ""]);
			expect(f.notice("writeDistractors")).toBe(messages[lang].device);
		});

		it("says it again after Back while that script is still on its way", async () => {
			const f = await writing();
			f.win.dispatchEvent(new f.win.Event("pagehide"));
			const event = new f.win.Event("pageshow");
			Object.defineProperty(event, "persisted", { value: true });
			f.win.dispatchEvent(event);
			await f.admit(f.provider);
			await vi.advanceTimersByTimeAsync(1_300);
			expect(f.warned()).toEqual([warning, warning]);
			expect(f.answer("writeDistractors").value).toBe("First words");
		});

		it("says nothing when that script arrives promptly", async () => {
			const f = await writing();
			await vi.advanceTimersByTimeAsync(1_000);
			await f.loads.draft.deliver();
			await vi.advanceTimersByTimeAsync(5_000);
			expect(f.warned()).toEqual(["", ""]);
		});

		it("stops saying it in the status text once the words are stored", async () => {
			const f = await writing();
			await vi.advanceTimersByTimeAsync(1_300);
			expect(f.warned()).toEqual([warning, warning]);
			await f.loads.draft.deliver();
			await vi.advanceTimersByTimeAsync(5_000);
			expect(f.storage()).toContain("First words");
			expect(f.warned()).toEqual(["", ""]);
		});

		it("doesn't say it to a learner who comes back to the tab after the words were stored", async () => {
			const f = await writing();
			const frames: Array<() => void> = [];
			vi.stubGlobal("requestAnimationFrame", (effect: () => void) => frames.push(effect));
			await vi.advanceTimersByTimeAsync(1_300);
			await f.loads.draft.deliver();
			expect(f.storage()).toContain("First words");
			for (const frame of frames) frame();
			expect(f.warned()).toEqual(["", ""]);
		});

		it("says it only while there are words in the box", async () => {
			const f = await writing();
			await f.type("writeDistractors", "");
			await vi.advanceTimersByTimeAsync(5_000);
			expect(f.warned()).toEqual(["", ""]);
			await f.type("writeDistractors", "Other words");
			await vi.advanceTimersByTimeAsync(1_300);
			expect(f.warned()).toEqual([warning, warning]);
			await f.type("writeDistractors", "");
			await vi.advanceTimersByTimeAsync(100);
			expect(f.warned()).toEqual(["", ""]);
		});

		it("still says that storage refused the words after Back", async () => {
			const f = await writing();
			await f.loads.draft.deliver();
			vi.spyOn(Object.getPrototypeOf(f.win.localStorage), "setItem").mockImplementation(() => {
				throw new f.win.DOMException("Full", "QuotaExceededError");
			});
			await f.type("writeDistractors", "First words and more");
			await vi.advanceTimersByTimeAsync(100);
			f.win.dispatchEvent(new f.win.Event("pagehide"));
			const event = new f.win.Event("pageshow");
			Object.defineProperty(event, "persisted", { value: true });
			f.win.dispatchEvent(event);
			await f.admit(f.provider);
			await vi.advanceTimersByTimeAsync(3_000);
			expect(f.warned()).toEqual([warning, warning]);
		});

		it("leaves a later message alone once the words are stored", async () => {
			const f = await writing();
			await vi.advanceTimersByTimeAsync(1_300);
			await f.loads.draft.deliver();
			await settle(() =>
				f.doc.querySelector<HTMLElement>('[data-distractor-action="check"]')?.click(),
			);
			await f.loads.support.fail();
			await vi.advanceTimersByTimeAsync(100);
			const [, message] = f.warned();
			expect(message).toBe(
				lang === "fr"
					? "La comparaison n'est pas disponible. Vous pouvez encore écrire et copier votre réponse."
					: "Comparison is unavailable. You can still write and copy your answer.",
			);
			await f.type("writeDistractors", "First words and more");
			await vi.advanceTimersByTimeAsync(100);
			expect(f.warned()).toEqual(["", message]);
		});

		it("keeps saying it after the learner finishes the course", async () => {
			const f = await writing();
			await vi.advanceTimersByTimeAsync(1_300);
			await f.admit(undefined as never);
			await vi.advanceTimersByTimeAsync(5_000);
			expect(f.answer("writeDistractors").value).toBe("First words");
			expect(f.warned()).toEqual([warning, warning]);
		});

		it("doesn't say it at once when no script is being loaded", async () => {
			const f = open(["writeDistractors"], { lang });
			await f.start();
			await f.admit(f.device());
			await f.loads.writeDistractors.deliver();
			await vi.advanceTimersByTimeAsync(5_000);
			await f.type("writeDistractors", "First words");
			await vi.advanceTimersByTimeAsync(1_000);
			const line = f.doc.querySelector("[data-distractor-save]") as HTMLElement;
			expect(line.hidden).toBe(true);
			await vi.advanceTimersByTimeAsync(300);
			expect(line.hidden).toBe(false);
		});

		it("says a refused save once when that script arrived promptly", async () => {
			const f = await writing();
			vi.spyOn(Object.getPrototypeOf(f.win.localStorage), "setItem").mockImplementation(() => {
				throw new f.win.DOMException("Full", "QuotaExceededError");
			});
			const heard: string[] = [];
			const status = f.doc.querySelector("[data-distractor-status]") as HTMLElement;
			new f.win.MutationObserver(() => {
				if (status.textContent) heard.push(status.textContent);
			}).observe(status, { childList: true });
			await vi.advanceTimersByTimeAsync(500);
			await f.loads.draft.deliver();
			await vi.advanceTimersByTimeAsync(100);
			await f.type("writeDistractors", "First words and more");
			await vi.advanceTimersByTimeAsync(5_000);
			expect(f.warned()).toEqual([warning, warning]);
			expect(heard).toEqual([warning]);
		});

		it("changes nothing after the activity is gone", async () => {
			const f = await writing();
			const status = f.doc.querySelector("[data-distractor-status]") as HTMLElement;
			disposeSelfCheckDocument(f.doc);
			await vi.advanceTimersByTimeAsync(5_000);
			expect([f.line.hidden, status.textContent]).toEqual([true, ""]);
		});

		it.each([
			{ stored: false, line: warning },
			{ stored: true, line: "" },
		])(
			"warns about words the browser put back only when no answer is stored (stored: $stored)",
			async ({ stored, line }) => {
				const f = open(["writeDistractors"], { lang });
				const provider = f.device();
				if (stored)
					provider.set("writeDistractors", saved.writeDistractors("Words put back") as never);
				f.answer("writeDistractors").value = "Words put back";
				await f.start();
				await f.admit(provider);
				await f.loads.writeDistractors.deliver();
				await vi.advanceTimersByTimeAsync(5_000);
				const shown = f.doc.querySelector("[data-distractor-save]") as HTMLElement;
				expect(shown.hidden ? "" : shown.textContent).toBe(line);
				expect(f.doc.querySelector("[data-distractor-status]")?.textContent).toBe(line);
			},
		);
	});

	it("lets the learner go on after Back when that script had failed", async () => {
		const f = open(["selfCheck", "writeDistractors"]);
		const provider = f.device();
		provider.set("writeDistractors", saved.writeDistractors("Sam wrote this") as never);
		await f.start();
		await f.admit(provider);
		await f.loads.selfCheck.deliver();
		await f.loads.writeDistractors.deliver();
		await f.loads.draft.fail();
		const failed = vi.fn();
		f.win.addEventListener("praxity:islands-failed", failed);
		f.win.dispatchEvent(new f.win.Event("pagehide"));
		const back = new f.win.Event("pageshow");
		Object.defineProperty(back, "persisted", { value: true });
		f.win.dispatchEvent(back);
		await f.admit(provider);
		await vi.advanceTimersByTimeAsync(100);
		expect(failed).not.toHaveBeenCalled();
	});

	describe("beside an activity whose compared answer needs another script", () => {
		const pair = async (lang: "en" | "fr" = "en") => {
			const f = open(["writeDistractors"], { lang });
			const first = f.doc.querySelector("[data-write-distractors]") as HTMLElement;
			first.insertAdjacentHTML(
				"afterend",
				first.outerHTML.replaceAll("writeDistractors", "second").replaceAll("wd-", "second-"),
			);
			const second = f.doc.querySelector("textarea[id^=second-]") as HTMLTextAreaElement;
			const compared = saved.writeDistractors("Sam compared this");
			const store = () => {
				const tab = f.device();
				tab.set("writeDistractors", {
					...compared,
					value: { ...compared.value, hadIt: true },
				} as never);
				tab.set("second", saved.writeDistractors("Sam drafted this") as never);
				return tab;
			};
			const showsDraft = async () => {
				expect(second.value).toBe("Sam drafted this");
				expect(second.readOnly).toBe(false);
				second.value += " too";
				await settle(() => second.dispatchEvent(new f.win.Event("input", { bubbles: true })));
				expect(f.device().get("second")).toEqual(saved.writeDistractors("Sam drafted this too"));
			};
			return { ...f, first, second, store, showsDraft };
		};
		const back = async (f: Awaited<ReturnType<typeof pair>>, provider = f.device()) => {
			f.win.dispatchEvent(new f.win.Event("pagehide"));
			const event = new f.win.Event("pageshow");
			Object.defineProperty(event, "persisted", { value: true });
			f.win.dispatchEvent(event);
			await f.admit(provider);
			await vi.advanceTimersByTimeAsync(100);
		};
		const reading = async (
			lang?: "en" | "fr",
			prepare: (provider: LearnerBlockStateRuntime) => void = () => {},
		) => {
			const f = await pair(lang);
			const provider = f.store();
			prepare(provider);
			await f.start();
			await f.admit(provider);
			await f.loads.writeDistractors.deliver();
			await f.loads.draft.deliver();
			return { ...f, provider };
		};

		it("opens each box only when its own answer has been read", async () => {
			const f = await reading();
			const compared = JSON.stringify(f.device().get("writeDistractors"));
			await f.showsDraft();
			expect(f.answer("writeDistractors").readOnly).toBe(true);
			await vi.advanceTimersByTimeAsync(1_300);
			expect(f.notice("writeDistractors")).toBe(messages.en.loading);
			expect(f.doc.querySelector("[data-distractor-id=second] [data-saved-answer]")).toBeNull();
			await f.loads.support.deliver();
			expect(f.answer("writeDistractors").value).toBe("Sam compared this");
			expect(f.notice("writeDistractors")).toBeUndefined();
			expect(JSON.stringify(f.device().get("writeDistractors"))).toBe(compared);
		});

		it.each(["fails", "hangs"])(
			"opens the compared answer's box beside its stored text when that script %s",
			async (support) => {
				const f = await reading();
				if (support === "fails") await f.loads.support.fail();
				else {
					await vi.advanceTimersByTimeAsync(19_900);
					expect(f.answer("writeDistractors").readOnly).toBe(true);
					await vi.advanceTimersByTimeAsync(200);
				}
				expect(f.doc.querySelector("[data-distractor-id=second] [data-saved-answer]")).toBeNull();
				const compared = JSON.stringify(f.device().get("writeDistractors"));
				await f.type("writeDistractors", "New words");
				expect(f.answer("writeDistractors").value).toBe("New words");
				expect(
					f.first.querySelector<HTMLTextAreaElement>("[data-distractor-recovery] textarea")?.value,
				).toBe("Sam compared this");
				expect(f.first.querySelector<HTMLElement>('[data-distractor-action="retry"]')?.hidden).toBe(
					false,
				);
				expect(JSON.stringify(f.device().get("writeDistractors"))).toBe(compared);
				await f.showsDraft();
			},
		);

		it("checks another activity at the first try after the compared one ran out of time", async () => {
			const f = await reading();
			await vi.advanceTimersByTimeAsync(20_100);
			const root = f.second.closest("[data-write-distractors]") as HTMLElement;
			await settle(() =>
				root.querySelector<HTMLElement>('[data-distractor-action="check"]')?.click(),
			);
			await f.loads.support.deliver();
			expect(root.textContent).toContain("Right answer");
		});

		it.each(
			(["en", "fr"] as const).flatMap((lang) =>
				(["arrives", "fails", "hangs"] as const).map((ends) => ({ lang, ends })),
			),
		)(
			"tells a learner waiting in the box what is there when that script $ends ($lang)",
			async (test) => {
				const f = await reading(test.lang);
				f.answer("writeDistractors").focus();
				expect(f.live()).toBe(messages[test.lang].loading);
				if (test.ends === "arrives") await f.loads.support.deliver();
				if (test.ends === "fails") await f.loads.support.fail();
				if (test.ends === "hangs") await vi.advanceTimersByTimeAsync(20_100);
				await vi.advanceTimersByTimeAsync(100);
				const status = () => f.first.querySelector("[data-distractor-status]")?.textContent;
				expect([f.live(), status()]).toEqual(
					test.ends === "arrives"
						? [messages[test.lang].shown, ""]
						: ["", messages[test.lang].below],
				);
				if (test.ends === "arrives") return;
				await f.type("writeDistractors", "New words");
				await vi.advanceTimersByTimeAsync(100);
				expect(status()).toBe(messages[test.lang].notSaved);
				await f.type("writeDistractors", "New words and more");
				await vi.advanceTimersByTimeAsync(100);
				expect(status()).toBe(messages[test.lang].notSaved);
			},
		);

		it("tells only a learner who is in the box that its answer could not be restored", async () => {
			const f = await reading();
			await vi.advanceTimersByTimeAsync(1_300);
			await f.loads.support.fail();
			await vi.advanceTimersByTimeAsync(100);
			expect(f.first.querySelector("[data-distractor-status]")?.textContent).toBe("");
		});

		it.each(
			(["en", "fr"] as const).flatMap((lang) =>
				(
					[
						["selfCheck", "device"],
						["selfCheck", "lms"],
						["writeDistractors", "device"],
					] as const
				).map(([waiting, policy]) => ({ lang, waiting, policy })),
			),
		)(
			"tells a learner waiting in $waiting only what is true of it when both run out of time ($policy, $lang)",
			async ({ lang, waiting, policy }) => {
				const f = open(["selfCheck", "writeDistractors"], { lang, policy });
				const provider = f.device();
				const compared = saved.writeDistractors("Sam compared this");
				provider.set("selfCheck", saved.selfCheck("Sam wrote this") as never);
				provider.set("writeDistractors", {
					...compared,
					value: { ...compared.value, hadIt: true },
				} as never);
				await f.start();
				await f.admit(provider);
				await f.loads.writeDistractors.deliver();
				await f.loads.draft.deliver();
				f.answer(waiting).focus();
				await vi.advanceTimersByTimeAsync(20_100);
				expect(f.answer(waiting).readOnly).toBe(false);
				expect(f.live()).toBe(waiting === "selfCheck" ? messages[lang][policy] : "");
			},
		);

		it.each([
			{ waiting: "the self-check", policy: "device", left: messages.en.device },
			{ waiting: "the second activity", policy: "lms", left: "" },
		] as const)(
			"announces the notice once and leaves only what is true of $waiting, where the learner is",
			async ({ waiting, policy, left }) => {
				const f = open(["selfCheck", "writeDistractors"], { policy });
				const first = f.doc.querySelector("[data-write-distractors]") as HTMLElement;
				first.insertAdjacentHTML(
					"afterend",
					first.outerHTML.replaceAll("writeDistractors", "second").replaceAll("wd-", "second-"),
				);
				const second = f.doc.querySelector("textarea[id^=second-]") as HTMLTextAreaElement;
				const provider = f.device();
				const compared = saved.writeDistractors("Sam compared this");
				const value = { ...compared, value: { ...compared.value, hadIt: true } };
				provider.set("selfCheck", saved.selfCheck("Sam wrote this") as never);
				provider.set("writeDistractors", value as never);
				provider.set("second", value as never);
				await f.start();
				await f.admit(provider);
				await f.loads.writeDistractors.deliver();
				await f.loads.draft.deliver();
				(waiting === "the self-check" ? f.answer("selfCheck") : second).focus();
				await vi.advanceTimersByTimeAsync(1_300);
				const region = f.doc.getElementById("praxity-live-region") as HTMLElement;
				const announced: (string | null)[] = [];
				new f.win.MutationObserver((records) => {
					for (const record of records)
						for (const node of record.addedNodes) announced.push(node.textContent);
				}).observe(region, { childList: true });
				await vi.advanceTimersByTimeAsync(20_000);
				expect(announced.filter((text) => text === messages.en.device)).toHaveLength(1);
				expect(f.live()).toBe(left);
			},
		);

		it("doesn't say the answer could not be restored while Retry is still loading it", async () => {
			const f = await pair();
			await f.start();
			await f.admit(f.store());
			await f.loads.writeDistractors.deliver();
			await f.loads.draft.fail();
			await settle(() =>
				f.first.querySelector<HTMLElement>('[data-distractor-action="retry"]')?.click(),
			);
			f.answer("writeDistractors").focus();
			await f.loads.draft.deliver();
			await vi.advanceTimersByTimeAsync(100);
			expect(f.first.querySelector("[data-distractor-status]")?.textContent).toBe("");
			await f.loads.support.deliver();
			expect(f.answer("writeDistractors").value).toBe("Sam compared this");
		});

		it.each(
			(["en", "fr"] as const).flatMap((lang) =>
				(["changed", "below"] as const).map((message) => ({ lang, message })),
			),
		)(
			"tells a learner waiting in the box why a stored draft can't go back in it: $message ($lang)",
			async ({ lang, message }) => {
				const f = await pair(lang);
				const provider = f.store();
				const draft = saved.writeDistractors("Sam drafted this");
				if (message === "changed") draft.contentRevision = `sha256:${"b".repeat(64)}`;
				else draft.value.options.push({ text: "Extra", misconception: "", custom: "" });
				provider.set("second", draft as never);
				await f.start();
				await f.admit(provider);
				await f.loads.writeDistractors.deliver();
				f.second.focus();
				await vi.advanceTimersByTimeAsync(1_300);
				expect(f.live()).toBe(messages[lang].loading);
				await f.loads.draft.deliver();
				await vi.advanceTimersByTimeAsync(100);
				const root = f.second.closest("[data-write-distractors]");
				expect(f.second.value).toBe("");
				expect(
					root?.querySelector<HTMLTextAreaElement>("[data-distractor-recovery] textarea")?.value,
				).toBe("Sam drafted this");
				expect([f.live(), root?.querySelector("[data-distractor-status]")?.textContent]).toEqual([
					"",
					messages[lang][message],
				]);
			},
		);

		it("tells a learner who kept typing that the earlier answer is below, after Back", async () => {
			const f = await reading();
			const load = f.content.load;
			f.content.load = () => Promise.reject(new Error("denied"));
			await f.loads.support.deliver();
			await f.type("writeDistractors", "New words");
			f.content.load = (id) => new Promise((resolve) => setTimeout(() => resolve(load(id)), 5_000));
			await back(f, f.provider);
			await vi.advanceTimersByTimeAsync(1_300);
			expect(f.live()).toBe(messages.en.loading);
			await vi.advanceTimersByTimeAsync(4_000);
			expect(f.answer("writeDistractors").value).toBe("New words");
			expect([f.live(), f.first.querySelector("[data-distractor-status]")?.textContent]).toEqual([
				"",
				messages.en.below,
			]);
		});

		it("says that a box still closed is being read when the learner leaves one that failed", async () => {
			const f = await reading("en", (provider) => {
				const compared = saved.writeDistractors("Sam compared this too");
				provider.set("second", { ...compared, value: { ...compared.value, hadIt: true } } as never);
			});
			f.answer("writeDistractors").focus();
			await vi.advanceTimersByTimeAsync(1_300);
			f.content.load = (id) =>
				id === "second" ? new Promise(() => {}) : Promise.reject(new Error("denied"));
			await f.loads.support.deliver();
			await vi.advanceTimersByTimeAsync(100);
			expect(f.second.readOnly).toBe(true);
			expect(f.live()).toBe("");
			f.second.focus();
			expect(f.live()).toBe(messages.en.loading);
		});

		it("opens a box after Back when another one had run out of time", async () => {
			const f = await reading("en", (provider) => {
				const compared = saved.writeDistractors("Sam compared this too");
				provider.set("second", { ...compared, value: { ...compared.value, hadIt: true } } as never);
			});
			const load = f.content.load;
			f.content.load = (id) => (id === "second" ? new Promise(() => {}) : load(id));
			await f.loads.support.deliver();
			await vi.advanceTimersByTimeAsync(20_100);
			expect(f.answer("writeDistractors").value).toBe("Sam compared this");
			f.content.load = () => new Promise(() => {});
			await back(f);
			await vi.advanceTimersByTimeAsync(20_100);
			expect(f.answer("writeDistractors").readOnly).toBe(false);
		});

		it("opens the box again after Back when its script hangs a second time", async () => {
			const f = await reading();
			await vi.advanceTimersByTimeAsync(20_100);
			await f.loads.support.deliver();
			await settle(() =>
				f.first.querySelector<HTMLElement>('[data-distractor-action="retry"]')?.click(),
			);
			expect(f.answer("writeDistractors").value).toBe("Sam compared this");
			f.content.load = () => new Promise(() => {});
			await back(f);
			expect(f.answer("writeDistractors").readOnly).toBe(true);
			await vi.advanceTimersByTimeAsync(20_100);
			expect(f.answer("writeDistractors").readOnly).toBe(false);
		});

		it("reads every answer again after Back when the compared one ran out of time", async () => {
			const f = await reading();
			await vi.advanceTimersByTimeAsync(20_100);
			await f.loads.support.deliver();
			await back(f);
			expect(f.answer("writeDistractors").value).toBe("Sam compared this");
			await f.showsDraft();
		});

		it.each(["fails", "hangs"])(
			"shows its stored draft after Retry when the draft script %s",
			async (draft) => {
				const f = await pair();
				const provider = f.store();
				await f.start();
				await f.admit(provider);
				await f.loads.writeDistractors.deliver();
				if (draft === "fails") await f.loads.draft.fail();
				else await vi.advanceTimersByTimeAsync(20_100);
				await settle(() =>
					f.first.querySelector<HTMLElement>('[data-distractor-action="retry"]')?.click(),
				);
				await f.loads.draft.deliver();
				await f.showsDraft();
			},
		);

		it("shows a draft that another tab stored after this page opened", async () => {
			const f = await pair();
			await f.start();
			await f.admit(f.device());
			await f.loads.writeDistractors.deliver();
			f.store();
			await f.type("writeDistractors", "New words");
			await f.loads.draft.deliver();
			await f.showsDraft();
		});
	});

	it("says the new words aren't saved when Retry works after the time limit", async () => {
		const f = await waiting();
		await vi.advanceTimersByTimeAsync(20_100);
		await f.type("writeDistractors", "New words");
		const button = f.doc.querySelector<HTMLElement>('[data-distractor-action="retry"]');
		expect(button?.hidden).toBe(false);
		await settle(() => button?.click());
		await f.loads.draft.deliver();
		await f.type("writeDistractors", "New words and more");
		expect(f.answer("writeDistractors").value).toBe("New words and more");
		expect(
			f.doc.querySelector<HTMLTextAreaElement>("[data-distractor-recovery] textarea")?.value,
		).toBe("Sam wrote this");
		expect(f.notice("writeDistractors")).toBeUndefined();
		const unsaved = f.doc.querySelector<HTMLElement>("[data-distractor-save]");
		expect(unsaved?.hidden).toBe(false);
		expect(unsaved?.textContent).toBe(
			"Your latest work is not saved. Keep a copy before leaving this page.",
		);
		expect(f.storage()).toBe(f.before);
	});

	it("shows both texts and stores neither over the other when the learner selects Retry", async () => {
		const f = await waiting();
		await f.loads.draft.fail();
		await f.type("writeDistractors", "New words");
		const button = f.doc.querySelector<HTMLElement>('[data-distractor-action="retry"]');
		expect(button?.hidden).toBe(false);
		await settle(() => button?.click());
		await f.loads.draft.deliver();
		expect(f.answer("writeDistractors").value).toBe("New words");
		expect(
			f.doc.querySelector<HTMLTextAreaElement>("[data-distractor-recovery] textarea")?.value,
		).toBe("Sam wrote this");
		expect(f.storage()).toBe(f.before);
	});

	it("keeps what a learner with nothing saved types while it loads", async () => {
		const f = open(["writeDistractors"]);
		const provider = f.device();
		await f.start();
		await f.admit(provider);
		await f.loads.writeDistractors.deliver();
		await f.type("writeDistractors", "First words");
		await f.type("writeDistractors", "First words and more");
		await f.loads.draft.deliver();
		expect(f.answer("writeDistractors").value).toBe("First words and more");
		expect(provider.get("writeDistractors")).toEqual(
			saved.writeDistractors("First words and more"),
		);
	});
});

describe("private storage support", () => {
	const buffered = async (f: ReturnType<typeof open>, loaded: Promise<typeof privacySupport>) => {
		f.device().set("selfCheck", saved.selfCheck("Sam wrote this") as never);
		await f.start();
		return bufferPrivateBlockState(
			[new LocalStorageRuntime(f.win.localStorage, "course"), f.page, f.win],
			loaded,
		);
	};

	it("keeps the stored bytes and says so when it fails", async () => {
		const f = open(["selfCheck"]);
		const provider = await buffered(f, Promise.reject(new Error("EPRIVACYLOAD")));
		const before = f.storage();
		await settle(() => {
			f.win.__praxityBlockState = provider;
		});
		await f.admit(provider);
		await f.loads.selfCheck.deliver();
		await f.type("selfCheck", "New words");
		expect(f.answer("selfCheck").value).toBe("New words");
		expect(f.notice("selfCheck")).toBe(messages.en.device);
		expect(f.storage()).toBe(before);
	});

	it("opens the box with the stored answer when it arrives late", async () => {
		const f = open(["selfCheck"]);
		let release!: (support: typeof privacySupport) => void;
		const provider = await buffered(
			f,
			new Promise((resolve) => {
				release = resolve;
			}),
		);
		await settle(() => {
			f.win.__praxityBlockState = provider;
		});
		await vi.advanceTimersByTimeAsync(5_000);
		expect(f.answer("selfCheck").readOnly).toBe(true);
		await settle(() => release(privacySupport));
		await f.admit(provider);
		await f.loads.selfCheck.deliver();
		expect(f.answer("selfCheck").value).toBe("Sam wrote this");
		expect(f.answer("selfCheck").readOnly).toBe(false);
	});
});
