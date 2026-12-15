// @vitest-environment jsdom
import { readLesson } from "@praxity/grammar";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type CourseConfig, generateHtmlPage } from "../src/html-gen";
import { declaredCourseActivityId } from "../src/scorm/activity-id";
import type { XapiStatement } from "../src/scorm/api/xapi";
import { xapiChoiceExample } from "../src/scorm/xapi-choice-example";
import { initializeXapiHost } from "../template/src/hosts/xapi";
import { compilerIslandAssets } from "./fixtures/page-compiler";

vi.mock("@praxity/shared-blocks/self-check-consumers", async (original) => ({
	...(await original<typeof import("@praxity/shared-blocks/self-check-consumers")>()),
	shouldAttachIslandAutomatically: () => false,
}));

const actor = { name: "Example learner", mbox: "mailto:learner@example.invalid" };
const courseId = "a1b2c3d4-0000-4000-8000-000000000001";
let detach: (() => void) | undefined;
const nativeAdd = document.addEventListener.bind(document);
const nativeRemove = document.removeEventListener.bind(document);
let listeners: Array<Parameters<Document["addEventListener"]>> = [];

beforeEach(() => {
	vi.spyOn(document, "addEventListener").mockImplementation((...args) => {
		listeners.push(args);
		nativeAdd(...args);
	});
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal("matchMedia", () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
	Object.defineProperty(document, "readyState", { configurable: true, value: "complete" });
	Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
		configurable: true,
		value() {},
	});
});

afterEach(async () => {
	if (detach) await act(() => detach?.());
	detach = undefined;
	for (const [name, listener, options] of listeners) nativeRemove(name, listener, options);
	listeners = [];
	for (const key of [
		"__praxityHostStarted",
		"__praxityBlockState",
		"__praxityRuntime",
		"__praxityTracker",
		"__praxityFinishCourse",
	])
		delete (window as unknown as Record<string, unknown>)[key];
	localStorage.clear();
	sessionStorage.clear();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function lesson(source: string) {
	let id = 0;
	const read = readLesson(source, {
		ids: () => `00000000-0000-4000-8000-${String(++id).padStart(12, "0")}`,
	});
	const block = read.pages[0].blocks.find((candidate) => candidate.type === "assessment");
	if (!block) throw new Error("Missing question");
	return { read, blockId: block.id };
}

async function production(source: string, locale: string, choose: string) {
	const { read, blockId } = lesson(source);
	const page = read.pages[0];
	const html = generateHtmlPage({
		config: {
			id: courseId,
			title: "Example course",
			sourceLocale: locale,
			pages: read.pages,
			totalPages: 1,
		} as CourseConfig,
		page,
		index: 0,
		currentSlug: "practice",
		slugMap: new Map([[page.id, "practice"]]),
		slugList: [{ pageId: page.id, title: "Practice", slug: "practice" }],
		islandAssets: compilerIslandAssets,
	});
	document.documentElement.innerHTML = new DOMParser().parseFromString(
		html,
		"text/html",
	).documentElement.innerHTML;
	const deployment = document.createElement("script");
	deployment.id = "praxity-deployment-config";
	deployment.type = "application/json";
	deployment.textContent = JSON.stringify({
		format: "xapi",
		courseActivityId: declaredCourseActivityId(courseId),
		xapiConfig: {
			endpoint: "https://lrs.example.invalid/statements",
			auth: "Basic ZXhhbXBsZQ==",
			actorMode: "manual",
			actor,
		},
	});
	document.body.append(deployment);
	const sent: XapiStatement[] = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (_url: string, init: RequestInit) => {
			sent.push(JSON.parse(String(init.body)));
			return new Response(null, { status: 200 });
		}),
	);
	expect(initializeXapiHost()).toBe(true);
	vi.resetModules();
	const { attachIsland } = await import("../template/src/islands/island-assessment");
	await act(async () => {
		detach = attachIsland();
	});
	const option = [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find(
		(input) => input.closest("label")?.textContent?.includes(choose),
	);
	expect(option, choose).toBeTruthy();
	await act(async () => option?.click());
	const submit = document.querySelector<HTMLButtonElement>("[data-assessment-submit]");
	expect(submit).toBeTruthy();
	await act(async () => submit?.click());
	const answered = sent.filter((statement) => statement.verb.id.endsWith("/answered"));
	expect(answered).toHaveLength(1);
	return { read, blockId, statement: answered[0] };
}

const graded =
	"# Practice\n\n::: choice Which action comes *first*? {scored}\n(x) Stop and check\n( ) Keep going\n:::\n";
const poll = "# Practice\n\n::: choice Which shift suits you?\n( ) Morning\n( ) Evening\n:::\n";
const footnote =
	"# Practice\n\n::: choice Which task comes first?\n(x) Stop @footer{Check the sign.}\n( ) Keep going\n:::\n";
const ungraded =
	"# Practice\n\n::: choice Which action comes first?\n(x) Stop and check\n( ) Keep going\n:::\n";
const french =
	"---\nlang: fr\n---\n# Pratique\n\n::: choice Que faire en premier ?\n(x) Arrêter et vérifier\n( ) Continuer\n:::\n";

it.each([
	["a correct scored answer", graded, "en", "Stop and check", 1, "correct"],
	["an incorrect scored answer", graded, "en", "Keep going", 2, "incorrect"],
	["a poll without a correct option", poll, "en", "Evening", 2, "no-correct-answer"],
	["an option with a footnote", footnote, "en", "Stop", 1, "correct"],
	["an unscored I don't know answer", ungraded, "en", "I don't know", "dont-know", "dont-know"],
	["a French I don't know answer", french, "fr", "Je ne sais pas", "dont-know", "dont-know"],
	["a French correct answer", french, "fr", "Arrêter et vérifier", 1, "correct"],
] as const)(
	"the example statement for %s equals the statement the published course sends",
	async (_name, source, locale, choose, option, result) => {
		const recorded = await production(source, locale, choose);
		const example = xapiChoiceExample({
			pages: recorded.read.pages,
			blockId: recorded.blockId,
			locale,
			courseId,
			option,
			actor,
			statementId: recorded.statement.id,
			timestamp: recorded.statement.timestamp,
		});
		expect(example).toMatchObject({ status: "example", option, result });
		if (example.status !== "example") throw new Error(example.status);
		expect(example.statement).toEqual(recorded.statement);
	},
);

it("treats a private choice as device-only before choosing an answer", () => {
	const { read, blockId } = lesson(
		"# Practice\n\n::: choice Which action comes first? {private scored=false required=false}\n(x) Stop and check\n( ) Keep going\n:::\n",
	);
	for (const option of [undefined, 1, 9, "dont-know"] as const)
		expect(
			xapiChoiceExample({
				pages: read.pages,
				blockId,
				locale: "en",
				courseId,
				option,
				actor,
				statementId: "unused",
				timestamp: "unused",
			}),
		).toEqual({ status: "private" });
});

it.each([
	["a multiple-answer choice", "::: choice Pick two\n[x] A\n[x] B\n[ ] C\n:::\n"],
	["a group member", "::: group Check\n::: choice Inside\n(x) Yes\n( ) No\n:::\n:::\n"],
	["a free response", "::: free-response Explain\n:::\n"],
])("refuses %s", (_name, body) => {
	const { read, blockId } = lesson(`# Practice\n\n${body}`);
	expect(
		xapiChoiceExample({
			pages: read.pages,
			blockId,
			locale: "en",
			courseId,
			actor,
			statementId: "unused",
			timestamp: "unused",
		}),
	).toEqual({ status: "unsupported" });
});

it("reports a missing simulated option instead of guessing", () => {
	const { read, blockId } = lesson(graded);
	const example = (option: number | "dont-know") =>
		xapiChoiceExample({
			pages: read.pages,
			blockId,
			locale: "en",
			courseId,
			option,
			actor,
			statementId: "unused",
			timestamp: "unused",
		});
	expect(example(3)).toEqual({ status: "missing-option", optionCount: 2, dontKnow: false });
	expect(example("dont-know")).toEqual({
		status: "missing-option",
		optionCount: 2,
		dontKnow: false,
	});
});
