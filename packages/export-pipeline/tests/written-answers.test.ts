import {
	dispatchSelfCheckEvent,
	selfCheckEpochTicket,
} from "@praxity/shared-blocks/self-check-consumers";
import {
	editSelfCheckDraft,
	resetSelfCheckState,
	restoreSelfCheckState,
	selfCheckContentRevision,
	submitSelfCheck,
} from "@praxity/shared-blocks/self-check-state";
import { createWriteDistractorsRules } from "@praxity/shared-blocks/write-distractors-content";
import { createWriteDistractorsSession } from "@praxity/shared-blocks/write-distractors-session";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { attachWriteDistractors } from "../src/patterns/write-distractors/enhance";
import { renderWriteDistractors } from "../src/patterns/write-distractors/render";
import { installDistractorReveal } from "../src/patterns/write-distractors/reveal";
import { LocalStorageRuntime } from "../src/scorm/local-storage-runtime";
import type { CourseHostConfig } from "../template/src/hosts/course-host";
import { createPrivateBlockStateRuntime } from "../template/src/hosts/private-block-state";
import { sendRuntimeAnswers } from "../template/src/hosts/runtime-answers";
import { installSelfCheckControls } from "../template/src/self-check-controls";
import { selfCheckDocument } from "../template/src/self-check-document";
import { disposeSelfCheckDocument, selfCheckRuntime } from "../template/src/self-check-runtime";

const { loadBrowserModule } = vi.hoisted(() => ({ loadBrowserModule: vi.fn() }));
vi.mock("../template/src/island-loader", () => ({ loadBrowserModule }));
vi.mock("@praxity/shared-blocks/motion", () => ({ installEntranceMotionGlobal: vi.fn() }));

const wdRevision = `sha256:${"a".repeat(64)}`;
const content = {
	task: "Explain.",
	model: "A reason.",
	parts: [{ id: "reason", label: "Reason", missed: "Add a reason.", evidence: null }],
};
const scRevision = selfCheckContentRevision(content);
const doms: JSDOM[] = [];
let reply: number;
beforeEach(() => {
	vi.useFakeTimers();
	reply = 204;
});
afterEach(() => {
	for (const dom of doms.splice(0)) {
		disposeSelfCheckDocument(dom.window.document);
		dom.window.close();
	}
	vi.unstubAllGlobals();
	vi.useRealTimers();
});
const settle = () => vi.advanceTimersByTimeAsync(0);

async function openPage(
	lang: "en" | "fr",
	served = true,
	signedInFor = 3_600_000,
	isCurrent = () => true,
) {
	const dom = new JSDOM(
		`<html lang="${lang}"><head>${served ? '<meta name="praxity-learner" content="robin">' : ""}</head><body><div data-self-check data-self-check-id="reason" data-self-check-revision="${scRevision}" data-self-check-src="check.json" lang="${lang}"><textarea id="reason-answer"></textarea><p id="help"></p><p data-self-check-error hidden></p></div>${renderWriteDistractors(
			{ question: "Question", count: 1, items: [{ id: "one" }] },
			{
				prefix: "wd",
				lang,
				headingLevel: 2,
				reference: { blockId: "options", path: "wd.js", contentRevision: wdRevision, sha256: "a" },
			},
		)}</body></html>`,
		{ url: "https://course.example/page.html", pretendToBeVisual: true },
	);
	doms.push(dom);
	const win = dom.window as unknown as Window & typeof globalThis;
	const doc = win.document;
	const sent: unknown[] = [];
	const requests: string[] = [];
	const page = {
		courseId: "course",
		strings: {},
		blockStatePolicy: { reason: "device", options: "device" },
	} as unknown as CourseHostConfig;
	const provider = createPrivateBlockStateRuntime(
		new LocalStorageRuntime(win.localStorage, "course"),
		page,
		win,
	);
	Object.assign(win, {
		setTimeout: globalThis.setTimeout,
		clearTimeout: globalThis.clearTimeout,
		fetch: async (url: string, init: RequestInit) => {
			sent.push(JSON.parse(init.body as string));
			requests.push(JSON.stringify([url, init]));
			return new Response(null, { status: reply });
		},
		__praxityBlockState: provider,
		__praxitySelfCheckCore: { implementation: async () => undefined },
	});
	for (const [name, value] of Object.entries({
		window: win,
		document: doc,
		location: win.location,
		Event: win.Event,
		CustomEvent: win.CustomEvent,
		requestAnimationFrame: (effect: () => void) => setTimeout(effect),
		__PRAXITY_SELF_CHECK_BUILD__: "written-answers-test",
		__PRAXITY_SELF_CHECK_SUPPORT__: "self-check-support.js",
		__PRAXITY_DISTRACTORS_DRAFT__: "write-distractors-draft.js",
		__PRAXITY_DISTRACTORS_SUPPORT__: "write-distractors-support.js",
	}))
		vi.stubGlobal(name, value);
	const rules = {
		...createWriteDistractorsRules({
			question: "Question",
			rightAnswer: "Right answer",
			count: 1,
			misconceptions: [{ id: "one", label: "One" }],
			authorOptions: [{ misconception: "one", text: "Wrong option" }],
		}),
		contentRevision: wdRevision,
	};
	const selfCheckSupport = {
		admit: async () => ({
			restore: (value: unknown) => restoreSelfCheckState(content, value),
			edit: (value: unknown, draft: Parameters<typeof editSelfCheckDraft>[2]) =>
				editSelfCheckDraft(content, value, draft),
			submit: (value: unknown) =>
				submitSelfCheck(content, value, { blockId: "reason", language: lang }),
			reset: resetSelfCheckState,
		}),
	};
	loadBrowserModule.mockImplementation(async (url: string) =>
		url.includes("self-check")
			? { selfCheckSupport }
			: url.includes("draft")
				? { createWriteDistractorsSession }
				: { loadWriteDistractorsAsset: async () => rules, installDistractorReveal },
	);
	sendRuntimeAnswers(win, {
		version: "version-1",
		learner: "robin",
		isCurrent,
		signedInUntil: Date.now() + signedInFor,
	});
	const owner = selfCheckDocument(doc, true);
	selfCheckRuntime(doc);
	attachWriteDistractors(doc);
	const lifetime = owner.lifetime();
	if (lifetime) owner.admit(lifetime);
	const runtime = selfCheckRuntime(doc);
	runtime.session.startup("ready");
	await settle();
	const root = doc.querySelector("[data-self-check]") as HTMLElement;
	const controls = installSelfCheckControls(
		root,
		root.querySelector("textarea") as HTMLTextAreaElement,
		doc.getElementById("help") as HTMLElement,
		runtime,
	);
	return {
		win,
		sent,
		requests,
		waiting: () =>
			Object.entries({ ...win.localStorage })
				.filter(([key]) => key.startsWith("praxity-answer:"))
				.map(([, value]) => value as string),
		saved: (blockId: string) => JSON.stringify(provider.get(blockId)),
		signInNotice: () =>
			doc.querySelector<HTMLDialogElement>("dialog[data-sign-in-notice]")?.childElementCount,
		runtime,
		selfCheckNotice() {
			controls.saveStatus();
			return root.querySelector("[data-self-check-mode]")?.textContent;
		},
		distractorsNotice: () => doc.querySelector("[data-distractor-destination]")?.textContent,
		checkDescription() {
			const check = doc.querySelector('[data-distractor-action="check"]');
			return doc.getElementById(check?.getAttribute("aria-describedby") ?? "")?.textContent;
		},
		async selfCheck(answer: string) {
			await runtime.session.dispatch({ type: "edit", blockId: "reason", answer });
			await runtime.session.dispatch({ type: "retry", blockId: "reason" });
			await runtime.session.dispatch({ type: "show-feedback", blockId: "reason" });
			await settle();
		},
		async distractors(answer: string) {
			const box = doc.querySelector<HTMLTextAreaElement>("[data-write-distractors] textarea");
			if (!box) throw new Error("no answer box");
			box.value = answer;
			box.dispatchEvent(new win.Event("input", { bubbles: true }));
			await settle();
			doc.querySelector<HTMLElement>('[data-distractor-action="check"]')?.click();
			await settle();
		},
	};
}
const written = (questionId: string) => ({
	attemptId: expect.any(String),
	kind: "written-answer-exists",
	contentVersion: "version-1",
	questionId,
	age: 0,
});

it("says a self-check answer was written, without its text", async () => {
	const page = await openPage("en");
	await expect(page.selfCheck("")).rejects.toThrow("ESELFCHECKANSWER");
	expect(page.sent).toEqual([]);
	await page.selfCheck("My private words");
	expect(page.sent).toEqual([written("reason")]);
});

it("says an answer to write the wrong options was written, without its text", async () => {
	const page = await openPage("en");
	await page.distractors(" ");
	expect(page.sent).toEqual([]);
	await page.distractors("My private words");
	expect(page.sent).toEqual([written("options")]);
	await page.distractors("My private words");
	expect(page.sent).toHaveLength(1);
});

it.each([
	["has expired", 0, 401, 2],
	["ended early", 3_600_000, 401, 0],
	["is now someone else's", 3_600_000, 412, 0],
])("doesn't interrupt the comparison when the sign-in %s", async (_, signedInFor, status, kept) => {
	reply = status;
	const page = await openPage("en", true, signedInFor);
	await page.selfCheck("My private words");
	await page.distractors("My private words");
	expect(page.requests).toHaveLength(2);
	expect(page.signInNotice()).toBe(0);
	expect(page.waiting()).toHaveLength(kept);
	expect([...page.requests, ...page.waiting()].join()).not.toContain("private words");
	for (const id of ["reason", "options"]) expect(page.saved(id)).toContain("My private words");
	await vi.advanceTimersByTimeAsync(30_000);
	expect(page.requests).toHaveLength(2 + kept);
	expect(page.signInNotice()).toBe(0);
});

it("sends nothing and shows no message once the page belongs to another learner", async () => {
	const page = await openPage("en", true, 3_600_000, () => false);
	await page.selfCheck("My private words");
	await page.distractors("My private words");
	expect(page.requests).toEqual([]);
	expect(page.waiting()).toEqual([]);
	expect(page.signInNotice()).toBe(0);
	for (const id of ["reason", "options"]) expect(page.saved(id)).toContain("My private words");
});

it("sends nothing when the learner uses another kind of block", async () => {
	const { win, sent } = await openPage("en");
	dispatchSelfCheckEvent(
		new win.CustomEvent("praxity:block-interaction", {
			detail: { blockId: "rating", blockType: "rating" },
		}),
		selfCheckEpochTicket(win.document),
		win.document,
	);
	await settle();
	expect(sent).toEqual([]);
});

it.each([
	[
		"en",
		"Your answer stays in this browser on this device. It is not sent to the LMS.",
		"Your answers stay in this browser and aren’t sent to the LMS. Anyone using this browser may see them.",
		" If this course records answers, the course team may see that you wrote an answer, but not what you wrote.",
	],
	[
		"fr",
		"Votre réponse reste dans ce navigateur sur cet appareil. Elle n'est pas envoyée au LMS.",
		"Vos réponses restent dans ce navigateur et ne sont pas envoyées au LMS. Toute personne qui utilise ce navigateur peut les voir.",
		" Si ce cours enregistre les réponses, l’équipe du cours pourrait voir que vous avez écrit une réponse, mais pas ce que vous avez écrit.",
	],
] as const)(
	"says so in %s only on a page served to a learner",
	async (lang, selfCheck, distractors, notice) => {
		const served = await openPage(lang);
		expect(served.selfCheckNotice()).toBe(selfCheck + notice);
		expect(served.distractorsNotice()).toBe(distractors + notice);
		expect(served.checkDescription()).toBe(served.distractorsNotice());
		const other = await openPage(lang, false);
		expect(other.selfCheckNotice()).toBe(selfCheck);
		expect(other.distractorsNotice()).toBe(distractors);
		expect(other.checkDescription()).toBeUndefined();
	},
);
