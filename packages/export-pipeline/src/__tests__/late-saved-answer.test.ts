import type { LearnerBlockStateRuntime } from "@praxity/shared-blocks/learner-block-state";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CourseHostConfig } from "../../template/src/hosts/course-host";
import { bufferPrivateBlockState } from "../../template/src/hosts/privacy-bootstrap";
import { privacySupport } from "../../template/src/hosts/privacy-support";
import { createPrivateBlockStateRuntime } from "../../template/src/hosts/private-block-state";
import { selfCheckDocument } from "../../template/src/self-check-document";
import { disposeSelfCheckDocument, selfCheckRuntime } from "../../template/src/self-check-runtime";
import { Scorm12Runtime } from "../scorm/api/scorm12";
import { Scorm2004Runtime } from "../scorm/api/scorm2004";
import { LocalStorageRuntime } from "../scorm/local-storage-runtime";

const saved = (answer: string) => ({
	version: 1,
	kind: "self-check",
	draft: { answer, ticked: [], shown: false },
	submitted: null,
});
const doms: JSDOM[] = [];

afterEach(() => {
	for (const dom of doms.splice(0)) {
		disposeSelfCheckDocument(dom.window.document);
		dom.window.close();
	}
	vi.unstubAllGlobals();
});

function open(lang: "en" | "fr" = "en", policy: "device" | "lms" = "device") {
	const page = { courseId: "course", strings: {}, blockStatePolicy: { check: policy } };
	const dom = new JSDOM(
		`<html lang="${lang}"><body><div data-self-check data-self-check-id="check" data-self-check-revision="revision" data-self-check-src="check.json" lang="${lang}"><textarea id="answer" aria-describedby="notice"></textarea><p id="notice"></p></div><div id="praxity-live-region" aria-live="polite"></div><script id="praxity-host-config" type="application/json">${JSON.stringify(page)}</script></body></html>`,
		{ url: "https://course.example/page.html", pretendToBeVisual: true },
	);
	doms.push(dom);
	const doc = dom.window.document;
	vi.stubGlobal("window", dom.window);
	vi.stubGlobal("document", doc);
	vi.stubGlobal("Event", dom.window.Event);
	vi.stubGlobal("CustomEvent", dom.window.CustomEvent);
	vi.stubGlobal("__PRAXITY_SELF_CHECK_BUILD__", "late-answer-test");
	vi.stubGlobal("__PRAXITY_SELF_CHECK_SUPPORT__", "self-check-support.js");
	Object.assign(dom.window, {
		__praxitySelfCheckCore: { implementation: () => new Promise(() => {}) },
	});
	const answer = doc.querySelector("textarea") as HTMLTextAreaElement;
	const win = dom.window as unknown as Window;
	const start = () => {
		const owner = selfCheckDocument(doc, true);
		return {
			owner,
			attach(provider: LearnerBlockStateRuntime) {
				win.__praxityBlockState = provider;
				const lifetime = owner.lifetime();
				if (lifetime) owner.admit(lifetime);
				return selfCheckRuntime(doc);
			},
		};
	};
	return {
		doc,
		win,
		page: page as unknown as CourseHostConfig,
		answer,
		start,
		notice: () => doc.querySelector("[data-saved-answer]")?.textContent,
		live: () => doc.getElementById("praxity-live-region")?.textContent,
		type(text: string) {
			answer.focus();
			answer.value = text;
			answer.setSelectionRange(text.length, text.length);
			answer.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
		},
	};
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

describe("a self-check answer typed before the saved one was read", () => {
	it.each([
		["html", "device"],
		["scorm12", "lms"],
		["scorm2004", "lms"],
	] as const)("%s keeps both in the box and in storage", (format, policy) => {
		const f = open("en", policy);
		if (format !== "html") scormApi(f.win);
		const runtime =
			format === "scorm12"
				? new Scorm12Runtime("course")
				: format === "scorm2004"
					? new Scorm2004Runtime()
					: new LocalStorageRuntime(f.win.localStorage, "course");
		runtime.initialize();
		const provider = createPrivateBlockStateRuntime(runtime, f.page, f.win);
		provider.set("check", saved("Sam wrote this"));
		const page = f.start();
		f.type("New words");
		f.answer.setSelectionRange(3, 3);
		page.attach(provider);
		expect(f.answer.value).toBe("Sam wrote this\n\nNew words");
		expect(provider.get("check")).toEqual(saved("Sam wrote this\n\nNew words"));
		expect(f.answer.value.slice(0, f.answer.selectionStart)).toBe("Sam wrote this\n\nNew");
		expect(f.notice()).toBe("Your earlier answer has loaded. It is above what you just typed.");
		expect(f.live()).toBe("Your earlier answer has loaded. It is above what you just typed.");
	});

	it("tells the learner in French", () => {
		const f = open("fr");
		const provider = createPrivateBlockStateRuntime(
			new LocalStorageRuntime(f.win.localStorage, "course"),
			f.page,
			f.win,
		);
		provider.set("check", saved("Déjà écrit"));
		const page = f.start();
		f.type("Nouveau");
		page.attach(provider);
		expect(provider.get("check")).toEqual(saved("Déjà écrit\n\nNouveau"));
		expect(f.notice()).toBe(
			"Votre réponse précédente est chargée. Elle se trouve au-dessus de ce que vous venez de saisir.",
		);
	});

	it("shows the saved answer once, without a notice or a write, when nothing new was typed", () => {
		const f = open();
		const provider = createPrivateBlockStateRuntime(
			new LocalStorageRuntime(f.win.localStorage, "course"),
			f.page,
			f.win,
		);
		provider.set("check", saved("Sam wrote this"));
		const write = vi.spyOn(provider, "set");
		const page = f.start();
		f.type("Erase this");
		f.type("");
		page.attach(provider);
		expect(f.answer.value).toBe("Sam wrote this");
		expect(write).not.toHaveBeenCalled();
		expect(f.notice()).toBeUndefined();
		f.type("Sam rewrote this");
		expect(provider.get("check")).toEqual(saved("Sam rewrote this"));
	});

	it("ignores older text the browser put back in the box", () => {
		const f = open();
		const provider = createPrivateBlockStateRuntime(
			new LocalStorageRuntime(f.win.localStorage, "course"),
			f.page,
			f.win,
		);
		provider.set("check", saved("Sam rewrote this"));
		const write = vi.spyOn(provider, "set");
		f.answer.value = "Sam wrote this";
		f.start().attach(provider);
		expect(f.answer.value).toBe("Sam rewrote this");
		expect(write).not.toHaveBeenCalled();
		expect(f.notice()).toBeUndefined();
	});

	it("takes typing on top of the text the browser put back as an edit of the saved answer", () => {
		const f = open();
		const provider = createPrivateBlockStateRuntime(
			new LocalStorageRuntime(f.win.localStorage, "course"),
			f.page,
			f.win,
		);
		provider.set("check", saved("Sam wrote this"));
		const page = f.start();
		f.answer.value = "Sam wrote this";
		f.type("Sam wrote this!");
		page.attach(provider);
		expect(f.answer.value).toBe("Sam wrote this!");
		expect(provider.get("check")).toEqual(saved("Sam wrote this!"));
		expect(f.notice()).toBeUndefined();
	});

	it("joins once: a later provider keeps the learner's draft as it stands", () => {
		const f = open();
		const provider = () =>
			createPrivateBlockStateRuntime(
				new LocalStorageRuntime(f.win.localStorage, "course"),
				f.page,
				f.win,
			);
		provider().set("check", saved("Sam wrote this"));
		const page = f.start();
		f.type("New words");
		page.attach(provider());
		page.attach(provider());
		expect(f.answer.value).toBe("Sam wrote this\n\nNew words");
		expect(provider().get("check")).toEqual(saved("Sam wrote this\n\nNew words"));
	});

	it("clears the joined notice when the learner starts over", async () => {
		const f = open();
		const provider = createPrivateBlockStateRuntime(
			new LocalStorageRuntime(f.win.localStorage, "course"),
			f.page,
			f.win,
		);
		provider.set("check", saved("Sam wrote this"));
		const page = f.start();
		f.type("New words");
		const runtime = page.attach(provider);
		await runtime.session.dispatch({ type: "start-over", blockId: "check" });
		expect(f.answer.value).toBe("");
		expect(f.notice()).toBeUndefined();
		expect(f.answer.getAttribute("aria-describedby")).toBe("notice");
	});
});

describe("a saved answer that has not been read", () => {
	it.each([
		[
			"en",
			"If you answered this before, your answer is still loading. What you type now is not saved yet.",
		],
		[
			"fr",
			"Si vous avez déjà répondu ici, votre réponse est en cours de chargement. Ce que vous saisissez maintenant n’est pas encore enregistré.",
		],
	] as const)("%s says so after one second and stops once it is read", async (lang, message) => {
		const f = open(lang);
		const page = f.start();
		await new Promise((resolve) => setTimeout(resolve, 500));
		expect(f.notice()).toBeUndefined();
		await vi.waitFor(() => expect(f.notice()).toBe(message), { timeout: 2000 });
		expect(f.live()).toBe(message);
		expect(f.answer.getAttribute("aria-describedby")).toBe("notice answer-saved-answer");
		expect(f.answer.readOnly || f.answer.disabled).toBe(false);
		page.attach(
			createPrivateBlockStateRuntime(
				new LocalStorageRuntime(f.win.localStorage, "course"),
				f.page,
				f.win,
			),
		);
		expect(f.notice()).toBeUndefined();
		expect(f.live()).toBe(
			lang === "en" ? "The answer box is ready." : "La zone de réponse est prête.",
		);
	});

	it("says so for a box that arrives after the first second", async () => {
		const f = open();
		vi.spyOn(f.doc, "readyState", "get").mockReturnValue("loading");
		const root = f.doc.querySelector("[data-self-check]") as HTMLElement;
		root.remove();
		f.start();
		await new Promise((resolve) => setTimeout(resolve, 1100));
		f.doc.body.prepend(root);
		await vi.waitFor(() => expect(f.notice()).toContain("still loading"), { timeout: 2000 });
	});

	it("says a saved answer can't be shown when the LMS doesn't start", () => {
		const f = open("en", "lms");
		f.start().owner.hostFailed();
		expect(f.notice()).toContain("that answer can't be shown right now");
	});

	it.each([
		[
			"device",
			"en",
			"An earlier answer may be saved on this device, but it can't be shown right now. What you type now will not be saved. Keep a copy before leaving this page.",
		],
		[
			"device",
			"fr",
			"Une réponse précédente est peut-être enregistrée sur cet appareil, mais elle ne peut pas être affichée pour le moment. Ce que vous saisissez maintenant ne sera pas enregistré. Gardez-en une copie avant de quitter cette page.",
		],
		[
			"lms",
			"en",
			"If you answered this before, that answer can't be shown right now. What you type now will not be saved. Keep a copy before leaving this page.",
		],
		[
			"lms",
			"fr",
			"Si vous avez déjà répondu ici, cette réponse ne peut pas être affichée pour le moment. Ce que vous saisissez maintenant ne sera pas enregistré. Gardez-en une copie avant de quitter cette page.",
		],
	] as const)("%s %s says a deferred script failed", (policy, lang, message) => {
		const f = open(lang, policy);
		f.start();
		const script = f.doc.createElement("script");
		script.defer = true;
		f.doc.body.append(script);
		script.dispatchEvent(new Event("error"));
		expect(f.notice()).toBe(message);
		expect(f.live()).toBe(message);
	});

	it("keeps the stored bytes and says so when private storage support fails", async () => {
		const f = open();
		const runtime = new LocalStorageRuntime(f.win.localStorage, "course");
		createPrivateBlockStateRuntime(runtime, f.page, f.win).set("check", saved("Sam wrote this"));
		const before = JSON.stringify({ ...f.win.localStorage });
		const page = f.start();
		f.type("New words");
		const buffered = bufferPrivateBlockState(
			[runtime, f.page, f.win],
			Promise.reject(new Error("EPRIVACYLOAD")),
		);
		await vi.waitFor(() =>
			expect(buffered.getSaveResult?.("check")).toEqual({
				status: "not-saved",
				code: "runtime-loading",
			}),
		);
		f.win.__praxityBlockState = buffered;
		await vi.waitFor(() =>
			expect(buffered.getSaveResult?.("check")).toEqual({
				status: "not-saved",
				code: "runtime-write-failed",
			}),
		);
		page.attach(buffered);
		f.type("New words and more");
		expect(f.answer.value).toBe("New words and more");
		expect(JSON.stringify({ ...f.win.localStorage })).toBe(before);
		expect(f.notice()).toBe(
			"An earlier answer may be saved on this device, but it can't be shown right now. What you type now will not be saved. Keep a copy before leaving this page.",
		);
	});

	it("joins when private storage support arrives late", async () => {
		const f = open();
		const runtime = new LocalStorageRuntime(f.win.localStorage, "course");
		const direct = () => createPrivateBlockStateRuntime(runtime, f.page, f.win);
		direct().set("check", saved("Sam wrote this"));
		let release!: (support: typeof privacySupport) => void;
		const loaded = new Promise<typeof privacySupport>((resolve) => {
			release = resolve;
		});
		const page = f.start();
		const buffered = bufferPrivateBlockState([runtime, f.page, f.win], loaded);
		f.win.__praxityBlockState = buffered;
		f.type("New words");
		expect(direct().get("check")).toEqual(saved("Sam wrote this"));
		release(privacySupport);
		await loaded;
		await Promise.resolve();
		page.attach(buffered);
		expect(f.answer.value).toBe("Sam wrote this\n\nNew words");
		expect(direct().get("check")).toEqual(saved("Sam wrote this\n\nNew words"));
	});
});

it("waits for a composition to finish before the saved answer may be added", async () => {
	const f = open();
	const { owner } = f.start();
	const done = vi.fn();
	f.answer.dispatchEvent(new Event("compositionupdate", { bubbles: true }));
	void owner.composed().then(done);
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(done).not.toHaveBeenCalled();
	f.answer.dispatchEvent(new Event("compositionend", { bubbles: true }));
	await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
	await owner.composed();
});
