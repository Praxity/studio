/** @vitest-environment jsdom */
import {
	type ChoiceStateQuestion,
	choiceQuestionSignature,
} from "@praxity/shared-blocks/choice-state-facts";
import { initDomLogicRuntime } from "@praxity/shared-blocks/logic";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachIsland, readPageProgress } from "../../template/src/islands/island-page-progress";
import { generateHtmlPage } from "../html-gen";
import { Scorm12Runtime } from "../scorm/api/scorm12";
import { Scorm2004Runtime } from "../scorm/api/scorm2004";
import { XapiRuntime } from "../scorm/api/xapi";
import { pageProgressStorageKey } from "../scorm/local-storage-runtime";

const question: ChoiceStateQuestion = {
	selectionMode: "single",
	dontKnow: false,
	canAutoScore: true,
	graded: true,
	gradingMode: "exact",
	points: 100,
	required: false,
	maxAttempts: 2,
	correctIds: ["a"],
	content: { text: "Which colour is the sky?", images: [], icons: [] },
	options: [
		{ id: "a", content: { text: "Blue", images: [], icons: [] }, image: null },
		{ id: "b", content: { text: "Green", images: [], icons: [] }, image: null },
	],
};

const wrongAnswer = {
	version: 1,
	kind: "assessment",
	assessmentType: "choice",
	attemptCount: 1,
	checked: true,
	correct: false,
	completed: false,
	interacted: true,
	answer: ["b"],
	contentSignature: choiceQuestionSignature(question),
};

let states: Record<string, unknown>;
let intersect: () => void;
let learnerId: string | null | undefined;
let release: () => void;
let resize: () => void;

function page(checkIds: string[], main: string, pageId = "page-1") {
	document.body.innerHTML = `<div id="praxity-course-meta" hidden data-course-id="course-a"></div><script id="praxity-config" type="application/json">${JSON.stringify(
		{
			pageId,
			blocks: checkIds.map((id) => ({
				id,
				type: "assessment",
				data: { assessmentType: "choice" },
			})),
			pageProgress: { progressCheckIds: checkIds, requiredSeconds: 20 },
		},
	)}</script><main id="main-content">${main}</main>`;
	Object.assign(window, {
		__praxityBlockState: {
			get: (id: string) => states[id],
			getChoiceDependencyView: () => ({
				rows: [],
				questions: Object.fromEntries(checkIds.map((id) => [id, question])),
				signatures: Object.fromEntries(
					checkIds.map((id) => [id, choiceQuestionSignature(question)]),
				),
				readState: (id: string) => states[id],
			}),
		},
	});
}

function visibility(state: "visible" | "hidden") {
	Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
	document.dispatchEvent(new Event("visibilitychange"));
}

const record = () => readPageProgress(window)["page-1"];
const frames = () => vi.advanceTimersByTime(40);
const runtimeStub = () => ({ getLearnerId: () => learnerId });

function box(element: Element | null | undefined, top: number, height = 40) {
	if (element)
		vi.spyOn(element, "getBoundingClientRect").mockReturnValue({ top, height } as DOMRect);
}

function scrollRoom(height: number) {
	Object.defineProperty(document.documentElement, "scrollHeight", {
		configurable: true,
		value: height,
	});
}

beforeEach(() => {
	vi.useFakeTimers();
	localStorage.clear();
	states = {};
	learnerId = undefined;
	visibility("visible");
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			constructor(callback: IntersectionObserverCallback) {
				intersect = () =>
					callback(
						[{ isIntersecting: true } as IntersectionObserverEntry],
						this as unknown as IntersectionObserver,
					);
			}
			observe() {}
			disconnect() {}
		},
	);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(private readonly callback: ResizeObserverCallback) {}
			observe() {
				resize = () => this.callback([], this as unknown as ResizeObserver);
			}
			disconnect() {}
		},
	);
	Object.assign(window, { __praxityRuntime: runtimeStub() });
	release = () => {};
	resize = () => {};
	scrollRoom(0);
});

afterEach(() => {
	release();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	Reflect.deleteProperty(window, "__praxityRuntime");
	Reflect.deleteProperty(window, "__praxityBlockState");
	Reflect.deleteProperty(window, "API");
	Reflect.deleteProperty(window, "API_1484_11");
	Reflect.deleteProperty(window, "__praxitySelfCheckDocument");
	delete document.documentElement.dataset.praxityIslands;
	sessionStorage.clear();
});

function heldFrames() {
	const queue: FrameRequestCallback[] = [];
	vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
		queue.push(callback);
		return queue.length;
	});
	return () => {
		for (const callback of queue.splice(0)) callback(0);
	};
}

function selfCheckOwner(settled: () => boolean) {
	Object.assign(window, {
		__praxitySelfCheckDocument: {
			loadTicket: () => () => true,
			lifetime: () => ({ current: () => true, reason: "start" }),
			isAdmitted: () => true,
			consumers: { finalize: () => {}, settled },
		},
	});
}

describe("page progress island", () => {
	it("stores done after a wrong answer, the end of the content and the required time", () => {
		page(["q1"], '<div data-block-id="q1"></div>');
		release = attachIsland();
		states.q1 = wrongAnswer;
		intersect();
		vi.advanceTimersByTime(19_000);
		expect(record()).toEqual({ seconds: 19, end: true, done: false });
		vi.advanceTimersByTime(1_000);
		expect(record()).toEqual({ seconds: 20, end: true, done: true });
	});

	it("does not count time while the tab is hidden and caps a late tick", () => {
		page(["q1"], '<div data-block-id="q1"></div>');
		release = attachIsland();
		visibility("hidden");
		vi.advanceTimersByTime(60_000);
		expect(record()).toEqual({ seconds: 0, end: false, done: false });
		visibility("visible");
		vi.advanceTimersByTime(3_000);
		expect(record()?.seconds).toBe(3);
		vi.setSystemTime(Date.now() + 60_000);
		vi.advanceTimersByTime(1_000);
		expect(record()?.seconds).toBe(8);
	});

	it("re-evaluates when a block is answered", () => {
		page(["q1"], '<div data-block-id="q1"></div>');
		release = attachIsland();
		intersect();
		vi.advanceTimersByTime(30_000);
		expect(record()?.done).toBe(false);
		states.q1 = wrongAnswer;
		document.dispatchEvent(new Event("praxity:block-interaction"));
		frames();
		expect(record()?.done).toBe(true);
	});

	it("counts only the selected question of a oneOf group and skips checks hidden by logic", () => {
		page(
			["q1", "q2", "q3"],
			'<div data-block-id="q1"></div><div data-block-id="q2" data-group-oneof-unselected></div><div data-block-id="hidden-parent" hidden><div data-block-id="q3"></div></div>',
		);
		release = attachIsland();
		states.q1 = wrongAnswer;
		intersect();
		vi.advanceTimersByTime(20_000);
		expect(record()?.done).toBe(true);
	});

	it("keeps checks in a hidden tab panel and checks a logic rule reveals", () => {
		page(
			["q1", "q2", "q3"],
			'<div data-block-id="q1"></div><div role="tabpanel" hidden><div data-block-id="q2"></div></div><div data-block-id="q3" hidden></div>',
		);
		release = attachIsland();
		states.q1 = wrongAnswer;
		intersect();
		vi.advanceTimersByTime(20_000);
		expect(record()?.done).toBe(false);
		states.q2 = wrongAnswer;
		const revealed = document.querySelector<HTMLElement>('[data-block-id="q3"]');
		if (revealed) revealed.hidden = false;
		document.dispatchEvent(new Event("praxity:visibility-change"));
		frames();
		expect(record()?.done).toBe(false);
		states.q3 = wrongAnswer;
		document.dispatchEvent(new Event("praxity:self-check-completion"));
		frames();
		expect(record()?.done).toBe(true);
	});

	it("keeps done once reached", () => {
		page(["q1"], '<div data-block-id="q1"></div>');
		release = attachIsland();
		states.q1 = wrongAnswer;
		intersect();
		vi.advanceTimersByTime(20_000);
		release();
		states = {};
		release = attachIsland();
		vi.advanceTimersByTime(5_000);
		expect(record()).toEqual({ seconds: 20, end: true, done: true });
	});

	it("keeps each learner's record apart from the device record", () => {
		page(["q1"], '<div data-block-id="q1"></div>');
		release = attachIsland();
		vi.advanceTimersByTime(4_000);
		release();
		learnerId = "learner-1";
		expect(record()).toBeUndefined();
		release = attachIsland();
		vi.advanceTimersByTime(2_000);
		expect(record()).toEqual({ seconds: 2, end: false, done: false });
		learnerId = undefined;
		expect(record()).toEqual({ seconds: 4, end: false, done: false });
	});

	it("waits for the runtime before it reads or writes a record", () => {
		Reflect.deleteProperty(window, "__praxityRuntime");
		page(["q1"], '<div data-block-id="q1"></div>');
		const provider = Reflect.get(window, "__praxityBlockState");
		Reflect.deleteProperty(window, "__praxityBlockState");
		release = attachIsland();
		vi.advanceTimersByTime(3_000);
		expect(localStorage.length).toBe(0);
		Object.assign(window, {
			__praxityRuntime: runtimeStub(),
			__praxityBlockState: provider,
		});
		window.dispatchEvent(new Event("praxity:runtime-ready"));
		vi.advanceTimersByTime(2_000);
		expect(record()).toEqual({ seconds: 2, end: false, done: false });
	});

	it("leaves no record and no error when storage throws", () => {
		page(["q1"], '<div data-block-id="q1"></div>');
		const fail = () => {
			throw new DOMException("denied", "SecurityError");
		};
		const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(fail);
		const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(fail);
		expect(() => {
			release = attachIsland();
			states.q1 = wrongAnswer;
			intersect();
			vi.advanceTimersByTime(30_000);
		}).not.toThrow();
		expect(readPageProgress(window)).toEqual({});
		get.mockRestore();
		set.mockRestore();
		expect(localStorage.length).toBe(0);
	});

	it.each(["scorm12", "scorm2004"] as const)(
		"reads the %s learner without LMS writes and makes no LMS calls while idle or hidden",
		(format) => {
			const values = new Map([
				["cmi.core.student_id", "learner-1"],
				["cmi.learner_id", "learner-1"],
				["cmi.suspend_data", '{"saved":true}'],
			]);
			const calls: string[] = [];
			const get = (key: string) => {
				calls.push(`get ${key}`);
				return values.get(key) ?? (key.endsWith("entry") ? "resume" : "");
			};
			const set = (key: string, value: string) => {
				calls.push(`set ${key}`);
				values.set(key, value);
				return "true";
			};
			const commit = () => {
				calls.push("commit");
				return "true";
			};
			Object.assign(window, {
				API: {
					LMSInitialize: () => "true",
					LMSFinish: () => "true",
					LMSCommit: commit,
					LMSGetLastError: () => "0",
					LMSGetValue: get,
					LMSSetValue: set,
				},
				API_1484_11: {
					Initialize: () => "true",
					Terminate: () => "true",
					Commit: commit,
					GetLastError: () => "0",
					GetValue: get,
					SetValue: set,
				},
			});
			const runtime =
				format === "scorm12" ? new Scorm12Runtime("course-a") : new Scorm2004Runtime();
			runtime.initialize();
			const saved = JSON.stringify([...values]);
			const writes = () => calls.filter((call) => !call.startsWith("get "));
			const before = writes().length;
			Object.assign(window, { __praxityRuntime: runtime });
			page(["q1"], '<div data-block-id="q1"></div>');
			release = attachIsland();
			frames();
			const attached = calls.length;
			vi.advanceTimersByTime(10_000);
			visibility("hidden");
			vi.advanceTimersByTime(60_000);
			expect(calls.length).toBe(attached);
			expect(record()).toEqual({ seconds: 10, end: false, done: false });
			expect(
				localStorage.getItem(pageProgressStorageKey(JSON.stringify(["course-a", "learner-1"]))),
			).not.toBeNull();
			expect(writes()).toHaveLength(before);
			expect(JSON.stringify([...values])).toBe(saved);
		},
	);

	it("keeps the saved record readable and unchanged in a view-only launch", () => {
		learnerId = "learner-1";
		const key = pageProgressStorageKey(JSON.stringify(["course-a", "learner-1"]));
		const saved = '{"page-1":{"seconds":4,"end":false,"done":false}}';
		localStorage.setItem(key, saved);
		Object.assign(window, {
			__praxityRuntime: { ...runtimeStub(), getViewOnlyMemory: () => new Map() },
		});
		page([], "");
		release = attachIsland();
		intersect();
		vi.advanceTimersByTime(60_000);
		visibility("hidden");
		window.dispatchEvent(new Event("pageshow"));
		expect(localStorage.getItem(key)).toBe(saved);
		expect(record()).toEqual({ seconds: 4, end: false, done: false });
	});

	it("waits for logic to reveal a follow-up question before it decides", () => {
		page(
			["q1", "q2"],
			'<div class="praxity-block" data-block-id="q1"></div><div class="praxity-block" data-block-id="q2" hidden></div>',
		);
		const logic = initDomLogicRuntime({
			courseId: "course-a",
			pageId: "page-1",
			pageIdMap: {},
			blocks: ["q1", "q2"].map((id) => ({
				id,
				type: "assessment",
				data: { assessmentType: "choice" },
			})),
			logic: {
				variables: [],
				visibility: [
					{
						blockId: "q2",
						conditions: {
							operator: "and",
							rules: [{ source: "block:q1", field: "isAttempted", comparison: "is", value: true }],
						},
					},
				],
				rules: [],
			},
		});
		release = attachIsland();
		intersect();
		vi.advanceTimersByTime(20_000);
		const q1 = document.querySelector<HTMLElement>('[data-block-id="q1"]');
		const q2 = document.querySelector<HTMLElement>('[data-block-id="q2"]');
		if (q1) q1.dataset.attempted = "true";
		states.q1 = wrongAnswer;
		document.dispatchEvent(
			new CustomEvent("praxity:block-interaction", { detail: { blockId: "q1" } }),
		);
		expect(record()?.done).toBe(false);
		frames();
		expect(q2?.hidden).toBe(false);
		expect(record()?.done).toBe(false);
		states.q2 = wrongAnswer;
		document.dispatchEvent(
			new CustomEvent("praxity:block-interaction", { detail: { blockId: "q2" } }),
		);
		frames();
		expect(record()?.done).toBe(true);
		logic?.destroy();
	});

	it("keeps another tab's done record when this copy saves later", () => {
		page(["q1"], '<div data-block-id="q1"></div>');
		release = attachIsland();
		vi.advanceTimersByTime(3_000);
		const key = pageProgressStorageKey(JSON.stringify(["course-a", null]));
		localStorage.setItem(key, JSON.stringify({ "page-1": { seconds: 30, end: true, done: true } }));
		vi.advanceTimersByTime(5_000);
		visibility("hidden");
		expect(record()).toEqual({ seconds: 30, end: true, done: true });
	});

	it("reconciles with the stored record when the page comes back from the back-forward cache", () => {
		page(["q1"], '<div data-block-id="q1"></div>');
		release = attachIsland();
		vi.advanceTimersByTime(2_000);
		visibility("hidden");
		window.dispatchEvent(new Event("pagehide"));
		const key = pageProgressStorageKey(JSON.stringify(["course-a", null]));
		localStorage.setItem(key, JSON.stringify({ "page-1": { seconds: 25, end: true, done: true } }));
		visibility("visible");
		window.dispatchEvent(new Event("pageshow"));
		vi.advanceTimersByTime(3_000);
		visibility("hidden");
		expect(record()).toEqual({ seconds: 25, end: true, done: true });
	});

	it("counts the visible part of each interval when the tab is hidden, but not a long hidden gap", () => {
		page([], "<p>Text</p>");
		release = attachIsland();
		for (let stretch = 0; stretch < 25; stretch++) {
			visibility("visible");
			vi.advanceTimersByTime(900);
			visibility("hidden");
			vi.advanceTimersByTime(1_100);
		}
		expect(record()?.seconds).toBe(22);
		vi.advanceTimersByTime(3_600_000);
		visibility("visible");
		vi.advanceTimersByTime(1_000);
		expect(record()?.seconds).toBe(23);
	});

	describe("end of content behind the sticky bar", () => {
		function barPage(position: string, barTop: number) {
			page([], "<p>Text</p>");
			document.body.insertAdjacentHTML(
				"beforeend",
				`<nav id="praxity-page-nav" style="position: ${position}"></nav>`,
			);
			const bar = document.getElementById("praxity-page-nav");
			box(bar, barTop);
			scrollRoom(5_000);
			release = attachIsland();
			return { bar, end: document.querySelector("[data-page-progress-end]") };
		}

		it("waits for the end to clear the bar when the observer reports it, as in an LMS frame", () => {
			const { end } = barPage("sticky", 640);
			box(end, 700);
			intersect();
			frames();
			expect(record()?.end).toBe(false);
			box(end, 600);
			document.dispatchEvent(new Event("scroll"));
			expect(record()?.end).toBe(true);
		});

		it("rechecks the bar after a resize, as on rotation", () => {
			const { bar, end } = barPage("fixed", 640);
			box(end, 700);
			intersect();
			frames();
			expect(record()?.end).toBe(false);
			bar?.setAttribute("style", "position: static");
			window.dispatchEvent(new Event("resize"));
			expect(record()?.end).toBe(true);
		});

		it("rechecks the bar's top when the bar wraps or unwraps", () => {
			const { bar, end } = barPage("sticky", 600);
			box(end, 620);
			intersect();
			frames();
			expect(record()?.end).toBe(false);
			box(bar, 660);
			resize();
			expect(record()?.end).toBe(true);
		});
	});

	it("keeps another page's record and raises no error when only the write fails", () => {
		page(["q1"], '<div data-block-id="q1"></div>');
		const key = pageProgressStorageKey(JSON.stringify(["course-a", null]));
		const other = { "page-2": { seconds: 40, end: true, done: true } };
		localStorage.setItem(key, JSON.stringify(other));
		const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new DOMException("full", "QuotaExceededError");
		});
		expect(() => {
			release = attachIsland();
			states.q1 = wrongAnswer;
			intersect();
			vi.advanceTimersByTime(30_000);
			visibility("hidden");
		}).not.toThrow();
		set.mockRestore();
		expect(JSON.parse(localStorage.getItem(key) ?? "")).toEqual(other);
	});

	it("finishes a rating page whose lifetime consumers never settle, but waits on a real Self-check", () => {
		selfCheckOwner(() => false);
		document.documentElement.dataset.praxityIslands = "pageProgress,rating";
		page([], "<p>Text</p>");
		release = attachIsland();
		intersect();
		vi.advanceTimersByTime(20_000);
		expect(record()?.done).toBe(true);
		release();
		localStorage.clear();
		let settled = false;
		selfCheckOwner(() => settled);
		document.documentElement.dataset.praxityIslands = "pageProgress,selfCheck";
		release = attachIsland();
		intersect();
		vi.advanceTimersByTime(20_000);
		expect(record()?.done).toBe(false);
		settled = true;
		document.dispatchEvent(new Event("praxity:self-check-completion"));
		frames();
		expect(record()?.done).toBe(true);
	});

	it("lets only the latest event decide when a second interaction lands between the two frames", () => {
		const flush = heldFrames();
		page(
			["q1", "q2"],
			'<div class="praxity-block" data-block-id="q1"></div><div class="praxity-block" data-block-id="q2" hidden></div>',
		);
		const logic = initDomLogicRuntime({
			courseId: "course-a",
			pageId: "page-1",
			pageIdMap: {},
			blocks: ["q1", "q2"].map((id) => ({
				id,
				type: "assessment",
				data: { assessmentType: "choice" },
			})),
			logic: {
				variables: [],
				visibility: [
					{
						blockId: "q2",
						conditions: {
							operator: "and",
							rules: [{ source: "block:q1", field: "isAttempted", comparison: "is", value: true }],
						},
					},
				],
				rules: [],
			},
		});
		flush();
		release = attachIsland();
		flush();
		flush();
		intersect();
		vi.advanceTimersByTime(20_000);
		const interact = () =>
			document.dispatchEvent(
				new CustomEvent("praxity:block-interaction", { detail: { blockId: "q1" } }),
			);
		interact();
		flush();
		const q1 = document.querySelector<HTMLElement>('[data-block-id="q1"]');
		if (q1) q1.dataset.attempted = "true";
		states.q1 = wrongAnswer;
		interact();
		flush();
		flush();
		flush();
		expect(document.querySelector<HTMLElement>('[data-block-id="q2"]')?.hidden).toBe(false);
		expect(record()?.done).toBe(false);
		logic?.destroy();
	});

	it("does not let a tick decide on answers read before a pending refresh", () => {
		const flush = heldFrames();
		page(["q1", "q2"], '<div data-block-id="q1"></div><div data-block-id="q2" hidden></div>');
		states.q1 = wrongAnswer;
		release = attachIsland();
		flush();
		flush();
		intersect();
		vi.advanceTimersByTime(19_000);
		expect(record()?.done).toBe(false);
		const q2 = document.querySelector<HTMLElement>('[data-block-id="q2"]');
		if (q2) q2.hidden = false;
		document.dispatchEvent(new Event("praxity:visibility-change"));
		vi.advanceTimersByTime(1_000);
		expect(record()).toEqual({ seconds: 20, end: true, done: false });
		flush();
		flush();
		expect(record()?.done).toBe(false);
	});

	it("ignores a bar with no rendered box, as in an embedded Steps page", () => {
		page([], "<p>Text</p>");
		document.body.insertAdjacentHTML(
			"beforeend",
			'<nav id="praxity-page-nav" style="position: sticky"></nav>',
		);
		box(document.getElementById("praxity-page-nav"), 0, 0);
		scrollRoom(5_000);
		release = attachIsland();
		box(document.querySelector("[data-page-progress-end]"), 700);
		intersect();
		expect(record()?.end).toBe(true);
	});

	it("counts the end under a fixed floating bar once the page is scrolled to the bottom", () => {
		page([], "<p>Text</p>");
		document.body.insertAdjacentHTML(
			"beforeend",
			'<nav id="praxity-page-nav" style="position: fixed"></nav>',
		);
		box(document.getElementById("praxity-page-nav"), 700);
		scrollRoom(5_000);
		release = attachIsland();
		box(document.querySelector("[data-page-progress-end]"), 720);
		intersect();
		frames();
		expect(record()?.end).toBe(false);
		scrollRoom(window.innerHeight);
		document.dispatchEvent(new Event("scroll"));
		expect(record()?.end).toBe(true);
	});

	it("skips progress for LMS launches without a learner and keeps identified launches apart", () => {
		const deviceKey = pageProgressStorageKey(JSON.stringify(["course-a", null]));
		const device = JSON.stringify({ "page-1": { seconds: 40, end: true, done: true } });
		localStorage.setItem(deviceKey, device);
		const launch = () =>
			new XapiRuntime(
				{ endpoint: "https://lrs.example/statements", auth: "test", actorMode: "lms" },
				"course-a",
				localStorage,
			);
		for (let attempt = 0; attempt < 2; attempt++) {
			Object.assign(window, { __praxityRuntime: launch() });
			page(["q1"], '<div data-block-id="q1"></div>');
			release = attachIsland();
			vi.advanceTimersByTime(5_000);
			visibility("hidden");
			expect(readPageProgress(window)).toEqual({});
			release();
			visibility("visible");
		}
		expect(Object.keys(localStorage).filter((key) => key.startsWith("praxity-progress:"))).toEqual([
			deviceKey,
		]);
		expect(localStorage.getItem(deviceKey)).toBe(device);
		sessionStorage.setItem(
			"praxity-xapi-actor:course-a",
			JSON.stringify({ mbox: "mailto:learner@example.com" }),
		);
		Object.assign(window, { __praxityRuntime: launch() });
		page(["q1"], '<div data-block-id="q1"></div>');
		release = attachIsland();
		vi.advanceTimersByTime(3_000);
		expect(record()).toEqual({ seconds: 3, end: false, done: false });
		expect(
			localStorage.getItem(
				pageProgressStorageKey(JSON.stringify(["course-a", "mailto:learner@example.com"])),
			),
		).not.toBeNull();
		expect(localStorage.getItem(deviceKey)).toBe(device);
	});
});

describe("outline marks", () => {
	const deviceKey = pageProgressStorageKey(JSON.stringify(["course-a", null]));
	const strings = { progressStarted: "In progress", progressDone: "Done" };
	const row = (id: string, slug = id) =>
		`<li><a data-page-id="${id}" data-page-slug="${slug}" href="${slug}.html"><span class="praxity-outline-label">${id}</span><span class="praxity-sr-only praxity-nav-progress-label" hidden></span></a></li>`;
	const lesson = (ids: string[]) =>
		`<li class="praxity-native-module"><a data-page-slug="${ids[0]}" data-module-pages='${JSON.stringify(ids)}' href="${ids[0]}.html"><span class="praxity-outline-label">${ids.join("+")}</span><span class="praxity-sr-only praxity-nav-progress-label" hidden></span></a></li>`;

	function outlined(
		rows: string,
		pageId: string,
		visited: string[] = [],
		pageProgress: unknown = { progressCheckIds: [], requiredSeconds: 20 },
	) {
		document.body.innerHTML = `<div id="praxity-course-meta" hidden data-course-id="course-a"></div><script id="praxity-config" type="application/json">${JSON.stringify(
			{
				pageId,
				blocks: [],
				pageIdMap: { "page-3": "three" },
				strings,
				pageProgress,
			},
		)}</script><nav class="praxity-outline-fallback"><ol>${rows}</ol></nav><main id="main-content"><p>Text</p></main>`;
		Object.assign(window, {
			__praxityRuntime: { ...runtimeStub(), getVisitedPages: () => visited },
		});
	}

	const mark = (selector: string) => {
		const link = document.querySelector<HTMLElement>(selector);
		const label = link?.querySelector(".praxity-nav-progress-label");
		return [link?.dataset.progress, label?.hasAttribute("hidden") ? undefined : label?.textContent];
	};

	it("marks a visited page with no record as started, a done record as done and leaves unvisited pages bare", () => {
		localStorage.setItem(
			deviceKey,
			JSON.stringify({
				"page-3": { seconds: 40, end: true, done: true },
				"page-4": { seconds: 5, end: false, done: false },
			}),
		);
		outlined(
			["page-1", "page-2", "page-3", "page-4", "page-5"].map((id) => row(id)).join(""),
			"page-1",
			["page-2", "page-3"],
		);
		release = attachIsland();
		expect(mark('[data-page-id="page-1"]')).toEqual(["started", ", In progress"]);
		expect(mark('[data-page-id="page-2"]')).toEqual(["started", ", In progress"]);
		expect(mark('[data-page-id="page-3"]')).toEqual(["done", ", Done"]);
		expect(mark('[data-page-id="page-4"]')).toEqual(["started", ", In progress"]);
		expect(mark('[data-page-id="page-5"]')).toEqual([undefined, undefined]);
	});

	it("rolls lessons up: done when every page is done, started when any page is started", () => {
		localStorage.setItem(
			deviceKey,
			JSON.stringify({
				"page-1": { seconds: 40, end: true, done: true },
				"page-2": { seconds: 40, end: true, done: true },
				"page-4": { seconds: 40, end: true, done: true },
			}),
		);
		outlined(
			[
				lesson(["page-1", "page-2"]),
				lesson(["page-3", "page-4"]),
				lesson(["page-5", "page-6"]),
				lesson(["page-7", "page-8"]),
			].join(""),
			"page-8",
			["three"],
		);
		release = attachIsland();
		expect(mark('[data-module-pages*="page-1"]')).toEqual(["done", ", Done"]);
		expect(mark('[data-module-pages*="page-3"]')).toEqual(["started", ", In progress"]);
		expect(mark('[data-module-pages*="page-5"]')).toEqual([undefined, undefined]);
		expect(mark('[data-module-pages*="page-7"]')).toEqual(["started", ", In progress"]);
	});

	it("falls back to visited pages as started when storage is unavailable", () => {
		localStorage.setItem(
			deviceKey,
			JSON.stringify({ "page-2": { seconds: 40, end: true, done: true } }),
		);
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new DOMException("denied", "SecurityError");
		});
		outlined(["page-1", "page-2", "page-3"].map((id) => row(id)).join(""), "page-1", ["page-2"]);
		expect(() => {
			release = attachIsland();
		}).not.toThrow();
		expect(mark('[data-page-id="page-1"]')).toEqual(["started", ", In progress"]);
		expect(mark('[data-page-id="page-2"]')).toEqual(["started", ", In progress"]);
		expect(mark('[data-page-id="page-3"]')).toEqual([undefined, undefined]);
	});

	it("marks visited pages once the runtime arrives and the current page done when it finishes", () => {
		outlined(["page-1", "page-2", "page-3"].map((id) => row(id)).join(""), "page-1");
		const runtime = Reflect.get(window, "__praxityRuntime");
		Reflect.deleteProperty(window, "__praxityRuntime");
		release = attachIsland();
		expect(mark('[data-page-id="page-1"]')).toEqual(["started", ", In progress"]);
		expect(mark('[data-page-id="page-2"]')).toEqual([undefined, undefined]);
		Object.assign(window, {
			__praxityRuntime: { ...runtime, getVisitedPages: () => ["page-1", "page-2"] },
			__praxityBlockState: { get: () => undefined },
		});
		window.dispatchEvent(new Event("praxity:runtime-ready"));
		expect(mark('[data-page-id="page-2"]')).toEqual(["started", ", In progress"]);
		intersect();
		vi.advanceTimersByTime(20_000);
		expect(record()).toEqual({ seconds: 20, end: true, done: true });
		expect(mark('[data-page-id="page-1"]')).toEqual(["done", ", Done"]);
	});

	it("paints saved records and visits without tracking on pages with no progress facts", () => {
		localStorage.setItem(
			deviceKey,
			JSON.stringify({ "page-2": { seconds: 40, end: true, done: true } }),
		);
		outlined(
			["page-1", "page-2", "page-3"].map((id) => row(id)).join(""),
			"resources",
			["page-1"],
			null,
		);
		release = attachIsland();
		intersect?.();
		vi.advanceTimersByTime(60_000);
		expect(mark('[data-page-id="page-1"]')).toEqual(["started", ", In progress"]);
		expect(mark('[data-page-id="page-2"]')).toEqual(["done", ", Done"]);
		expect(mark('[data-page-id="page-3"]')).toEqual([undefined, undefined]);
		expect(Object.keys(readPageProgress(window))).toEqual(["page-2"]);
		expect(document.querySelector("[data-page-progress-end]")).toBeNull();
	});

	it("repaints from fresh records and visits when the page returns from the back-forward cache", () => {
		localStorage.setItem(
			deviceKey,
			JSON.stringify({ "page-1": { seconds: 40, end: true, done: true } }),
		);
		let visited = ["page-1"];
		outlined(["page-1", "page-2", "page-3"].map((id) => row(id)).join(""), "page-1");
		Object.assign(window, {
			__praxityRuntime: { ...runtimeStub(), getVisitedPages: () => visited },
		});
		release = attachIsland();
		expect(mark('[data-page-id="page-1"]')).toEqual(["done", ", Done"]);
		expect(mark('[data-page-id="page-2"]')).toEqual([undefined, undefined]);
		window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
		localStorage.setItem(
			deviceKey,
			JSON.stringify({
				"page-1": { seconds: 40, end: true, done: true },
				"page-2": { seconds: 40, end: true, done: true },
			}),
		);
		visited = ["page-1", "page-2", "page-3"];
		window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
		expect(mark('[data-page-id="page-2"]')).toEqual(["done", ", Done"]);
		expect(mark('[data-page-id="page-3"]')).toEqual(["started", ", In progress"]);
	});
});

describe("course-wide count", () => {
	const deviceKey = pageProgressStorageKey(JSON.stringify(["course-a", null]));
	const done = { seconds: 40, end: true, done: true };
	const started = { seconds: 5, end: false, done: false };
	const lessons = [
		["page-1", "page-2", "page-3"],
		["page-4", "page-5"],
	];
	const ids = lessons.flat();
	const french = {
		pageCount: "{count} pages",
		pagesDone: "{count} pages terminées sur {total}",
		pagesDoneOne: "{count} page terminée sur {total}",
	};

	function counted(records: Record<string, unknown>, config: Record<string, unknown> = {}) {
		localStorage.setItem(deviceKey, JSON.stringify(records));
		document.body.innerHTML = `<div id="praxity-course-meta" hidden data-course-id="course-a"></div><script id="praxity-config" type="application/json">${JSON.stringify(
			{
				pageId: "page-1",
				blocks: [],
				totalPages: ids.length,
				pages: ids.map((id) => ({ id })),
				sourceLocale: "en",
				strings: {
					pageCount: "{count} pages",
					pagesDone: "{count} of {total} pages done",
					pagesDoneOne: "{count} of {total} pages done",
				},
				pageProgress: { progressCheckIds: [], requiredSeconds: 20 },
				...config,
			},
		)}</script><nav class="praxity-outline-fallback"><p class="praxity-native-sidebar-meta" data-pages-done>5 pages</p><p class="praxity-native-sidebar-meta">~9 min</p><ol>${lessons
			.map((pages) => `<li><a data-module-pages='${JSON.stringify(pages)}'></a></li>`)
			.join("")}${lessons[0]
			.map((id) => `<li><a data-page-id="${id}"></a></li>`)
			.join("")}</ol></nav><main id="main-content"><p>Text</p></main>`;
		Object.assign(window, { __praxityRuntime: runtimeStub() });
	}

	const header = () =>
		[...document.querySelectorAll(".praxity-native-sidebar-meta")].map((line) => line.textContent);

	it("counts each done page once across lessons and ignores a record for a removed page", () => {
		counted({
			"page-1": started,
			"page-2": done,
			"page-3": done,
			"page-5": done,
			"removed-page": done,
		});
		release = attachIsland();
		expect(header()).toEqual(["3 of 5 pages done", "~9 min"]);
	});

	it("leaves the Resources page out of the count", () => {
		counted(
			{ "page-2": done, resources: done },
			{
				pageId: "resources",
				pages: [...ids, "resources"].map((id) => ({ id })),
				pageProgress: undefined,
			},
		);
		release = attachIsland();
		expect(header()).toEqual(["1 of 5 pages done", "~9 min"]);
	});

	it.each([
		[0, "0 page terminée sur 5"],
		[1, "1 page terminée sur 5"],
		[2, "2 pages terminées sur 5"],
	])("agrees in French with %s done", (count, expected) => {
		counted(Object.fromEntries(ids.slice(0, count).map((id) => [id, done])), {
			sourceLocale: "fr-CA",
			strings: french,
		});
		release = attachIsland();
		expect(header()).toEqual([expected, "~9 min"]);
	});

	it("shows zero done before any page is finished", () => {
		counted({});
		release = attachIsland();
		expect(header()).toEqual(["0 of 5 pages done", "~9 min"]);
	});

	it("keeps the page count when storage is blocked", () => {
		counted({ "page-2": done });
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new DOMException("denied", "SecurityError");
		});
		release = attachIsland();
		expect(header()).toEqual(["5 pages", "~9 min"]);
	});

	it("keeps the page count when the launch has no learner", () => {
		learnerId = null;
		counted({ "page-2": done });
		release = attachIsland();
		expect(header()).toEqual(["5 pages", "~9 min"]);
	});

	it("shows the saved count in a view-only launch", () => {
		counted({ "page-2": done });
		Object.assign(window, {
			__praxityRuntime: { ...runtimeStub(), getViewOnlyMemory: () => ({}) },
		});
		release = attachIsland();
		expect(header()).toEqual(["1 of 5 pages done", "~9 min"]);
	});

	it("updates when the current page finishes", () => {
		counted({ "page-2": done });
		Object.assign(window, { __praxityBlockState: { get: () => undefined } });
		release = attachIsland();
		expect(header()).toEqual(["1 of 5 pages done", "~9 min"]);
		intersect();
		vi.advanceTimersByTime(20_000);
		expect(record()).toEqual({ seconds: 20, end: true, done: true });
		expect(header()).toEqual(["2 of 5 pages done", "~9 min"]);
	});

	it("follows a back-forward cache restore, and returns to the page count if storage is gone", () => {
		counted({ "page-1": done });
		release = attachIsland();
		expect(header()).toEqual(["1 of 5 pages done", "~9 min"]);
		const restore = () => {
			window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
			window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
		};
		localStorage.setItem(deviceKey, JSON.stringify({ "page-1": done, "page-4": done }));
		restore();
		expect(header()).toEqual(["2 of 5 pages done", "~9 min"]);
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new DOMException("denied", "SecurityError");
		});
		restore();
		expect(header()).toEqual(["5 pages", "~9 min"]);
	});

	it("leaves the two lines of the published header in place and changes only the first", () => {
		const pages = ids.map((id) => ({ id, title: id, blocks: [] }));
		document.documentElement.innerHTML = generateHtmlPage({
			config: {
				id: "course-a",
				title: "Meeting preparation",
				sourceLocale: "en",
				navigationStyle: "steps",
				completionMethod: "allPages",
				totalPages: pages.length,
				pages,
			},
			page: pages[0],
			index: 0,
			currentSlug: ids[0],
			slugList: ids.map((id) => ({ pageId: id, slug: id, title: id })),
			slugMap: new Map(ids.map((id) => [id, id])),
			islandAssets: {
				loaderFilename: "island-loader.js",
				islandFilenames: { nav: "nav.js", pageProgress: "page-progress.js" },
			},
		});
		Object.assign(window, { __praxityRuntime: runtimeStub() });
		localStorage.setItem(deviceKey, JSON.stringify({ "page-2": done, "page-4": done }));
		const lines = () =>
			[...document.querySelectorAll(".praxity-native-sidebar-header > p")].map((line) => [
				line.outerHTML.replace(line.innerHTML, ""),
				line.textContent,
			]);
		const before = lines();
		expect(before.map(([, text]) => text)).toEqual(["5 pages", "~1 min"]);
		release = attachIsland();
		expect(lines()).toEqual([[before[0][0], "2 of 5 pages done"], before[1]]);
	});
});
