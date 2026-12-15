/** @vitest-environment jsdom */
import {
	type ChoiceStateQuestion,
	choiceQuestionSignature,
} from "@praxity/shared-blocks/choice-state-facts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { attachIsland, readPageProgress } from "../../template/src/islands/island-page-progress";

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
let identity: { learnerId: string } | null;
let release: () => void;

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

beforeEach(() => {
	vi.useFakeTimers();
	localStorage.clear();
	states = {};
	identity = null;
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
	Object.assign(window, { __praxityRuntime: { getLearnerIdentity: () => identity } });
	release = () => {};
});

afterEach(() => {
	release();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	Reflect.deleteProperty(window, "__praxityRuntime");
	Reflect.deleteProperty(window, "__praxityBlockState");
});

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
		expect(record()?.done).toBe(false);
		states.q3 = wrongAnswer;
		document.dispatchEvent(new Event("praxity:self-check-completion"));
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
		identity = { learnerId: "learner-1" };
		expect(record()).toBeUndefined();
		release = attachIsland();
		vi.advanceTimersByTime(2_000);
		expect(record()).toEqual({ seconds: 2, end: false, done: false });
		identity = null;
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
			__praxityRuntime: { getLearnerIdentity: () => identity },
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
});
