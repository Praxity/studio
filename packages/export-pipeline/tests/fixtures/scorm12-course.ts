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
import { afterEach, expect, type Mock, vi } from "vitest";
import type { CourseTracker } from "../../src/scorm/tracking";
import type { SCORMRuntime } from "../../src/scorm/types";
import { initializeScorm12Host } from "../../template/src/hosts/scorm12";

export const uuid = (seed: string) =>
	createHash("sha256")
		.update(seed)
		.digest("hex")
		.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5");
export const pageIds = (count: number) =>
	Array.from({ length: count }, (_, index) => uuid(`page-${index}`));
const words =
	"the learner should check each valve before work starts because pressure can build when a pump stops and nobody has written down who closed it last".split(
		" ",
	);
export const prose = Array.from({ length: 2500 }, (_, index) => {
	const byte = createHash("sha256").update(`word-${index}`).digest()[0];
	return words[byte % words.length];
}).join(" ");
export const written = (answer: string, checked = false) => ({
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
export const choiceQuestion = (id: string): ChoiceStateQuestion => ({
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
export const choiceFacts = (ids: string[]): ChoiceStateFacts => {
	const questions = ids.map((id) => [id, choiceQuestion(id)] as const);
	return {
		choiceStateQuestions: Object.fromEntries(questions),
		choiceStateSignatures: Object.fromEntries(
			questions.map(([id, question]) => [id, choiceQuestionSignature(question)]),
		),
	};
};
export const question = (id: string, response: Record<string, unknown>) =>
	({
		id,
		type: "assessment",
		data: { assessmentType: response.type, gradingMode: "exact", response },
	}) as unknown as PraxityBlock;
export const fillIn = (id: string) => ({
	block: question(id, {
		type: "fillBlank",
		blanks: [{ id: uuid(`${id} blank`), answer: "ventilation" }],
	}),
	answer: { [uuid(`${id} blank`)]: "ventilation" },
});
const steps = ["Close the valve", "Tag the switch", "Test for energy", "Tell the crew"];
export const match = (id: string, pairs: number) => ({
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
export const requiredChoice = (id: string) => ({
	block: question(id, { type: "choice", options: [] }),
	answer: [uuid(`${id} right`)],
});
export type Question = { block: PraxityBlock; answer: LearnerStateValue; label?: string };
export const numbered = (count: number, make: (id: string) => Question) =>
	Array.from({ length: count }, (_, index) => make(uuid(`question ${index}`)));

export const requiring = (questions: Question[], facts = choiceFacts([])) => {
	const ids = questions.map(({ block }) => block.id);
	return {
		requiredAssessmentIds: ids,
		requiredResultIds: ids,
		...(Object.keys(facts.choiceStateQuestions).length ? facts : {}),
	};
};

export const oneTry = { attemptsUsed: 1, maxAttempts: 1 };
const windows: JSDOM[] = [];
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	for (const dom of windows.splice(0)) dom.window.close();
});

export function launch(
	ids: string[],
	config: object = {},
	values: Record<string, string> = {},
	calls: string[][] = [],
) {
	const api = {
		LMSInitialize: () => "true",
		LMSFinish: () => String(Boolean(calls.push(["finish"]))),
		LMSCommit: () => String(Boolean(calls.push(["commit"]))),
		LMSGetLastError: () => "0",
		LMSGetErrorString: () => "",
		LMSGetDiagnostic: () => "",
		LMSGetValue: (key: string) => values[key] ?? "",
		LMSSetValue(key: string, value: string) {
			if (!/time$/.test(key)) calls.push(key === "cmi.suspend_data" ? [key] : [key, value]);
			if (key === "cmi.suspend_data") expect(value.length).toBeLessThanOrEqual(4096);
			if (Object.isFrozen(values)) return "false";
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
		const ready: Mock<() => void> = vi.fn();
		dom.window.addEventListener("praxity:runtime-ready", ready);
		expect(initializeScorm12Host()).toBe(true);
		const provider = (dom.window as unknown as { __praxityBlockState: LearnerBlockStateRuntime })
			.__praxityBlockState;
		const save = (blockId: string, value: LearnerStateValue) => {
			provider.set(blockId, value);
			return provider.getSaveResult?.(blockId)?.status !== "not-saved";
		};
		const respond = (detail: Record<string, unknown>, event = "praxity:assessment-response") => {
			dom.window.document.dispatchEvent(
				new dom.window.CustomEvent(event, { detail, cancelable: true }),
			);
			dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		};
		return {
			ready,
			provider,
			save,
			type(blockId: string, draft: (answer: string) => LearnerStateValue = written, text = prose) {
				let length = 0;
				for (let step = 4096; step >= 1; step /= 2)
					if (save(blockId, draft(text.slice(0, length + step)))) length += step;
				return text.slice(0, length);
			},
			submitText(blockId: string, answer: string) {
				provider.stageSubmission?.(blockId, () => save(blockId, written(answer, true)));
				respond({ blockId, responseText: answer, assessmentType: "textResponse", ...oneTry });
				return provider.getSaveResult?.(blockId)?.status !== "not-saved";
			},
			submit({ block, answer, label = "isolate-the-right-valve" }: Question) {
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
					responseText: contentSignature ? label : JSON.stringify(answer),
					assessmentType,
					contentSignature,
					correct: true,
					score: 100,
					maxScore: 100,
					...oneTry,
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
			tracker: (dom.window as unknown as { __praxityTracker: CourseTracker }).__praxityTracker,
			leave: () => dom.window.dispatchEvent(new dom.window.Event("pagehide")),
		};
	};
	return { open, values };
}
