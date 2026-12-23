import { createHash } from "node:crypto";
import {
	type ChoiceStateFacts,
	type ChoiceStateQuestion,
	choiceQuestionSignature,
} from "@praxity/shared-blocks/choice-state-facts";
import type { LearnerBlockStateRuntime } from "@praxity/shared-blocks/learner-block-state";
import type { LearnerStateValue } from "@praxity/shared-blocks/learner-state";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";
import { scorm12RequiredResultLengths } from "../src/scorm/scorm12-storage";
import { parseScorm12SuspendData } from "../src/scorm/scorm12-suspend-data";
import type { SCORMRuntime } from "../src/scorm/types";
import { initializeScorm12Host } from "../template/src/hosts/scorm12";

const uuid = (seed: string) =>
	createHash("sha256")
		.update(seed)
		.digest("hex")
		.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5");
const pageIds = (count: number) =>
	Array.from({ length: count }, (_, index) => uuid(`page-${index}`));
const words =
	"the learner should check each valve before work starts because pressure can build when a pump stops and nobody has written down who closed it last".split(
		" ",
	);
const prose = Array.from({ length: 2500 }, (_, index) => {
	const byte = createHash("sha256").update(`word-${index}`).digest()[0];
	return words[byte % words.length];
}).join(" ");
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
const choiceQuestion = (id: string): ChoiceStateQuestion => ({
	selectionMode: "single",
	dontKnow: false,
	canAutoScore: true,
	graded: true,
	maxAttempts: 2,
	correctIds: [uuid(`${id} right`)],
	gradingMode: "exact",
	points: 100,
	required: true,
	content: { text: `Which step comes first in ${id}?`, images: [], icons: [] },
	options: ["right", "wrong"].map((name) => ({
		id: uuid(`${id} ${name}`),
		content: { text: `Isolate the ${name} valve`, images: [], icons: [] },
		image: null,
	})),
});
const choiceFacts = (ids: string[]): ChoiceStateFacts => {
	const questions = ids.map((id) => [id, choiceQuestion(id)] as const);
	return {
		choiceStateQuestions: Object.fromEntries(questions),
		choiceStateSignatures: Object.fromEntries(
			questions.map(([id, question]) => [id, choiceQuestionSignature(question)]),
		),
	};
};
const question = (id: string, response: Record<string, unknown>) =>
	({
		id,
		type: "assessment",
		data: { assessmentType: response.type, gradingMode: "exact", response },
	}) as unknown as PraxityBlock;
const fillIn = (id: string) => ({
	block: question(id, {
		type: "fillBlank",
		blanks: [{ id: uuid(`${id} blank`), answer: "ventilation" }],
	}),
	answer: { [uuid(`${id} blank`)]: "ventilation" },
});
const steps = ["Close the valve", "Tag the switch", "Test for energy", "Tell the crew"];
const match = (id: string, pairs: number) => ({
	block: question(id, {
		type: "matching",
		pairs: steps.slice(0, pairs).map((step, index) => ({
			id: uuid(`${id} pair ${index}`),
			prompt: `Step ${index}`,
			correctMatch: step,
		})),
	}),
	answer: Object.fromEntries(
		steps.slice(0, pairs).map((step, index) => [uuid(`${id} pair ${index}`), step]),
	),
});
const requiredChoice = (id: string) => ({
	block: question(id, { type: "choice", options: [] }),
	answer: [uuid(`${id} right`)],
});
type Question = { block: PraxityBlock; answer: LearnerStateValue };
const requiring = (questions: Question[], facts = choiceFacts([])) => {
	const ids = questions.map(({ block }) => block.id);
	return {
		requiredAssessmentIds: ids,
		requiredResultLengths: scorm12RequiredResultLengths(
			questions.map(({ block }) => block),
			ids,
			facts,
		),
		...(Object.keys(facts.choiceStateQuestions).length ? facts : {}),
	};
};

const attempts = { attemptsUsed: 1, maxAttempts: 1 };
const windows: JSDOM[] = [];
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	for (const dom of windows.splice(0)) dom.window.close();
});

function launch(ids: string[], config: object = {}, values: Record<string, string> = {}) {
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
		const save = (blockId: string, value: LearnerStateValue) => {
			provider.set(blockId, value);
			return provider.getSaveResult?.(blockId)?.status !== "not-saved";
		};
		const respond = (detail: Record<string, unknown>) => {
			dom.window.document.dispatchEvent(
				new dom.window.CustomEvent("praxity:assessment-response", { detail, cancelable: true }),
			);
			dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		};
		return {
			ready,
			provider,
			save,
			type(blockId: string, draft: (answer: string) => LearnerStateValue = written) {
				let length = 0;
				for (let step = 4096; step >= 1; step /= 2)
					if (save(blockId, draft(prose.slice(0, length + step)))) length += step;
				return prose.slice(0, length);
			},
			submitText(blockId: string, answer: string) {
				provider.stageSubmission?.(blockId, () => save(blockId, written(answer, true)));
				respond({ blockId, responseText: answer, assessmentType: "textResponse", ...attempts });
				return provider.getSaveResult?.(blockId)?.status !== "not-saved";
			},
			submit({ block, answer }: Question) {
				const { id } = block;
				const { assessmentType } = block.data;
				const contentSignature = (config as Partial<ChoiceStateFacts>).choiceStateSignatures?.[id];
				const state = {
					version: 1,
					kind: "assessment",
					assessmentType,
					...(contentSignature ? { contentSignature, writtenAt: Date.now() } : {}),
					attemptCount: 1,
					checked: true,
					correct: true,
					completed: true,
					interacted: true,
					answer,
					...(contentSignature ? { reviewedChoiceIds: answer } : {}),
				} as LearnerStateValue;
				const detail = {
					blockId: id,
					responseText: contentSignature ? "isolate-the-right-valve" : JSON.stringify(answer),
					assessmentType,
					contentSignature,
					correct: true,
					score: 100,
					maxScore: 100,
					...attempts,
				};
				if (contentSignature)
					provider.stageSubmission?.(id, () => {
						provider.set(id, state);
						return true;
					});
				respond(detail);
				if (!contentSignature) provider.set(id, state);
			},
			respond,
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

const rows = (values: Record<string, string>) =>
	parseScorm12SuspendData(values["cmi.suspend_data"])?.interactions.map(({ id }) => id);

it.each([
	["without choice questions", {}, /^\{/],
	["with a choice question", choiceFacts([uuid("pick")]), /^\["praxity-evidence-1"/],
])(
	"records every later page and completes after written answers fill the storage %s",
	(_, config, stored) => {
		const ids = pageIds(12);
		const { open, values } = launch(ids, config);
		open(ids[0]).leave();
		const page = open(ids[1]);
		const answer = page.type(uuid("open"));
		expect(answer.length).toBeGreaterThan(2000);
		page.type(uuid("second"));
		page.leave();
		expect(values["cmi.suspend_data"]).toMatch(stored);

		for (const id of ids.slice(2).reverse()) {
			const later = open(id);
			expect(later.ready).toHaveBeenCalledOnce();
			later.leave();
		}

		expect(values["cmi.core.lesson_status"]).toBe("completed");
		expect(open(ids[1]).provider.get(uuid("open"))).toEqual(written(answer));
	},
);

const numbered = (count: number, make: (id: string) => Question) =>
	Array.from({ length: count }, (_, index) => make(uuid(`question ${index}`)));

it.each([
	["60 pages, 3 fill-in questions and 441 characters", 60, numbered(3, fillIn), 441],
	["10 pages, 8 two-pair matches and 800 characters", 10, numbered(8, (id) => match(id, 2)), 800],
	["10 pages, 8 four-pair matches and 74 characters", 10, numbered(8, (id) => match(id, 4)), 74],
])("completes a course with %s written first", (_, count, questions, length) => {
	const ids = pageIds(count);
	const { open, values } = launch(ids, requiring(questions));
	const first = open(ids[0]);
	expect(first.save(uuid("open"), written(prose.slice(0, length)))).toBe(true);
	expect(first.submitText(uuid("open"), prose.slice(0, length))).toBe(true);
	for (const [index, id] of ids.entries()) {
		const page = open(id);
		if (questions[index]) page.submit(questions[index]);
		page.leave();
	}

	expect(rows(values)).toEqual([uuid("open"), ...questions.map(({ block }) => block.id)]);
	expect(parseScorm12SuspendData(values["cmi.suspend_data"])?.visitedPages).toEqual(ids);
	expect(values["cmi.core.lesson_status"]).toBe("completed");
	expect(open(ids[0]).provider.get(uuid("open"))).toEqual(written(prose.slice(0, length), true));
});

it.each([
	[10, 5],
	[60, 8],
])(
	"saves every choice and visit after an answer fills a course of %i pages and %i required choices",
	(count, required) => {
		const ids = pageIds(count);
		const questions = numbered(required, requiredChoice);
		const facts = choiceFacts(questions.map(({ block }) => block.id));
		const { open, values } = launch(ids, requiring(questions, facts));
		const first = open(ids[0]);
		const answer = first.type(uuid("open"));
		expect(answer.length).toBeGreaterThan(2000);
		expect(first.submitText(uuid("open"), answer)).toBe(true);
		for (const [index, id] of ids.entries()) {
			const page = open(id);
			if (questions[index]) {
				page.submit(questions[index]);
				expect(page.provider.get(questions[index].block.id)).toMatchObject({ completed: true });
			}
			page.leave();
		}

		expect(values["cmi.suspend_data"]).toMatch(/^\["praxity-evidence-1"/);
		expect(rows(values)).toHaveLength(required + 1);
		expect(values["cmi.core.lesson_status"]).toBe("completed");
	},
);

it("records pages visited in an order that makes a compressed save longer", () => {
	const ids = pageIds(60);
	const { open, values } = launch(ids, choiceFacts([uuid("pick")]));
	open(ids[0]).type(uuid("reflection"), (answer) => ({
		version: 1,
		kind: "self-check",
		draft: { answer: answer.slice(2), ticked: [], shown: false },
	}));
	for (const id of [...ids].reverse()) open(id).leave();
	expect(values["cmi.core.lesson_status"]).toBe("completed");
});

it("releases a question's room once it has any result, even a wrong one", () => {
	const ids = pageIds(10);
	const [asked] = numbered(1, (id) => match(id, 4));
	const { open } = launch(ids, requiring([asked]));
	const page = open(ids[0]);
	const before = page.type(uuid("open"));
	page.respond({
		blockId: asked.block.id,
		responseText: "{}",
		assessmentType: "matching",
		correct: false,
		score: 0,
		...attempts,
	});
	expect(page.type(uuid("open")).length).toBeGreaterThan(before.length + 200);
});

it("records any answered question even when that leaves too little room for later pages", () => {
	const ids = pageIds(12);
	const [asked] = numbered(1, (id) => match(id, 4));
	const { open, values } = launch(
		ids,
		{},
		{
			"cmi.suspend_data": fullStore([ids[0]], uuid("open"), 3600),
		},
	);
	open(ids[0]).submit(asked);
	expect(rows(values)).toEqual([asked.block.id]);
});

it("keeps room for the pages alone when the required questions can't all fit", () => {
	const ids = pageIds(10);
	const { open, values } = launch(ids, requiring(numbered(12, (id) => match(id, 4))));
	expect(open(ids[0]).type(uuid("open")).length).toBeGreaterThan(2000);
	for (const id of ids) open(id).leave();
	expect(parseScorm12SuspendData(values["cmi.suspend_data"])?.visitedPages).toEqual(ids);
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
