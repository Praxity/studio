import { getStrings } from "@praxity/shared-blocks/i18n/strings";
import type { LearnerBlockStateRuntime } from "@praxity/shared-blocks/learner-block-state";
import { navigatePage, navigatePageAction } from "@praxity/shared-blocks/viewer/navigate-page";
import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { initializeScorm12Host } from "../../template/src/hosts/scorm12";
import { initializeScorm2004Host } from "../../template/src/hosts/scorm2004";
import { resetScormSessions } from "../scorm/api/session";
import type { WindowLike } from "../scorm/api-discovery";
import { pageProgressStorageKey } from "../scorm/local-storage-runtime";
import type { SCORMRuntime } from "../scorm/types";

type Format = "scorm12" | "scorm2004";
type StartRefusal = "throws" | "false" | "error code";
const documents: JSDOM[] = [];
afterEach(() => {
	for (const dom of documents.splice(0)) dom.window.close();
	vi.unstubAllGlobals();
});

function launch(
	format: Format,
	options: {
		values?: Record<string, string>;
		course?: Record<string, unknown>;
		lang?: string;
	} = {},
) {
	const calls: string[][] = [];
	const values: Record<string, string> = { ...options.values };
	const saved: Record<string, string> = {};
	const storage = new JSDOM("", { url: "https://course.example/" });
	documents.push(storage);
	let lastError = "0";
	let commitsAccepted = Number.POSITIVE_INFINITY;
	let startRefusal: StartRefusal | undefined;
	const record = (name: string, ...args: string[]) => {
		calls.push([name, ...args]);
		return "true";
	};
	const get = (key: string) => {
		record("get", key);
		if (lastError !== "0") return "";
		return values[key] ?? "";
	};
	let refusedStatus: string | undefined;
	let refusalThrows = false;
	const set = (key: string, value: string) => {
		record("set", key, value);
		if (value === refusedStatus) {
			if (refusalThrows) throw new Error("status refused");
			return "false";
		}
		values[key] = value;
		return "true";
	};
	const commit = () => {
		record("commit");
		if (commitsAccepted-- <= 0) return "false";
		Object.assign(saved, values);
		return "true";
	};
	const start = () => {
		if (startRefusal === "throws") throw new Error("LMS refused");
		lastError = startRefusal === "error code" ? (format === "scorm12" ? "101" : "102") : "0";
		return startRefusal ? "false" : record("initialize");
	};
	const api =
		format === "scorm12"
			? {
					LMSInitialize: start,
					LMSFinish: () => record("terminate"),
					LMSGetValue: get,
					LMSSetValue: set,
					LMSCommit: commit,
					LMSGetLastError: () => lastError,
					LMSGetErrorString: () => "",
					LMSGetDiagnostic: () => "",
				}
			: {
					Initialize: start,
					Terminate: () => record("terminate"),
					GetValue: get,
					SetValue: set,
					Commit: commit,
					GetLastError: () => lastError,
					GetErrorString: () => "",
					GetDiagnostic: () => "",
				};
	const lms = { [format === "scorm12" ? "API" : "API_1484_11"]: api };
	const page = (
		role = "content",
		slug = "one",
		ready?: () => void,
		prepare?: (view: Window) => void,
	) => {
		const config = {
			version: 1,
			courseId: "finish",
			pageId: slug,
			pageTitle: slug === "one" ? "One" : "Two",
			currentPage: slug === "one" ? 1 : 2,
			totalPages: 2,
			currentSlug: slug,
			availableSlugs: ["one", "two"],
			pageIdMap: { one: "one", two: "two" },
			completionMethod: "allPages",
			pageRole: role,
			strings: {},
			...options.course,
		};
		const dom = new JSDOM(
			`<!doctype html><html lang="${options.lang ?? "en"}"><main id="main-content"><h1>${config.pageTitle}</h1></main><script id="praxity-host-config" type="application/json">${JSON.stringify(config)}</script><script id="praxity-deployment-config" type="application/json">${JSON.stringify({ format })}</script>`,
			{ url: `https://course.example/${role === "content" ? slug : role}.html` },
		);
		documents.push(dom);
		Object.defineProperty(dom.window, "parent", { value: lms });
		Object.defineProperty(dom.window, "localStorage", { value: storage.window.localStorage });
		Object.defineProperty(dom.window.document, "readyState", { value: "complete" });
		vi.stubGlobal("window", dom.window);
		vi.stubGlobal("document", dom.window.document);
		vi.stubGlobal("sessionStorage", dom.window.sessionStorage);
		if (ready) dom.window.addEventListener("praxity:runtime-ready", ready);
		prepare?.(dom.window as unknown as Window);
		const started = format === "scorm12" ? initializeScorm12Host() : initializeScorm2004Host();
		const runtime = (dom.window as unknown as { __praxityRuntime: SCORMRuntime }).__praxityRuntime;
		const state = (dom.window as unknown as { __praxityBlockState: LearnerBlockStateRuntime })
			.__praxityBlockState;
		return { dom, runtime, started, state };
	};
	return {
		calls,
		values,
		saved,
		page,
		storage: storage.window.localStorage,
		endLaunch: () => {
			lastError = "122";
		},
		refuseStart: (how: StartRefusal = "error code") => {
			startRefusal = how;
		},
		allowStart: () => {
			startRefusal = undefined;
		},
		failCommit: () => {
			commitsAccepted = 0;
		},
		allowCommit: () => {
			commitsAccepted = Number.POSITIVE_INFINITY;
		},
		leaveWithRoomFor: (saves: number, dom: JSDOM) => {
			commitsAccepted = saves;
			unload(dom);
			commitsAccepted = Number.POSITIVE_INFINITY;
		},
		refuseStatus: (status?: string, throws = false) => {
			refusedStatus = status;
			refusalThrows = throws;
		},
	};
}

const actionConfig = {
	currentPage: 1,
	currentSlug: "one",
	pages: [{ slug: "one" }, { slug: "two" }],
	pageIdMap: { one: "one", two: "two" },
};

describe.each(["scorm12", "scorm2004"] as const)("%s explicit finish host", (format) => {
	it("commits completion before terminating through authored End", () => {
		const launchState = launch(format);
		launchState.page();
		expect(navigatePageAction("__end_lesson__", actionConfig)).toBe(true);
		expect(launchState.calls.slice(-2).map(([name]) => name)).toEqual(["commit", "terminate"]);
		expect(launchState.values[format === "scorm12" ? "cmi.core.exit" : "cmi.exit"]).toBe(
			format === "scorm12" ? "" : "normal",
		);
	});

	it.each(["button", "logic"])(
		"finishes through the %s End interface and makes no later LMS calls",
		(source) => {
			const { calls, values, page } = launch(format);
			const { dom } = page();
			const finish = () =>
				source === "button"
					? navigatePageAction("__end_lesson__", actionConfig)
					: navigatePage({ targetSlug: "two", direction: "forward", currentSlug: "one" });
			if (source === "logic")
				dom.window.__praxityLogicEngine = {
					evaluate: () => {},
					getJumpTarget: () => "__end_lesson__",
				};
			expect(finish()).toBe(true);
			expect(calls.filter(([name]) => name === "terminate")).toHaveLength(1);
			expect(calls.slice(-2).map(([name]) => name)).toEqual(["commit", "terminate"]);
			expect(values[format === "scorm12" ? "cmi.core.exit" : "cmi.exit"]).toBe(
				format === "scorm12" ? "" : "normal",
			);
			const finishedCalls = calls.length;
			expect(finish()).toBe(true);
			dom.window.dispatchEvent(new dom.window.Event("beforeunload"));
			dom.window.dispatchEvent(new dom.window.PageTransitionEvent("pagehide"));
			expect(calls).toHaveLength(finishedCalls);
		},
	);

	it("ends communication after a failed final commit through the authored action", () => {
		const { calls, page, failCommit, allowCommit } = launch(format);
		page();
		failCommit();
		expect(navigatePageAction("__end_lesson__", actionConfig)).toBe(false);
		expect(calls.filter(([name]) => name === "terminate")).toHaveLength(0);
		const endedCalls = [...calls];
		allowCommit();
		expect(navigatePageAction("__end_lesson__", actionConfig)).toBe(false);
		expect(calls).toEqual(endedCalls);
	});

	it.each([
		{ cause: "the course has ended", sessionOpen: false },
		{ cause: "the LMS refuses to start", sessionOpen: false },
		{ cause: "the page breaks after the session opens", sessionOpen: true },
	])("tells the page whether the session was open when $cause", ({ cause, sessionOpen }) => {
		const course = launch(format);
		if (cause === "the course has ended") {
			course.page("content", "two");
			expect(navigatePageAction("__end_lesson__", actionConfig)).toBe(true);
		}
		if (cause === "the LMS refuses to start") course.refuseStart();
		const failures: unknown[] = [];
		expect(() =>
			course.page("content", "one", undefined, (view) => {
				view.addEventListener("praxity:host-failed", (event) =>
					failures.push((event as CustomEvent).detail),
				);
				if (sessionOpen)
					view.__praxityPrivacyBootstrap = () => {
						throw new Error("broken");
					};
			}),
		).toThrow();
		expect(failures).toEqual([{ sessionOpen }]);
	});

	it.each(["throws", "false", "error code"] as const)(
		"says so and stops submissions when the LMS refuses to start (%s)",
		(how) => {
			const course = launch(format);
			course.refuseStart(how);
			const told = vi.fn();
			let view!: Window;
			expect(() =>
				course.page("content", "one", undefined, (win) => {
					view = win;
					win.addEventListener("praxity:scorm-session-ended", told);
				}),
			).toThrow();
			expect(told).toHaveBeenCalledOnce();
			const state = view.__praxityBlockState;
			state?.set("check", { answer: "A" });
			expect(state?.get("check")).toBeUndefined();
			expect(state?.getSaveResult?.("check")).toEqual({
				status: "not-saved",
				code: "commit-refused",
			});
			unload({ window: view } as unknown as JSDOM);
			expect(course.calls.filter(([name]) => name !== "get")).toEqual([]);
			course.allowStart();
			const next = course.page("content", "two", undefined, (win) =>
				win.addEventListener("praxity:scorm-session-ended", told),
			);
			expect(next.started).toBe(true);
			expect(told).toHaveBeenCalledOnce();
			expect(next.state.getSaveResult?.("check")).toBeUndefined();
		},
	);

	it.each([
		["records its visit at once", {}],
		["waits for an earlier self-check", { deferVisits: true }],
	])("stops when the LMS still refuses the save on a next page that %s", (_name, options) => {
		const course = launch(format, { course: options });
		const first = course.page();
		course.failCommit();
		const told = vi.fn();
		first.dom.window.addEventListener("praxity:scorm-session-ended", told);
		unload(first.dom);
		expect(told).not.toHaveBeenCalled();
		const listen = (win: Window) => win.addEventListener("praxity:scorm-session-ended", told);
		const next = course.page("content", "two", undefined, listen);
		expect(told).toHaveBeenCalledOnce();
		expect(next.state.getSaveResult?.("check")).toEqual({
			status: "not-saved",
			code: "commit-refused",
		});
		const calls = [...course.calls];
		course.page("content", "one", undefined, listen);
		expect(told).toHaveBeenCalledTimes(2);
		expect(course.calls).toEqual(calls);
	});

	it.each([0, 1])(
		"keeps saving when the browser has room for only %i saves as a page closes",
		(room) => {
			const course = launch(format);
			const told = vi.fn();
			const listen = (win: Window) => win.addEventListener("praxity:scorm-session-ended", told);
			const first = course.page("content", "one", undefined, (win) => {
				listen(win);
				win.addEventListener("beforeunload", () => answer(first.dom, "rating"));
			});
			answer(first.dom, "first");
			course.leaveWithRoomFor(room, first.dom);

			const last = course.page("content", "two", undefined, listen);
			expect(course.saved).toEqual(course.values);
			expect(
				course.saved[format === "scorm12" ? "cmi.core.lesson_status" : "cmi.completion_status"],
			).toBe("completed");
			answer(last.dom, "second");
			expect(course.saved).toEqual(course.values);
			expect(last.runtime.getInteractions().map(({ id }) => id)).toEqual([
				"first",
				"rating",
				"second",
			]);
			expect(last.state.getSaveResult?.("second")).toBeUndefined();
			expect(told).not.toHaveBeenCalled();
		},
	);

	describe.each([
		["the learner cancels leaving", "beforeunload"],
		["the browser brings the page back from its cache", "pagehide"],
	])("when %s after a refused save", (_name, type) => {
		const stay = async () => {
			const course = launch(format);
			const told = vi.fn();
			const opened = course.page("content", "one", undefined, (win) =>
				win.addEventListener("praxity:scorm-session-ended", told),
			);
			const { window: win } = opened.dom;
			course.failCommit();
			dispatchInChromium(opened.dom, new win.PageTransitionEvent(type, { persisted: true }));
			if (type === "pagehide")
				win.dispatchEvent(new win.PageTransitionEvent("pageshow", { persisted: true }));
			await new Promise((resolve) => win.setTimeout(resolve));
			expect(told).not.toHaveBeenCalled();
			return { course, told, ...opened };
		};

		it("saves the next answer", async () => {
			const { course, told, dom, state } = await stay();
			course.allowCommit();
			answer(dom, "check");
			expect(course.saved).toEqual(course.values);
			expect(state.getSaveResult?.("check")).toBeUndefined();
			expect(told).not.toHaveBeenCalled();
		});

		it("stops at the next answer the LMS refuses", async () => {
			const { course, told, dom, state } = await stay();
			answer(dom, "check");
			expect(told).toHaveBeenCalledOnce();
			expect(state.getSaveResult?.("check")).toEqual({
				status: "not-saved",
				code: "commit-refused",
			});
			const calls = [...course.calls];
			unload(dom);
			expect(course.calls).toEqual(calls);
		});
	});

	it.each([
		["an answer", "praxity:assessment-response", { blockId: "check", correct: true }, "check"],
		["a group", "praxity:assessment-group-complete", { groupId: "all", passed: true }, "all"],
	])("names the answer a refused save was for: %s", (_name, type, detail, answeredId) => {
		const course = launch(format);
		const refusals: unknown[] = [];
		const { dom } = course.page("content", "one", undefined, (win) =>
			win.addEventListener("praxity:scorm-session-ended", (event) =>
				refusals.push((event as CustomEvent).detail.answeredId),
			),
		);
		course.failCommit();
		dom.window.document.dispatchEvent(new dom.window.CustomEvent(type, { detail }));
		expect(refusals).toEqual([answeredId]);
	});

	it("says nothing about saving on a page opened after the course has ended", () => {
		const course = launch(format);
		course.page("content", "two");
		expect(navigatePageAction("__end_lesson__", actionConfig)).toBe(true);
		const told = vi.fn();
		let view!: Window;
		expect(() =>
			course.page("content", "one", undefined, (win) => {
				view = win;
				win.addEventListener("praxity:scorm-session-ended", told);
			}),
		).toThrow();
		expect(told).not.toHaveBeenCalled();
		expect(view.__praxityBlockState).toBeUndefined();
	});

	it("commits every pagehide and beforeunload without terminating", () => {
		const { calls, values, page } = launch(format);
		const { dom } = page();
		for (const persisted of [false, true]) {
			const commits = calls.filter(([name]) => name === "commit").length;
			dom.window.dispatchEvent(new dom.window.PageTransitionEvent("pagehide", { persisted }));
			expect(calls.filter(([name]) => name === "commit")).toHaveLength(commits + 1);
		}
		dom.window.dispatchEvent(new dom.window.Event("beforeunload"));
		expect(calls.filter(([name]) => name === "commit")).toHaveLength(3);
		expect(values[format === "scorm12" ? "cmi.core.exit" : "cmi.exit"]).toBe("suspend");
		expect(calls.filter(([name]) => name === "terminate")).toHaveLength(0);
	});

	it("lets a same-launch glossary commit without changing visits or bookmark", () => {
		const { calls, values, page } = launch(format);
		page();
		const bookmarkKey = format === "scorm12" ? "cmi.core.lesson_location" : "cmi.location";
		const bookmark = values[bookmarkKey];
		const saved = values["cmi.suspend_data"];
		const utility = page("glossary");
		expect(utility.started).toBe(true);
		utility.dom.window.dispatchEvent(new utility.dom.window.PageTransitionEvent("pagehide"));
		expect(calls.filter(([name]) => name === "commit")).toHaveLength(1);
		expect(values[bookmarkKey]).toBe(bookmark);
		expect(values["cmi.suspend_data"]).toBe(saved);
		expect(calls.filter(([name]) => name === "initialize")).toHaveLength(1);
		expect(calls.filter(([name]) => name === "terminate")).toHaveLength(0);
	});
});

describe.each(["scorm12", "scorm2004"] as const)("%s completion on arrival", (format) => {
	const statusKey = format === "scorm12" ? "cmi.core.lesson_status" : "cmi.completion_status";
	const commits = (calls: string[][]) => calls.filter(([name]) => name === "commit").length;
	const finalize = ({ state }: { state: LearnerBlockStateRuntime }) =>
		state.finalizeLearner?.({ revision: 1, current: () => true });
	const endPageHeading = async (dom: JSDOM) => {
		const doc = dom.window.document;
		doc.body.insertAdjacentHTML(
			"beforeend",
			'<div id="praxity-course-meta" data-course-id="finish"></div><h2 id="praxity-completion-heading"></h2><p data-course-time></p>',
		);
		Object.assign(dom.window, { __PRAXITY_STRINGS__: getStrings("en"), matchMedia });
		vi.stubGlobal("matchMedia", matchMedia);
		vi.stubGlobal("requestAnimationFrame", () => 0);
		const { initNavigationIsland } = await import("../../template/src/islands/island-nav");
		initNavigationIsland();
		return doc.getElementById("praxity-completion-heading")?.textContent;
	};
	const matchMedia = () => ({
		matches: false,
		addEventListener: () => {},
		removeEventListener: () => {},
	});

	it("commits only the visit that completes the course", async () => {
		const lms = launch(format);
		lms.page();
		expect(commits(lms.calls)).toBe(0);
		expect(lms.values[statusKey]).toBe("incomplete");

		const last = lms.page("content", "two");
		expect(commits(lms.calls)).toBe(1);
		expect(lms.calls.at(-1)).toEqual(["commit"]);
		expect(lms.values[statusKey]).toBe("completed");
		expect(JSON.parse(lms.values["cmi.suspend_data"]).visitedPages).toEqual(["one", "two"]);
		expect(await endPageHeading(last.dom)).toBe("Course complete");

		lms.page();
		lms.page("content", "two");
		expect(commits(lms.calls)).toBe(1);
		unload(last.dom);
		expect(commits(lms.calls)).toBe(3);
		expect(lms.calls.filter(([name]) => name === "terminate")).toHaveLength(0);
	});

	it("commits a deferred visit when that visit completes the course", () => {
		const lms = launch(format, { course: { deferVisits: true } });
		finalize(lms.page());
		expect(commits(lms.calls)).toBe(0);
		const last = lms.page("content", "two");
		expect(commits(lms.calls)).toBe(0);
		finalize(last);
		expect(commits(lms.calls)).toBe(1);
		expect(lms.values[statusKey]).toBe("completed");
	});

	it.each([
		["a pass mark", { passMark: 80, scoredAssessmentIds: ["check"] }],
		["the legacy quiz rule", { completionMethod: "quiz" }],
	])("holds completion until the learner leaves in a course with %s", (_name, course) => {
		const lms = launch(format, {
			course,
			values: {
				"cmi.suspend_data": JSON.stringify({
					visitedPages: ["one"],
					interactions: [
						{ id: "check", response: "A", correct: true, score: 100, timestamp: 1_760_000_000_000 },
					],
				}),
			},
		});
		const last = lms.page("content", "two");
		expect(commits(lms.calls)).toBe(0);
		expect(lms.values[statusKey]).toBe("incomplete");
		unload(last.dom);
		expect(lms.values[statusKey]).toBe(format === "scorm12" ? "passed" : "completed");
	});

	it("saves a pass-mark completion on arrival once a save has failed as a page closed", () => {
		const lms = launch(format, {
			course: { passMark: 80, scoredAssessmentIds: ["check"] },
		});
		const first = lms.page();
		answer(first.dom, "check");
		lms.leaveWithRoomFor(0, first.dom);
		const last = lms.page("content", "two");
		lms.leaveWithRoomFor(0, last.dom);
		expect(lms.saved[statusKey]).toBe(format === "scorm12" ? "passed" : "completed");
	});

	it.each([true, false])(
		"sends no completion on arrival while the scored question is unanswered (required: %s)",
		(required) => {
			const lms = launch(format, {
				course: {
					passMark: 80,
					scoredAssessmentIds: ["check"],
					...(required && { requiredAssessmentIds: ["check"] }),
				},
			});
			lms.leaveWithRoomFor(0, lms.page().dom);
			const last = lms.page("content", "two");
			expect(lms.saved[statusKey] ?? "incomplete").toBe("incomplete");
			answer(last.dom, "check");
			expect(lms.saved[statusKey]).toBe(format === "scorm12" ? "passed" : "completed");
		},
	);

	it.each([
		[
			"the last page of a course with a pass mark",
			{ passMark: 80, scoredAssessmentIds: ["check"] },
		],
		["a page partway through a course without one", { totalPages: 3 }],
	])("saves once the learner returns to a hidden tab: %s", (_name, course) => {
		vi.useFakeTimers({ toFake: ["setTimeout"] });
		const lms = launch(format, { course });
		const first = lms.page();
		answer(first.dom, "check");
		lms.leaveWithRoomFor(0, first.dom);
		lms.failCommit();
		const told = vi.fn();
		let visibility = "hidden";
		const last = lms.page("content", "two", undefined, (win) => {
			Object.defineProperty(win.document, "visibilityState", { get: () => visibility });
			win.setTimeout = setTimeout as unknown as typeof win.setTimeout;
			win.addEventListener("praxity:scorm-session-ended", told);
		});
		visibility = "visible";
		last.dom.window.document.dispatchEvent(new last.dom.window.Event("visibilitychange"));
		lms.allowCommit();
		vi.runAllTimers();
		vi.useRealTimers();
		expect(told).not.toHaveBeenCalled();
		expect(lms.saved).toEqual(lms.values);
		expect(JSON.parse(lms.saved["cmi.suspend_data"]).visitedPages).toEqual(["one", "two"]);
		expect(lms.saved[statusKey]).toBe(
			"totalPages" in course ? "incomplete" : format === "scorm12" ? "passed" : "completed",
		);
	});

	it("sends no completion without a result when the learner returns to a hidden tab", () => {
		vi.useFakeTimers({ toFake: ["setTimeout"] });
		const lms = launch(format, {
			course: { passMark: 80, scoredAssessmentIds: ["check"], deferVisits: true },
		});
		const visit = (state: LearnerBlockStateRuntime) =>
			state.finalizeLearner?.({ current: () => true } as never);
		const first = lms.page();
		visit(first.state);
		lms.leaveWithRoomFor(0, first.dom);
		let visibility = "hidden";
		const last = lms.page("content", "two", undefined, (win) => {
			Object.defineProperty(win.document, "visibilityState", { get: () => visibility });
			win.setTimeout = setTimeout as unknown as typeof win.setTimeout;
		});
		visit(last.state);
		visibility = "visible";
		last.dom.window.document.dispatchEvent(new last.dom.window.Event("visibilitychange"));
		vi.runAllTimers();
		vi.useRealTimers();
		expect(lms.saved[statusKey] ?? "incomplete").toBe("incomplete");
		answer(last.dom, "check");
		expect(lms.saved[statusKey]).toBe(format === "scorm12" ? "passed" : "completed");
	});

	it.each(["completed", ...(format === "scorm12" ? ["passed"] : [])])(
		"sends no commit on arrival when the LMS reopens a %s course",
		(status) => {
			const lms = launch(format, {
				values: {
					[statusKey]: status,
					"cmi.suspend_data": JSON.stringify({ visitedPages: ["one", "two"], interactions: [] }),
				},
			});
			lms.page();
			lms.page("content", "two");
			expect(commits(lms.calls)).toBe(0);
			expect(lms.values[statusKey]).toBe(status);
		},
	);

	it("does not claim completion after the LMS refuses the commit", async () => {
		const lms = launch(format);
		lms.page();
		lms.failCommit();
		const last = lms.page("content", "two");
		expect(last.started).toBe(true);
		expect(commits(lms.calls)).toBe(1);
		expect(last.state.getSaveResult?.("check")).toEqual({
			status: "not-saved",
			code: "commit-refused",
		});
		expect(await endPageHeading(last.dom)).toBe("End of course");
	});

	it("does not claim completion the LMS refused, and sends it again on leaving", async () => {
		const lms = launch(format);
		lms.page();
		lms.refuseStatus("completed");
		const last = lms.page("content", "two");
		expect(last.started).toBe(true);
		expect(commits(lms.calls)).toBe(0);
		expect(await endPageHeading(last.dom)).toBe("End of course");

		lms.refuseStatus();
		unload(last.dom);
		expect(lms.values[statusKey]).toBe("completed");
		expect(commits(lms.calls)).toBe(2);
		expect(await endPageHeading(lms.page("content", "two").dom)).toBe("Course complete");
	});

	it("still starts the page when the LMS throws on completion", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const lms = launch(format);
		lms.page();
		lms.refuseStatus("completed", true);
		const ready = vi.fn();
		const last = lms.page("content", "two", ready);
		expect(ready).toHaveBeenCalledOnce();
		lms.refuseStatus();
		unload(last.dom);
		expect(lms.values[statusKey]).toBe("completed");
		warn.mockRestore();
	});
});

it.each(["failed", "passed"] as const)("preserves SCORM 1.2 %s on explicit finish", (status) => {
	const { calls, values, page } = launch("scorm12");
	page().runtime.setCompletion(status);
	expect(navigatePageAction("__end_lesson__", actionConfig)).toBe(true);
	expect(values["cmi.core.lesson_status"]).toBe(status);
	expect(values["cmi.core.exit"]).toBe(status === "failed" ? "suspend" : "");
	expect(calls.filter(([name]) => name === "terminate")).toHaveLength(1);
});

it.each(["failed", "unknown", "passed"] as const)(
	"uses shared SCORM 2004 %s state on a resources page",
	(status) => {
		const { calls, values, page } = launch("scorm2004", {
			course: { passMark: 80, scoredAssessmentIds: ["check"] },
		});
		const content = page();
		content.runtime.setCompletion("completed");
		content.runtime.setSuccess?.(status);
		const utility = page("resources");
		utility.dom.window.dispatchEvent(new utility.dom.window.Event("beforeunload"));
		expect(values["cmi.exit"]).toBe("suspend");
		utility.dom.window.dispatchEvent(new utility.dom.window.PageTransitionEvent("pagehide"));
		expect(calls.filter(([name]) => name === "commit")).toHaveLength(2);
	},
);

const reviewLaunch = {
	"cmi.mode": "review",
	"cmi.credit": "no-credit",
	"cmi.entry": "ab-initio",
	"cmi.completion_status": "unknown",
	"cmi.learner_id": "learner",
};
const normalLaunch = {
	...reviewLaunch,
	"cmi.mode": "normal",
	"cmi.credit": "credit",
};
const completeOnFirstPage = { completionMethod: "percentage", completionThreshold: 50 };

const answer = (dom: JSDOM, blockId: string, detail: Record<string, unknown> = {}) =>
	dom.window.document.dispatchEvent(
		new dom.window.CustomEvent("praxity:assessment-response", {
			detail: { blockId, responseText: "Answer", correct: true, score: 1, maxScore: 1, ...detail },
		}),
	);
const dispatchInChromium = (dom: JSDOM, event: Event) => {
	dom.window.dispatchEvent(event);
	Object.defineProperty(event, "eventPhase", { value: 2 });
};
const unload = (dom: JSDOM) => {
	dispatchInChromium(dom, new dom.window.Event("beforeunload"));
	dispatchInChromium(dom, new dom.window.PageTransitionEvent("pagehide"));
};
const keepAttempt = [["set", "cmi.exit", "suspend"], ["commit"]];
const writes = (calls: string[][]) => calls.filter(([name]) => name === "set" || name === "commit");

describe("SCORM 2004 view-only launch", () => {
	it.each([
		["a Moodle review with fresh data", reviewLaunch],
		["review mode alone", { "cmi.mode": "review" }],
		["a preview", { "cmi.mode": "browse" }],
		["a launch without credit", { "cmi.mode": "normal", "cmi.credit": "no-credit" }],
		[
			"a normal launch of a completed attempt",
			{ ...normalLaunch, "cmi.completion_status": "completed" },
		],
	])("keeps %s usable across pages and sends nothing", (_name, values) => {
		const lms = launch("scorm2004", { values, course: completeOnFirstPage });
		const first = lms.page();
		answer(first.dom, "check");
		first.dom.window.document.dispatchEvent(
			new first.dom.window.CustomEvent("praxity:assessment-group-complete", {
				detail: { groupId: "group", score: 100, passed: true, correct: true },
			}),
		);
		first.state.set("check", "first answer");
		expect(first.state.getSaveResult?.("check")).toEqual({
			status: "saved",
			destination: "memory",
		});
		expect(first.runtime.commit()).toBe(true);
		unload(first.dom);

		unload(lms.page("glossary", "two").dom);
		const second = lms.page("content", "two");
		expect(second.state.get("check")).toBe("first answer");
		expect(second.runtime.getVisitedPages()).toEqual(["one", "two"]);
		expect(second.runtime.getInteractions().map(({ id }) => id)).toEqual(["check", "group"]);
		second.state.set("check", "second answer");
		answer(second.dom, "check");
		expect(second.state.get("check")).toBe("second answer");
		expect(second.runtime.getCompletion()).toBe("unknown");
		expect(navigatePageAction("__end_lesson__", actionConfig)).toBe(true);
		unload(second.dom);

		expect(writes(lms.calls)).toEqual([]);
		expect(lms.values).toEqual(values);
		expect(lms.calls.filter(([name]) => name === "initialize")).toHaveLength(1);
		expect(lms.calls.filter(([name]) => name === "terminate")).toHaveLength(1);
	});

	it("shows suspended data supplied with a completed attempt without writing it back", () => {
		const suspended = JSON.stringify({ visitedPages: ["two"], blockState: { check: "saved" } });
		const lms = launch("scorm2004", {
			values: {
				...normalLaunch,
				"cmi.completion_status": "completed",
				"cmi.suspend_data": suspended,
			},
		});
		const { state, runtime } = lms.page();
		expect(state.get("check")).toBe("saved");
		expect(runtime.getVisitedPages()).toEqual(["two", "one"]);
		expect(lms.values["cmi.suspend_data"]).toBe(suspended);
		expect(writes(lms.calls)).toEqual([]);
	});

	it("accepts practice when the supplied data cannot be read", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const lms = launch("scorm2004", {
			values: { ...reviewLaunch, "cmi.suspend_data": '{"blockState":' },
		});
		lms.page().state.set("check", "practice");
		const { state } = lms.page("content", "two");
		expect(state.get("check")).toBe("practice");
		expect(state.getSaveResult?.("check")).toEqual({ status: "saved", destination: "memory" });
		expect(lms.values["cmi.suspend_data"]).toBe('{"blockState":');
		expect(writes(lms.calls)).toEqual([]);
		warn.mockRestore();
	});

	it("keeps saving answers, time and exit after a normal launch completes", () => {
		const lms = launch("scorm2004", { values: normalLaunch, course: completeOnFirstPage });
		const first = lms.page();
		first.runtime.commit();
		unload(first.dom);
		expect(lms.values["cmi.completion_status"]).toBe("completed");

		const second = lms.page("content", "two");
		const before = lms.calls.length;
		second.state.set("check", "later answer");
		answer(second.dom, "check");
		unload(second.dom);
		const later = lms.calls.slice(before).filter(([name]) => name === "set");
		expect(JSON.parse(lms.values["cmi.suspend_data"])).toMatchObject({
			blockState: { check: "later answer" },
			interactions: [{ id: "check" }],
		});
		expect(later.map(([, key]) => key)).toEqual(
			expect.arrayContaining(["cmi.interactions.0.id", "cmi.session_time", "cmi.exit"]),
		);
		expect(second.dom.window.document.querySelector("[data-course-review-notice]")).toBeNull();
	});

	it("records a new attempt on an API object that served a review", () => {
		const lms = launch("scorm2004", { values: reviewLaunch });
		const review = lms.page();
		review.state.set("check", "practice");
		unload(review.dom);
		lms.endLaunch();
		resetScormSessions(review.dom.window as unknown as WindowLike);
		Object.assign(lms.values, normalLaunch);

		const attempt = lms.page();
		expect(attempt.state.get("check")).toBeUndefined();
		attempt.state.set("check", "recorded");
		attempt.runtime.commit();
		expect(lms.values["cmi.completion_status"]).toBe("incomplete");
		expect(JSON.parse(lms.values["cmi.suspend_data"]).blockState).toEqual({ check: "recorded" });
	});

	it.each([
		["a pass mark", { passMark: 80, scoredAssessmentIds: ["check"] }],
		["the legacy quiz rule", { completionMethod: "quiz" }],
	])(
		"asks only to keep the attempt when a review of a course with %s has no saved data",
		(_name, course) => {
			const lms = launch("scorm2004", { values: reviewLaunch, course });
			const { dom, runtime } = lms.page();
			answer(dom, "check", { correct: false, score: 0 });
			runtime.commit();
			expect(writes(lms.calls)).toEqual(keepAttempt);
		},
	);

	it.each([
		["a scored answer still due", undefined],
		["a failed answer with a try left", { attemptsUsed: 1, maxAttempts: 2 }],
		["a failed answer with no try left", { attemptsUsed: 1, maxAttempts: 1 }],
	])("keeps recording a course with a pass mark after %s", (_name, failure) => {
		const course = { passMark: 80, scoredAssessmentIds: ["check"] };
		const first = launch("scorm2004", { values: normalLaunch, course });
		const start = first.page();
		if (failure) {
			start.state.set("check", "wrong");
			answer(start.dom, "check", { correct: false, score: 0, ...failure });
		}
		unload(start.dom);
		unload(first.page("content", "two").dom);
		const retryable = failure?.maxAttempts === 2;
		expect(first.values).toMatchObject({
			"cmi.completion_status": retryable ? "incomplete" : "completed",
			"cmi.success_status": failure ? "failed" : "unknown",
			"cmi.exit": "suspend",
		});

		const again = launch("scorm2004", {
			values: {
				...first.values,
				"cmi.entry": "resume",
				"cmi.mode": retryable ? "normal" : "review",
				"cmi.credit": retryable ? "credit" : "no-credit",
			},
			course,
		});
		const { dom, state } = again.page("content", "two");
		expect(state.get("check")).toBe(failure && "wrong");
		expect(dom.window.document.querySelector("[data-course-review-notice]")).toBeNull();
		if (failure?.maxAttempts === 1) {
			unload(dom);
			expect(again.values).toMatchObject({
				"cmi.completion_status": "completed",
				"cmi.success_status": "failed",
				"cmi.score.raw": "0",
			});
			return;
		}
		answer(dom, "check", { attemptsUsed: 2, maxAttempts: 2 });
		unload(dom);
		expect(again.values).toMatchObject({
			"cmi.completion_status": "completed",
			"cmi.success_status": "passed",
			"cmi.score.raw": "100",
			"cmi.exit": "suspend",
		});
	});

	it("leaves device records alone in review and clears them for a new attempt", () => {
		const course = { blockStatePolicy: { reflection: "device" } };
		const progressKey = pageProgressStorageKey(JSON.stringify(["finish", "learner"]));
		const recorded = launch("scorm2004", { values: normalLaunch, course });
		recorded.page().state.set("reflection", "private answer");
		recorded.storage.setItem(progressKey, '{"one":{"seconds":40,"end":true,"done":true}}');
		const saved = { ...recorded.storage };
		expect(JSON.stringify(saved)).toContain("private answer");

		const reopen = (values: Record<string, string>) => {
			const lms = launch("scorm2004", { values, course });
			for (const [key, value] of Object.entries(saved)) lms.storage.setItem(key, value);
			return lms;
		};
		const review = reopen(reviewLaunch);
		review.page().state.set("reflection", "practice");
		const next = review.page("content", "two");
		expect(next.state.get("reflection")).toBe("practice");
		expect(next.state.getSaveResult?.("reflection")).toEqual({
			status: "saved",
			destination: "memory",
		});
		expect({ ...review.storage }).toEqual(saved);
		expect(writes(review.calls)).toEqual([]);

		const resumed = reopen({
			...normalLaunch,
			"cmi.entry": "resume",
			"cmi.completion_status": "completed",
			"cmi.suspend_data": recorded.values["cmi.suspend_data"],
		});
		const reopened = resumed.page();
		expect(reopened.state.get("reflection")).toBe("private answer");
		reopened.state.set("reflection", "practice");
		expect({ ...resumed.storage }).toEqual(saved);

		const fresh = reopen(normalLaunch);
		fresh.page();
		expect(fresh.storage.getItem(progressKey)).toBeNull();
		expect(JSON.stringify({ ...fresh.storage })).not.toContain("private answer");
	});

	describe("a passed course with a pass mark", () => {
		const course = {
			passMark: 80,
			scoredAssessmentIds: ["check"],
			blockStatePolicy: { check: "lms", reflection: "device" },
		};
		const finish = () => {
			const lms = launch("scorm2004", { values: normalLaunch, course });
			const first = lms.page();
			first.state.set("check", "right");
			first.state.set("reflection", "private answer");
			answer(first.dom, "check");
			unload(first.dom);
			unload(lms.page("content", "two").dom);
			expect(lms.values).toMatchObject({
				"cmi.completion_status": "completed",
				"cmi.success_status": "passed",
			});
			return lms;
		};
		const reopen = (finished: ReturnType<typeof launch>, mode: string) => {
			const kept = finished.values["cmi.exit"] === "suspend" ? finished.values : {};
			const lms = launch("scorm2004", {
				values: {
					...reviewLaunch,
					...kept,
					"cmi.mode": mode,
					"cmi.credit": "no-credit",
					"cmi.entry": "cmi.exit" in kept ? "resume" : "ab-initio",
				},
				course,
			});
			for (const [key, value] of Object.entries({ ...finished.storage }))
				lms.storage.setItem(key, value);
			return lms;
		};

		it.each(["review", "browse"])("shows the learner's answers in a %s launch", (mode) => {
			const { state } = reopen(finish(), mode).page();
			expect(state.get("check")).toBe("right");
			expect(state.get("reflection")).toBe("private answer");
		});

		it.each([
			["only a request to keep the attempt", "review", keepAttempt],
			["nothing", "browse", []],
		])("sends the LMS %s in a %s launch", (_name, mode, expected) => {
			const lms = reopen(finish(), mode);
			const { dom } = lms.page();
			answer(dom, "check", { correct: false, score: 0 });
			unload(dom);
			unload(lms.page("content", "two").dom);
			expect(writes(lms.calls)).toEqual(expected);
		});

		describe("left incomplete without its answers", () => {
			const reopened = () =>
				launch("scorm2004", {
					values: {
						...normalLaunch,
						"cmi.entry": "resume",
						"cmi.completion_status": "incomplete",
						"cmi.success_status": "passed",
						"cmi.score.raw": "100",
						"cmi.suspend_data": '{"visitedPages":["one"]}',
					},
					course,
				});
			const status = (lms: ReturnType<typeof launch>) => [
				lms.values["cmi.completion_status"],
				lms.values["cmi.success_status"],
				lms.values["cmi.score.raw"],
			];

			it("keeps its pass and score, and completes on the last page", () => {
				const lms = reopened();
				const { dom } = lms.page();
				unload(dom);
				expect(status(lms)).toEqual(["incomplete", "passed", "100"]);
				expect(dom.window.document.querySelector("[data-course-review-notice]")).toBeNull();
				unload(lms.page("content", "two").dom);
				expect(status(lms)).toEqual(["completed", "passed", "100"]);
			});

			it("records a new scored answer", () => {
				const lms = reopened();
				const { dom } = lms.page();
				answer(dom, "check", { correct: false, score: 0, attemptsUsed: 1, maxAttempts: 1 });
				unload(dom);
				expect(status(lms)).toEqual(["incomplete", "failed", "0"]);
			});
		});

		it.each(["review", "browse"])("keeps private answers on the device in a %s launch", (mode) => {
			const lms = reopen(finish(), mode);
			lms.page();
			expect(JSON.stringify({ ...lms.storage })).toContain("private answer");
		});
	});

	it("never reports a shortened response as sent to the LMS", () => {
		const truncated = (values: Record<string, string>) => {
			const { dom } = launch("scorm2004", {
				values,
				course: { blockStatePolicy: { check: "lms" } },
			}).page();
			const notice = vi.fn();
			dom.window.document.addEventListener("praxity:assessment-response-truncated", notice);
			answer(dom, "check", { responseText: "x".repeat(5000), assessmentType: "textResponse" });
			return notice.mock.calls.length;
		};
		expect(truncated(normalLaunch)).toBe(1);
		expect(truncated(reviewLaunch)).toBe(0);
	});

	it.each([
		["en", "You're reviewing this course. Your answers aren't being recorded."],
		["fr-CA", "Vous revoyez ce cours. Vos réponses ne sont pas enregistrées."],
	])("shows one review notice before the content in %s", async (lang, text) => {
		const { dom } = launch("scorm2004", { values: reviewLaunch, lang }).page();
		const notices = () =>
			dom.window.document.querySelectorAll<HTMLElement>("[data-course-review-notice]");
		expect(notices()).toHaveLength(1);
		await vi.waitFor(() => expect(notices()[0].textContent).toBe(text));
		expect(notices()[0].getAttribute("role")).toBe("status");
		expect(notices()[0].nextElementSibling?.tagName).toBe("H1");
	});
});

describe.each(["scorm12", "scorm2004"] as const)("%s course replaced by its author", (format) => {
	const statusKey = format === "scorm12" ? "cmi.core.lesson_status" : "cmi.completion_status";
	const ids = (letters: string) => [...letters];
	const visit = (
		values: Record<string, string>,
		pages: string[],
		pageId: string,
		course: Record<string, unknown> = {},
		act: (dom: JSDOM) => void = () => {},
	) => {
		const slugs = pages.map((id) => `${id}-title`);
		const lms = launch(format, {
			values,
			course: {
				pageId,
				currentPage: pages.indexOf(pageId) + 1,
				totalPages: pages.length,
				currentSlug: `${pageId}-title`,
				availableSlugs: slugs,
				pageIdMap: Object.fromEntries(pages.map((id, index) => [id, slugs[index]])),
				...course,
			},
		});
		const { dom } = lms.page();
		act(dom);
		unload(dom);
		return lms.values;
	};
	const visitAll = (
		values: Record<string, string>,
		pages: string[],
		opened: string[],
		course: Record<string, unknown> = {},
	) => opened.reduce((saved, id) => visit(saved, pages, id, course), values);
	const otherStatusWrites = (values: Record<string, string>, pages: string[], course = {}) => {
		const lms = launch(format, {
			values,
			course: {
				pageId: pages[0],
				totalPages: pages.length,
				currentSlug: pages[0],
				availableSlugs: pages,
				pageIdMap: Object.fromEntries(pages.map((id) => [id, id])),
				...course,
			},
		});
		unload(lms.page().dom);
		return lms.calls.filter(
			([name, key, value]) => name === "set" && key === statusKey && value !== values[statusKey],
		);
	};

	it.each([
		["pages were removed", "abcdefghij", "abcdef", "efghij", "ghij"],
		["pages were swapped for new ones", "abcdefghij", "abcdefghi", "cdefghijkl", "jkl"],
		["one opened page was removed", "abcd", "abc", "bcd", "d"],
	])("completes only after every current page opens when %s", (_name, old, seen, now, left) => {
		let values = visitAll({}, ids(old), ids(seen));
		values = visit(values, ids(now), now[0]);
		for (const id of left) {
			expect(values[statusKey]).toBe("incomplete");
			values = visit(values, ids(now), id);
		}
		expect(values[statusKey]).toBe("completed");
	});

	it("applies a percentage rule to current pages only", () => {
		const course = { completionMethod: "percentage", completionThreshold: 75 };
		let values = visitAll({}, ids("abcd"), ids("ab"), course);
		values = visit(values, ids("cdef"), "c", course);
		values = visit(values, ids("cdef"), "d", course);
		expect(values[statusKey]).toBe("incomplete");
		values = visit(values, ids("cdef"), "e", course);
		expect(values[statusKey]).toBe("completed");
	});

	it("still counts moved and renamed pages, and visits saved under a page's file name", () => {
		const course = {
			availableSlugs: ["new-name", "b-title", "c-title"],
			pageIdMap: { c: "c-title", a: "new-name", b: "b-title" },
		};
		const values = visitAll({}, ids("abc"), ids("a"));
		const saved = JSON.parse(values["cmi.suspend_data"]);
		saved.visitedPages.push("b-title");
		values["cmi.suspend_data"] = JSON.stringify(saved);
		expect(visit(values, ids("cab"), "c", course)[statusKey]).toBe("completed");
	});

	it("leaves a completed status alone when new pages arrive", () => {
		const values = visitAll({}, ids("abc"), ids("abc"));
		expect(values[statusKey]).toBe("completed");
		expect(otherStatusWrites(values, ids("cde"))).toEqual([]);
		expect(
			otherStatusWrites(values, ids("cde"), {
				completionMethod: "percentage",
				completionThreshold: 80,
			}),
		).toEqual([]);
	});

	it("completes again after a wrong then a right answer to a required question", () => {
		const course = { requiredAssessmentIds: ["check"] };
		const values = visit(
			visitAll({}, ids("abc"), ids("bc"), course),
			ids("abc"),
			"a",
			course,
			(dom) => answer(dom, "check"),
		);
		expect(values[statusKey]).toBe("completed");
		const wrong = { correct: false, score: 0, attemptsUsed: 1, maxAttempts: 3 };
		const failed = visit(values, ids("acd"), "a", course, (dom) => answer(dom, "check", wrong));
		expect(failed[statusKey]).toBe(format === "scorm12" ? "incomplete" : "completed");
		const retried = visit(values, ids("acd"), "a", course, (dom) => {
			answer(dom, "check", wrong);
			answer(dom, "check", { attemptsUsed: 2, maxAttempts: 3 });
		});
		expect(retried[statusKey]).toBe("completed");
	});

	it("keeps a finished course with a pass mark finished, including after a retry", () => {
		const course = {
			passMark: 80,
			scoredAssessmentIds: ["check"],
			requiredAssessmentIds: ["check"],
		};
		const finished = format === "scorm12" ? "passed" : "completed";
		const values = visit(
			visitAll({}, ids("abc"), ids("ab"), course),
			ids("abc"),
			"c",
			course,
			(dom) => answer(dom, "check"),
		);
		expect(values[statusKey]).toBe(finished);
		for (const now of ["cde", "abcde"])
			expect(otherStatusWrites(values, ids(now), course)).toEqual([]);

		const retried = visit(values, ids("cde"), "c", course, (dom) => {
			answer(dom, "check", { correct: false, score: 0, attemptsUsed: 1, maxAttempts: 3 });
			answer(dom, "check", { attemptsUsed: 2, maxAttempts: 3 });
		});
		expect(retried[statusKey]).toBe(finished);
	});
});
