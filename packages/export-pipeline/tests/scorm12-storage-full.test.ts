import { createHash } from "node:crypto";
import {
	type ChoiceStateQuestion,
	choiceQuestionSignature,
} from "@praxity/shared-blocks/choice-state-facts";
import type { LearnerBlockStateRuntime } from "@praxity/shared-blocks/learner-block-state";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";
import type { SCORMRuntime } from "../src/scorm/types";
import { initializeScorm12Host } from "../template/src/hosts/scorm12";

const uuid = (seed: string) =>
	createHash("sha256")
		.update(seed)
		.digest("hex")
		.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5");
const pageIds = (count: number) =>
	Array.from({ length: count }, (_, index) => `page-${uuid(`page-${index}`)}`);
const prose = Array.from({ length: 200 }, (_, index) =>
	createHash("sha256").update(`word-${index}`).digest("base64"),
).join(" ");
const written = (answer: string, checked = false) => ({
	version: 1,
	kind: "assessment",
	assessmentType: "textResponse",
	attemptCount: Number(checked),
	checked,
	correct: false,
	completed: checked,
	interacted: true,
	answer,
});
const choice: ChoiceStateQuestion = {
	selectionMode: "single",
	dontKnow: false,
	canAutoScore: true,
	graded: false,
	maxAttempts: 1,
	correctIds: ["a"],
	gradingMode: "exact",
	points: 100,
	required: false,
	content: { text: "Pick", images: [], icons: [] },
	options: [{ id: "a", content: { text: "A", images: [], icons: [] }, image: null }],
};
const choiceFacts = {
	choiceStateQuestions: { choice },
	choiceStateSignatures: { choice: choiceQuestionSignature(choice) },
};

const windows: JSDOM[] = [];
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	for (const dom of windows.splice(0)) dom.window.close();
});

function launch(
	ids: string[],
	config: Record<string, unknown> = {},
	values: Record<string, string> = {},
) {
	const api = {
		LMSInitialize: () => "true",
		LMSFinish: () => "true",
		LMSCommit: () => "true",
		LMSGetLastError: () => "0",
		LMSGetErrorString: () => "",
		LMSGetDiagnostic: () => "",
		LMSGetValue: (key: string) => values[key] ?? "",
		LMSSetValue(key: string, value: string) {
			if (key === "cmi.suspend_data") expect(value.length).toBeLessThanOrEqual(4096);
			values[key] = value;
			return "true";
		},
	};
	const open = (pageId: string) => {
		const index = ids.indexOf(pageId);
		const slugs = ids.map((_, position) => `page-${position + 1}`);
		const page = {
			version: 1,
			courseId: "course",
			pageId,
			pageTitle: `Page ${index + 1}`,
			currentPage: index + 1,
			totalPages: ids.length,
			currentSlug: slugs[index],
			availableSlugs: slugs,
			pageIdMap: Object.fromEntries(ids.map((id, position) => [id, slugs[position]])),
			completionMethod: "allPages",
			pageRole: "content",
			strings: {},
			...config,
		};
		const dom = new JSDOM(
			`<script id="praxity-host-config" type="application/json">${JSON.stringify(page)}</script><script id="praxity-deployment-config" type="application/json">{"format":"scorm12"}</script>`,
			{ url: `https://course.example/${slugs[index]}.html` },
		);
		windows.push(dom);
		Object.assign(dom.window, { API: api });
		Object.defineProperty(dom.window.document, "readyState", { value: "complete" });
		vi.stubGlobal("window", dom.window);
		vi.stubGlobal("document", dom.window.document);
		const ready = vi.fn();
		dom.window.addEventListener("praxity:runtime-ready", ready);
		expect(initializeScorm12Host()).toBe(true);
		const provider = (dom.window as unknown as { __praxityBlockState: LearnerBlockStateRuntime })
			.__praxityBlockState;
		const save = (blockId: string, value: ReturnType<typeof written>) => {
			provider.set(blockId, value);
			return provider.getSaveResult?.(blockId)?.status !== "not-saved";
		};
		return {
			ready,
			provider,
			save,
			type(blockId: string, step = 1) {
				let length = 0;
				while (
					length + step <= prose.length &&
					save(blockId, written(prose.slice(0, length + step)))
				)
					length += step;
				return prose.slice(0, length);
			},
			respond(detail: Record<string, unknown>) {
				dom.window.document.dispatchEvent(
					new dom.window.CustomEvent("praxity:assessment-response", { detail, cancelable: true }),
				);
				dom.window.dispatchEvent(new dom.window.Event("pagehide"));
			},
			runtime: (dom.window as unknown as { __praxityRuntime: SCORMRuntime }).__praxityRuntime,
			leave: () => dom.window.dispatchEvent(new dom.window.Event("pagehide")),
		};
	};
	return { open, values };
}

function fullStore(visitedPages: string[], blockId: string, length: number) {
	const record = (answer: string) =>
		JSON.stringify({
			visitedPages,
			interactions: [],
			custom: JSON.stringify({ blockState: { [blockId]: written(answer) } }),
		});
	return record("a".repeat(length - record("").length));
}

it("starts a page and reports its answers when the visit can't be recorded", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const ids = pageIds(3);
	const { open, values } = launch(
		ids,
		{ blockStatePolicy: { check: "lms" } },
		{ "cmi.suspend_data": fullStore([ids[0]], uuid("open"), 4096) },
	);
	const before = values["cmi.suspend_data"];
	const page = open(ids[1]);

	expect(page.ready).toHaveBeenCalledOnce();
	expect(warn).toHaveBeenCalledWith(
		expect.objectContaining({ message: expect.stringContaining("ESCORM12STORAGE") }),
	);
	expect(values["cmi.core.lesson_location"]).toContain(encodeURIComponent(ids[1]));
	expect(values["cmi.suspend_data"]).toBe(before);
	page.save(uuid("open"), written("short"));
	page.respond({ blockId: uuid("late"), responseText: "Late", assessmentType: "textResponse" });
	expect(JSON.parse(values["cmi.suspend_data"]).interactions).toMatchObject([{ response: "Late" }]);
});

it.each([
	["without choice questions", {}],
	["with a choice question", choiceFacts],
])(
	"records every later page and completes after written answers fill the storage %s",
	(_, config) => {
		const ids = pageIds(12);
		const { open, values } = launch(ids, config);
		open(ids[0]).leave();
		const page = open(ids[1]);
		const answer = page.type(uuid("open"), 7);
		expect(answer.length).toBeGreaterThan(2000);
		page.type(uuid("second"));
		page.leave();

		for (const id of ids.slice(2).reverse()) {
			const later = open(id);
			expect(later.ready).toHaveBeenCalledOnce();
			later.leave();
		}

		expect(values["cmi.core.lesson_status"]).toBe("completed");
		expect(open(ids[1]).provider.get(uuid("open"))).toEqual(written(answer));
	},
);

it("keeps room for the questions the course needs to complete", () => {
	const ids = pageIds(3);
	const required = [uuid("order"), uuid("match")];
	const { open, values } = launch(ids, { requiredAssessmentIds: required });
	open(ids[0]).type(uuid("open"));
	for (const [index, blockId] of required.entries())
		open(ids[index + 1]).respond({
			blockId,
			responseText: "x".repeat(400),
			assessmentType: "sequence",
			correct: true,
			score: 100,
			maxScore: 100,
			attemptsUsed: 1,
			maxAttempts: 2,
		});

	expect(values["cmi.core.lesson_status"]).toBe("completed");
});

it("keeps room for the gates a Guided course still has to open", () => {
	const ids = pageIds(3);
	const gates = [uuid("gate-1"), uuid("gate-2")];
	const { open } = launch(ids, { deck: true, deckGateIds: gates });
	const page = open(ids[0]);
	page.type(uuid("open"));
	const saved = JSON.parse(page.runtime.getSuspendData() ?? "{}");

	expect(page.runtime.setSuspendData(JSON.stringify({ ...saved, deck: { released: gates } }))).toBe(
		true,
	);
	for (const id of ids) page.runtime.trackPageVisit(id);
	expect(page.runtime.getVisitedPages()).toEqual(ids);
});

it("opens a course saved above the new allowance and lets the learner shorten an answer", () => {
	const ids = pageIds(12);
	const saved = fullStore([ids[0]], uuid("open"), 3900);
	const { open, values } = launch(ids, {}, { "cmi.suspend_data": saved });
	const page = open(ids[0]);
	const answer = (page.provider.get(uuid("open")) as ReturnType<typeof written>).answer;

	expect(page.ready).toHaveBeenCalledOnce();
	expect(values["cmi.suspend_data"]).toBe(saved);
	expect(page.save(uuid("open"), written(`${answer}more`))).toBe(false);
	expect(values["cmi.suspend_data"]).toBe(saved);
	expect(page.save(uuid("open"), written(answer.slice(0, -1)))).toBe(true);
	page.leave();
	open(ids[1]).leave();
	const kept = JSON.parse(values["cmi.suspend_data"]);
	expect(kept.visitedPages).toEqual([ids[0], ids[1]]);
	expect(JSON.parse(kept.custom).blockState[uuid("open")].answer).toBe(answer.slice(0, -1));
});

it("still saves answers in a course with more pages than the storage can list", () => {
	const ids = pageIds(110);
	const { open } = launch(ids);
	expect(open(ids[0]).save(uuid("open"), written("A short answer"))).toBe(true);
});
