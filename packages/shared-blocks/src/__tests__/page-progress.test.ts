import type { PraxityBlock } from "@praxity/content-model";
import type { Content } from "learning-patterns/patterns/self-check/logic.js";
import { describe, expect, it } from "vitest";
import { type ChoiceStateQuestion, choiceQuestionSignature } from "../choice-state-facts";
import {
	checkAnswered,
	isProgressCheck,
	type ProgressCheckReaders,
	pageState,
	requiredSeconds,
} from "../page-progress";
import { editSelfCheckDraft, restoreSelfCheckState, submitSelfCheck } from "../self-check-state";

const question = (overrides: Partial<ChoiceStateQuestion> = {}): ChoiceStateQuestion => ({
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
	...overrides,
});

const wrongAnswer = (asked: ChoiceStateQuestion, completed: boolean) => ({
	version: 1,
	kind: "assessment",
	assessmentType: "choice",
	attemptCount: 1,
	checked: true,
	correct: false,
	completed,
	interacted: true,
	answer: ["b"],
	contentSignature: choiceQuestionSignature(asked),
});

const block = (type: string, data: Record<string, unknown> = {}) =>
	({ id: `${type}-1`, type, data }) as unknown as PraxityBlock;

const choiceReaders = (
	current: ChoiceStateQuestion,
	states: Record<string, unknown>,
	invalidIds: string[] = [],
): ProgressCheckReaders => ({
	block: () => block("assessment", { assessmentType: "choice" }),
	choices: {
		invalidIds,
		rows: [],
		questions: invalidIds.includes("q") ? {} : { q: current },
		signatures: invalidIds.includes("q") ? {} : { q: choiceQuestionSignature(current) },
		readState: (id) => states[id],
	},
});

const content: Content = {
	task: "Explain the delay.",
	model: "The data arrived late. Could I send it Tuesday?",
	parts: [
		{ id: "reason", label: "Reason", missed: "Explain why.", evidence: "The data arrived late." },
	],
};

function submittedSelfCheck(asked: Content) {
	const draft = editSelfCheckDraft(asked, undefined, {
		answer: "The file came late.",
		ticked: [],
		shown: false,
	});
	return submitSelfCheck(asked, draft.state, { blockId: "s", language: "en" }).state;
}

const selfCheckReaders = (current: Content, saved: unknown): ProgressCheckReaders => ({
	block: () => block("selfCheck"),
	choices: { rows: [], questions: {}, signatures: {}, readState: () => saved },
	selfChecks: {
		read: (blockId) => {
			const { completed } = restoreSelfCheckState(current, saved);
			return {
				blockId,
				outcome: completed ? "submitted" : "draft",
				completed,
				available: true,
				origin: "restore",
				generation: 1,
				admitted: true,
				ready: true,
			};
		},
	},
});

const matching = (correctMatches: string[]) => ({
	type: "matching",
	pairs: correctMatches.map((correctMatch, index) => ({
		id: `pair-${index}`,
		prompt: `Prompt ${index}`,
		correctMatch,
	})),
});

const matchingReaders = (response: unknown, saved: unknown): ProgressCheckReaders => ({
	block: () => block("assessment", { assessmentType: "matching", response }),
	choices: { rows: [], questions: {}, signatures: {}, readState: () => saved },
});

const matchingAnswer = (answer: Record<string, string>, attemptCount = 1) => ({
	version: 1,
	kind: "assessment",
	assessmentType: "matching",
	attemptCount,
	checked: attemptCount > 0,
	correct: false,
	completed: false,
	interacted: true,
	answer,
});

describe("checkAnswered", () => {
	it("counts a wrong answer to the current question", () => {
		const asked = question();
		expect(checkAnswered("q", choiceReaders(asked, { q: wrongAnswer(asked, false) }))).toBe(true);
	});

	it("counts an unscored choice answered wrong", () => {
		const asked = question({ graded: false, gradingMode: "none", maxAttempts: 1 });
		expect(checkAnswered("q", choiceReaders(asked, { q: wrongAnswer(asked, true) }))).toBe(true);
	});

	it("counts a choice the learner reset with Try again after a wrong answer", () => {
		const asked = question();
		const reset = { ...wrongAnswer(asked, false), checked: false, answer: [], interacted: false };
		expect(checkAnswered("q", choiceReaders(asked, { q: reset }))).toBe(true);
	});

	it("does not count an answer to options the author has since changed", () => {
		const asked = question();
		const changed = question({
			options: [
				...question().options,
				{ id: "c", content: { text: "Grey", images: [], icons: [] }, image: null },
			],
		});
		expect(checkAnswered("q", choiceReaders(changed, { q: wrongAnswer(asked, false) }))).toBe(
			false,
		);
	});

	it("does not count a choice whose compiled facts were rejected", () => {
		const asked = question();
		expect(checkAnswered("q", choiceReaders(asked, { q: wrongAnswer(asked, false) }, ["q"]))).toBe(
			false,
		);
	});

	it("counts a submitted Self-check through its reader", () => {
		expect(checkAnswered("s", selfCheckReaders(content, submittedSelfCheck(content)))).toBe(true);
	});

	it("does not count a Self-check submitted before its model changed", () => {
		const changed = { ...content, model: "The data arrived late. I can send it Wednesday." };
		expect(checkAnswered("s", selfCheckReaders(changed, submittedSelfCheck(content)))).toBe(false);
	});

	it("counts a wrong matching answer the current question accepts", () => {
		const wrong = matchingAnswer({ "pair-0": "Beta", "pair-1": "Alpha" });
		expect(checkAnswered("m", matchingReaders(matching(["Alpha", "Beta"]), wrong))).toBe(true);
	});

	it("does not count a matching answer that uses a match the author removed", () => {
		const old = matchingAnswer({ "pair-0": "Beta", "pair-1": "Alpha" });
		expect(checkAnswered("m", matchingReaders(matching(["Alpha", "Bravo"]), old))).toBe(false);
	});

	it("does not count a question that was never attempted", () => {
		const response = matching(["Alpha", "Beta"]);
		expect(checkAnswered("m", matchingReaders(response, matchingAnswer({}, 0)))).toBe(false);
		expect(checkAnswered("m", matchingReaders(response, undefined))).toBe(false);
	});
});

describe("isProgressCheck", () => {
	it("counts every question except free response, plus Self-checks", () => {
		expect(isProgressCheck(block("assessment", { assessmentType: "choice" }))).toBe(true);
		expect(isProgressCheck(block("assessment", { assessmentType: "fillBlank" }))).toBe(true);
		expect(isProgressCheck(block("selfCheck"))).toBe(true);
		expect(isProgressCheck(block("assessment", { assessmentType: "textResponse" }))).toBe(false);
	});

	it("does not count open responses the learner can't answer in published output", () => {
		for (const assessmentType of [
			"fileUpload",
			"audioRecording",
			"videoRecording",
			"speech",
			"dictation",
		])
			expect(isProgressCheck(block("assessment", { assessmentType }))).toBe(false);
	});

	it("does not count checklist, rating, signature or Highlight", () => {
		for (const type of ["checklist", "rating", "signature", "highlight"])
			expect(isProgressCheck(block(type))).toBe(false);
	});
});

describe("requiredSeconds", () => {
	it("takes 35% of the reading time, clamped to 20 seconds and 4 minutes", () => {
		expect(requiredSeconds(10)).toBe(210);
		expect(requiredSeconds(1)).toBe(21);
		expect(requiredSeconds(0.5)).toBe(20);
		expect(requiredSeconds(60)).toBe(240);
	});
});

describe("pageState", () => {
	const done = {
		visited: true,
		endReached: true,
		seconds: 30,
		requiredSeconds: 21,
		checksAnswered: [true, true],
	};

	it("is done when every check is answered, the end was reached and the time has passed", () => {
		expect(pageState(done)).toBe("done");
	});

	it("is only started without the end of the page", () => {
		expect(pageState({ ...done, endReached: false })).toBe("started");
	});

	it("is only started before the required time or with an unanswered check", () => {
		expect(pageState({ ...done, seconds: 20 })).toBe("started");
		expect(pageState({ ...done, checksAnswered: [true, false] })).toBe("started");
	});

	it("is started once visited and nothing before", () => {
		const fresh = { ...done, endReached: false, seconds: 0, checksAnswered: [false] };
		expect(pageState(fresh)).toBe("started");
		expect(pageState({ ...fresh, visited: false })).toBe("none");
	});
});
