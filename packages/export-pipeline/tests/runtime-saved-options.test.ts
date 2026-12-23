// @vitest-environment jsdom
import { readLesson } from "@praxity/grammar";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { type CourseConfig, generateHtmlPage, prepareHtmlCourse } from "../src/html-gen";
import { runtimeCourse } from "../src/runtime-course";
import type { SCORMRuntime } from "../src/scorm/types";
import { compilerIslandAssets } from "./fixtures/page-compiler";

vi.mock("@praxity/shared-blocks/self-check-consumers", async (original) => ({
	...(await original<typeof import("@praxity/shared-blocks/self-check-consumers")>()),
	shouldAttachIslandAutomatically: () => false,
}));

it("saves and sends the option IDs that course.json lists when a learner answers on a runtime page", async () => {
	Object.defineProperty(window, "matchMedia", {
		configurable: true,
		value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
	});
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const fetch = vi.fn(
		async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }),
	);
	vi.stubGlobal("fetch", fetch);
	let next = 0;
	const read = readLesson(
		"# Practice\n::: choice Which come first?\n[x] Power off\n[ ] Lights on\n[x] Tag attached\n:::\n::: choice Which tool? {dontKnow}\n(x) Wrench\n( ) Hammer\n:::\n::: choice Private one {private}\n(x) Mine\n( ) Yours\n:::\n",
		{ ids: () => `id-${++next}` },
	);
	const pages = read.pages.map((page) => ({ ...page, lessonId: "lesson" }));
	const config = {
		id: "course",
		title: "Practice",
		sourceLocale: "en",
		pages,
		totalPages: 1,
	} as CourseConfig;
	const [page] = pages;
	const html = generateHtmlPage({
		config,
		page,
		index: 0,
		currentSlug: "practice",
		slugMap: new Map([[page.id, "practice"]]),
		slugList: [{ pageId: page.id, title: "Practice", slug: "practice" }],
		islandAssets: compilerIslandAssets,
	}).replace(
		"<!--praxity-deployment-head-->",
		'<meta name="praxity-learner" content="robin" data-signed-in-for="1000"><script id="praxity-deployment-config" type="application/json">{"format":"runtime","version":"version-1"}</script>',
	);
	document.documentElement.innerHTML = new DOMParser().parseFromString(
		html,
		"text/html",
	).documentElement.innerHTML;
	await import("../template/src/hosts/runtime");
	const runtime = window.__praxityRuntime as SCORMRuntime;
	expect(runtime).toBeDefined();
	const { attachIsland } = await import("../template/src/islands/island-assessment");
	let cleanup = () => {};
	await act(async () => {
		cleanup = attachIsland();
	});
	const { choiceFacts, config: prepared } = prepareHtmlCourse(config);
	const [question, single] = runtimeCourse(config, "version", {
		pages: prepared.pages,
		choiceFacts,
	}).lessons[0].questions;
	const root = document.getElementById(`block-${question.id}`);
	const input = (label: string) =>
		[...(root?.querySelectorAll("label") ?? [])].find((node) => node.textContent?.includes(label));
	for (const label of ["Power off", "Lights on"])
		await act(async () => (input(label) as HTMLElement).click());
	const check = [...(root?.querySelectorAll("button") ?? [])].find(
		(node) => node.textContent === "Check",
	);
	await act(async () => check?.click());
	const saved = runtime.getBlockState?.(question.id) as { answer: string[] };
	expect(question.options.map(({ label }) => label)).toEqual([
		"Power off",
		"Lights on",
		"Tag attached",
	]);
	expect([...saved.answer].sort()).toEqual(
		question.options
			.slice(0, 2)
			.map(({ id }) => id)
			.sort(),
	);
	expect(runtime.getBookmark()).toBe(page.id);
	expect(fetch).toHaveBeenCalledTimes(1);
	const [url, init] = fetch.mock.calls[0];
	expect([url, init.method, init.keepalive]).toEqual(["/api/course-events", "POST", true]);
	expect(JSON.parse(init.body as string)).toEqual({
		attemptId: expect.stringMatching(/^[0-9a-f-]{36}$/u),
		kind: "choice-attempt",
		contentVersion: "version-1",
		questionId: question.id,
		selectedOptionIds: [...saved.answer].sort(),
		response: "selected",
		try: 1,
		age: expect.any(Number),
	});
	const press = async (root: Element | null | undefined, label: string) => {
		const option = [...(root?.querySelectorAll("label") ?? [])].find((node) =>
			node.textContent?.includes(label),
		);
		await act(async () => (option as HTMLElement).click());
		const button = [...(root?.querySelectorAll("button") ?? [])].find(
			(node) => node.textContent === "Check",
		);
		await act(async () => (button as HTMLElement).click());
	};
	await press(document.getElementById(`block-${single.id}`), "I don't know");
	expect(JSON.parse(fetch.mock.calls[1][1].body as string)).toMatchObject({
		questionId: single.id,
		selectedOptionIds: [],
		response: "dont-know",
	});
	const own = page.blocks[3];
	await press(document.getElementById(`block-${own.id}`), "Mine");
	expect(document.getElementById(`block-${own.id}`)?.textContent).toContain("Answer checked.");
	expect(fetch).toHaveBeenCalledTimes(2);
	await act(async () => cleanup());
});
