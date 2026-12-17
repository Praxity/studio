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
	const storage = new JSDOM("", { url: "https://course.example/" });
	documents.push(storage);
	let lastError = "0";
	let commitSucceeds = true;
	const record = (name: string, ...args: string[]) => {
		calls.push([name, ...args]);
		return "true";
	};
	const get = (key: string) => {
		record("get", key);
		if (lastError !== "0") return "";
		return values[key] ?? "";
	};
	const set = (key: string, value: string) => {
		record("set", key, value);
		values[key] = value;
		return "true";
	};
	const commit = () => {
		record("commit");
		return String(commitSucceeds);
	};
	const api =
		format === "scorm12"
			? {
					LMSInitialize: () => record("initialize"),
					LMSFinish: () => record("terminate"),
					LMSGetValue: get,
					LMSSetValue: set,
					LMSCommit: commit,
					LMSGetLastError: () => "0",
					LMSGetErrorString: () => "",
					LMSGetDiagnostic: () => "",
				}
			: {
					Initialize: () => {
						lastError = "0";
						return record("initialize");
					},
					Terminate: () => record("terminate"),
					GetValue: get,
					SetValue: set,
					Commit: commit,
					GetLastError: () => lastError,
					GetErrorString: () => "",
					GetDiagnostic: () => "",
				};
	const lms = { [format === "scorm12" ? "API" : "API_1484_11"]: api };
	const page = (role = "content", slug = "one") => {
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
		const started = format === "scorm12" ? initializeScorm12Host() : initializeScorm2004Host();
		const runtime = (dom.window as unknown as { __praxityRuntime: SCORMRuntime }).__praxityRuntime;
		const state = (dom.window as unknown as { __praxityBlockState: LearnerBlockStateRuntime })
			.__praxityBlockState;
		return { dom, runtime, started, state };
	};
	return {
		calls,
		values,
		page,
		storage: storage.window.localStorage,
		endLaunch: () => {
			lastError = "122";
		},
		failCommit: () => {
			commitSucceeds = false;
		},
		allowCommit: () => {
			commitSucceeds = true;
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
		const { calls, values, page } = launch("scorm2004");
		const content = page();
		content.runtime.setCompletion("completed");
		content.runtime.setSuccess?.(status);
		const utility = page("resources");
		utility.dom.window.dispatchEvent(new utility.dom.window.Event("beforeunload"));
		expect(values["cmi.exit"]).toBe(status === "passed" ? "normal" : "suspend");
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
const unload = (dom: JSDOM) => {
	dom.window.dispatchEvent(new dom.window.Event("beforeunload"));
	dom.window.dispatchEvent(new dom.window.PageTransitionEvent("pagehide"));
};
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
		["a pass mark", { passMark: 80, scoredAssessmentIds: ["check"] }, "incomplete"],
		["the legacy quiz rule", { completionMethod: "quiz" }, "completed"],
	])("leaves a course with %s recording in review", (_name, course, completion) => {
		const lms = launch("scorm2004", { values: reviewLaunch, course });
		const { dom, runtime } = lms.page();
		answer(dom, "check");
		runtime.commit();
		expect(lms.values).toMatchObject({
			"cmi.completion_status": completion,
			"cmi.success_status": "passed",
			"cmi.score.raw": "100",
			"cmi.location": "index.html?praxity-page=one",
		});
		expect(lms.calls.some(([name]) => name === "commit")).toBe(true);
		expect(dom.window.document.querySelector("[data-course-review-notice]")).toBeNull();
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
