import type { PraxityBlock } from "@praxity/content-model";
import { describe, expect, it } from "vitest";
import { checkAnswered, isKnowledgeCheck, pageState, requiredSeconds } from "../page-progress";

const choiceState = (overrides: Record<string, unknown>) => ({
	version: 1,
	kind: "assessment",
	assessmentType: "choice",
	attemptCount: 0,
	checked: false,
	correct: false,
	completed: false,
	interacted: false,
	answer: [],
	...overrides,
});

const selfCheckState = (submitted: Record<string, unknown> | null) => ({
	version: 1,
	kind: "self-check",
	draft: { answer: "A draft", ticked: [] },
	submitted,
});

const block = (type: string, data: Record<string, unknown> = {}) =>
	({ id: `${type}-1`, type, data }) as unknown as PraxityBlock;

describe("checkAnswered", () => {
	it("counts a wrong answer as answered", () => {
		expect(
			checkAnswered(
				choiceState({
					attemptCount: 1,
					checked: true,
					correct: false,
					interacted: true,
					answer: ["b"],
				}),
			),
		).toBe(true);
	});

	it("counts an unscored choice answered wrong", () => {
		expect(
			checkAnswered(
				choiceState({
					attemptCount: 1,
					checked: true,
					correct: false,
					completed: true,
					interacted: true,
					answer: ["c"],
				}),
			),
		).toBe(true);
	});

	it("counts a private Self-check once it is submitted", () => {
		expect(
			checkAnswered(
				selfCheckState({
					answer: "My answer",
					ticked: [],
					shown: true,
					contentRevision: `sha256:${"a".repeat(64)}`,
				}),
			),
		).toBe(true);
	});

	it("does not count a selection that was never checked, a draft or no state", () => {
		expect(checkAnswered(choiceState({ interacted: true, answer: ["b"] }))).toBe(false);
		expect(checkAnswered(selfCheckState(null))).toBe(false);
		expect(checkAnswered(undefined)).toBe(false);
	});
});

describe("isKnowledgeCheck", () => {
	it("counts every assessment except open response, plus Self-checks", () => {
		expect(isKnowledgeCheck(block("assessment", { assessmentType: "choice" }))).toBe(true);
		expect(isKnowledgeCheck(block("assessment", { assessmentType: "fillBlank" }))).toBe(true);
		expect(isKnowledgeCheck(block("selfCheck"))).toBe(true);
		expect(isKnowledgeCheck(block("assessment", { assessmentType: "textResponse" }))).toBe(false);
	});

	it("does not count checklist, rating, signature or Highlight", () => {
		for (const type of ["checklist", "rating", "signature", "highlight"])
			expect(isKnowledgeCheck(block(type))).toBe(false);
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
