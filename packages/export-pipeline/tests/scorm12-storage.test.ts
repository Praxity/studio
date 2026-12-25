import { createHash } from "node:crypto";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { describe, expect, it } from "vitest";
import { estimateScorm12Storage, scorm12SavedIds } from "../src/scorm/scorm12-storage";

function pageId(index: number): string {
	return `page-00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

function pageBreak(index: number): PraxityBlock {
	return { id: `pb-${index}`, type: "pageBreak", data: { id: pageId(index) } };
}

function text(id: string): PraxityBlock {
	return { id, type: "text", data: { content: "Body" } };
}

function choice(id: string, data: Record<string, unknown> = {}): PraxityBlock {
	return { id, type: "assessment", data: { assessmentType: "choice", ...data } };
}

describe("estimateScorm12Storage", () => {
	it("doesn't count the questions or variables on a hidden page", () => {
		const shown = [pageBreak(1), text("t"), choice("q")];
		const hidden = [
			{ ...pageBreak(2), data: { id: pageId(2), hide: true } },
			choice("old"),
			{ id: "v", type: "variable", data: { variableName: "old", dataType: "number" } },
		] as PraxityBlock[];
		expect(estimateScorm12Storage({ blocks: [...shown, ...hidden] })).toEqual(
			estimateScorm12Storage({ blocks: shown }),
		);
	});

	it("budgets the saved choice and its row, rather than just the row", () => {
		const block = choice("q", {
			response: {
				type: "choice",
				selectionMode: "single",
				options: [
					{ id: "stop", label: "Stop", isCorrect: true },
					{ id: "go", label: "Go" },
				],
			},
		});
		const expected =
			JSON.stringify({
				visitedPages: ["page-1"],
				interactions: [
					{
						id: "q",
						response: "",
						correct: true,
						score: 100,
						timestamp: 1800000000000,
						contentSignature: "s96:AAAAAAAAAAAAAAAA",
						attemptsUsed: 1,
						maxAttempts: 2,
					},
				],
				custom: JSON.stringify({
					blockState: {
						q: {
							version: 1,
							kind: "assessment",
							assessmentType: "choice",
							contentSignature: "s96:AAAAAAAAAAAAAAAA",
							writtenAt: 1800000000000,
							attemptCount: 1,
							checked: true,
							correct: true,
							completed: true,
							interacted: true,
							answer: ["stop"],
							reviewedChoiceIds: ["stop"],
						},
					},
				}),
			}).length + 512;
		expect(estimateScorm12Storage({ blocks: [block] })).toEqual({
			atRisk: false,
			estimatedLength: expected,
			limit: 4096,
		});
	});

	it.each([4, 5, 8, 12])("does not warn before compression for %i UUID questions", (count) => {
		const uuid = (seed: string) => createHash("sha256").update(seed).digest("hex").slice(0, 36);
		const blocks: PraxityBlock[] = [];
		for (let n = 0; n < count; n++)
			blocks.push(
				{ id: uuid(`break-${n}`), type: "pageBreak", data: { id: `page-${uuid(`page-${n}`)}` } },
				choice(uuid(`q-${n}`), {
					response: {
						type: "choice",
						selectionMode: "single",
						options: Array.from({ length: 4 }, (_, i) => ({
							id: uuid(`${n}-${i}`),
							label: `Option ${i}`,
							isCorrect: i === 0,
						})),
					},
				}),
			);
		const estimate = estimateScorm12Storage({ blocks });
		expect(estimate.atRisk).toBe(false);
		expect(estimate.estimatedLength).toBeLessThanOrEqual(4096);
	});

	it("budgets a reportable self-check's answer and excludes private checks", () => {
		const check: PraxityBlock = {
			id: "check",
			type: "selfCheck",
			data: { content: { task: "Explain", parts: [{ id: "part" }] } },
		};
		expect(estimateScorm12Storage({ blocks: [check] })).toEqual({
			atRisk: false,
			estimatedLength: 557,
			limit: 4096,
		});
		const reported = (count: number) =>
			estimateScorm12Storage({
				blocks: Array.from({ length: count }, (_, index) => ({
					...check,
					id: `check-${index}`,
					data: { ...check.data, private: false },
				})),
			});
		expect(reported(1)).toMatchObject({ atRisk: false });
		expect(reported(2)).toMatchObject({
			atRisk: true,
			largest: { kind: "selfChecks", count: 2 },
		});
	});
	it("flags a 250-page course with UUID page IDs", () => {
		const blocks: PraxityBlock[] = [pageBreak(0), text("t-0")];
		for (let index = 1; index < 250; index++) blocks.push(pageBreak(index), text(`t-${index}`));

		expect(estimateScorm12Storage({ blocks })).toMatchObject({
			atRisk: true,
			largest: { kind: "pages", count: 250 },
		});
	});

	it("passes a short course with a few questions", () => {
		const blocks: PraxityBlock[] = [
			pageBreak(0),
			text("t-0"),
			pageBreak(1),
			choice("q-1"),
			pageBreak(2),
			choice("q-2"),
			pageBreak(3),
			text("t-3"),
		];

		expect(estimateScorm12Storage({ blocks })).toEqual({
			atRisk: false,
			estimatedLength: 964,
			limit: 4096,
		});
	});

	it("counts nested questions and groups, but not private questions", () => {
		const withPrivate = estimateScorm12Storage({
			blocks: [
				{
					id: "group-1",
					type: "assessmentGroup",
					data: { children: [choice("q-1"), choice("q-2", { private: true })] },
				},
			],
		});
		const withoutPrivate = estimateScorm12Storage({
			blocks: [{ id: "group-1", type: "assessmentGroup", data: { children: [choice("q-1")] } }],
		});

		expect(withPrivate).toEqual(withoutPrivate);
		expect(withPrivate.estimatedLength).toBe(797);
	});
});

it("keeps the open-text warning in a mixed course", () => {
	const question = choice("q", {
		response: {
			type: "choice",
			selectionMode: "single",
			options: [{ id: "stop", label: "Stop", isCorrect: true }],
		},
	});
	const open = Array.from(
		{ length: 40 },
		(_, i): PraxityBlock => ({
			id: `reflection-${i}`,
			type: "assessment",
			data: { assessmentType: "textResponse", private: false },
		}),
	);
	expect(estimateScorm12Storage({ blocks: open }).atRisk).toBe(true);
	expect(estimateScorm12Storage({ blocks: [question, ...open] }).atRisk).toBe(true);
});

it("warns when a signed full choice attempt exceeds the compact codec limit", () => {
	const blocks = Array.from({ length: 120 }, (_, n) =>
		choice(createHash("sha256").update(`q-${n}`).digest("hex"), {
			response: {
				type: "choice",
				selectionMode: "single",
				options: [
					{
						id: createHash("sha256").update(`a-${n}`).digest("hex"),
						label: `Action ${n}`,
						isCorrect: true,
					},
					{ id: createHash("sha256").update(`b-${n}`).digest("hex"), label: `Alternative ${n}` },
				],
			},
		}),
	);
	expect(() => estimateScorm12Storage({ blocks })).not.toThrow();
	expect(estimateScorm12Storage({ blocks })).toMatchObject({ atRisk: true, limit: 4096 });
});

const reflection = (index: number, data: Record<string, unknown> = {}): PraxityBlock => ({
	id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
	type: "assessment",
	data: { assessmentType: "textResponse", ...data },
});

it("warns when nine answers of about 100 words fill the storage", () => {
	const blocks = Array.from({ length: 9 }, (_, index) => reflection(index));
	expect(estimateScorm12Storage({ blocks }).atRisk).toBe(true);
	expect(estimateScorm12Storage({ blocks: blocks.slice(0, 5) }).atRisk).toBe(false);
	expect(
		estimateScorm12Storage({
			blocks: blocks.map((_, index) => reflection(index, { private: true })),
		}),
	).toMatchObject({ atRisk: false, estimatedLength: 557 });
});

const question = (index: number, response: Record<string, unknown>): PraxityBlock => ({
	id: createHash("sha256").update(`question-${index}`).digest("hex").slice(0, 32),
	type: "assessment",
	data: { assessmentType: response.type, response },
});

it("names other questions as what fills the storage", () => {
	const blocks = Array.from({ length: 20 }, (_, index) =>
		question(index, {
			type: "matching",
			pairs: Array.from({ length: 4 }, (_, pair) => ({
				id: createHash("sha256").update(`${index}-${pair}`).digest("hex").slice(0, 32),
				prompt: "Prompt",
				correctMatch: `Answer ${index} ${pair}`,
			})),
		}),
	);
	expect(estimateScorm12Storage({ blocks })).toMatchObject({
		atRisk: true,
		largest: { kind: "questions", count: 20 },
	});
});

it("counts a placed, ordered or rated answer by what it saves, and each other question as 120", () => {
	const estimate = (response: Record<string, unknown>) =>
		estimateScorm12Storage({ blocks: [question(0, response)] }).estimatedLength;
	const other = estimate({ type: "fillBlank", blanks: [] });
	expect(other).toBe(estimateScorm12Storage({ blocks: [text("t")] }).estimatedLength + 120);
	const pairs = (count: number) => ({
		type: "matching",
		pairs: Array.from({ length: count }, (_, index) => ({
			id: `pair-${index}`,
			prompt: "Prompt",
			correctMatch: "Answer",
		})),
	});
	expect(estimate(pairs(8)) - estimate(pairs(2))).toBe(
		JSON.stringify(
			JSON.stringify(Object.fromEntries(pairs(6).pairs.map(({ id }) => [id, "Answer"]))),
		).length - 3,
	);
	expect(
		estimate({ type: "categorize", categories: [{ id: "hot", items: ["Fire", "Steam"] }] }),
	).toBeGreaterThan(other);
	const ids = (count: number) =>
		Array.from({ length: count }, (_, index) => ({ id: `item-${index}` }));
	const ordering = (count: number) => estimate({ type: "sequence", items: ids(count) });
	expect(ordering(8) - ordering(2)).toBe(6 * ',\\"item-0\\"'.length);
	const grid = (count: number) =>
		estimate({ type: "matrix", statements: ids(count), scalePoints: [{ value: 1, label: "Low" }] });
	expect(grid(8) - grid(2)).toBe(6 * ',\\"item-0\\":[1]'.length);
});

it("warns when the answers to ordering questions fill the storage", () => {
	const hash = (seed: string) => createHash("sha256").update(seed).digest("hex").slice(0, 32);
	const pages = Array.from({ length: 15 }, (_, index) => [pageBreak(index), text(`t-${index}`)]);
	const ordering = Array.from({ length: 20 }, (_, index) =>
		question(index, {
			type: "sequence",
			items: Array.from({ length: 6 }, (_, item) => ({ id: hash(`${index}-${item}`) })),
		}),
	);
	expect(estimateScorm12Storage({ blocks: [...pages.flat(), ...ordering] })).toMatchObject({
		atRisk: true,
		largest: { kind: "questions", count: 20 },
	});
});

it("counts the record of each rule that counts once", () => {
	const rule = (action: Record<string, unknown>): PraxityBlock => ({
		id: "00000000-0000-4000-8000-0123456789ab",
		type: "logic",
		data: { actions: [action] },
	});
	const counting = rule({
		type: "setVariable",
		target: "points",
		value: { operation: "add", operand: 1 },
	});
	const showing = rule({ type: "show", target: "note" });
	expect(scorm12SavedIds([counting, showing], [])).toEqual({ countedRuleKeys: ["0123456789ab"] });
	expect(estimateScorm12Storage({ blocks: [counting] }).estimatedLength).toBeGreaterThan(
		estimateScorm12Storage({ blocks: [showing] }).estimatedLength,
	);
});

it("counts number and true or false variables, but not text ones", () => {
	const variable = (variableName: string, dataType: string): PraxityBlock => ({
		id: variableName,
		type: "variable",
		data: { variableName, dataType },
	});
	const blocks = [variable("points", "number"), variable("ready", "boolean")];
	const note = variable("note", "text");
	expect(scorm12SavedIds([...blocks, note, blocks[0]], [])).toEqual({
		boundedVariableNames: ["points", "ready"],
	});
	expect(estimateScorm12Storage({ blocks }).estimatedLength).toBeGreaterThan(
		estimateScorm12Storage({ blocks: [note] }).estimatedLength,
	);
});

it.each([
	["all", ["g", "a", "b"]],
	["oneOf", ["g"]],
])("reserves a result for a group and the members an %s group needs", (mode, requiredResultIds) => {
	const blocks = [
		{ id: "g", type: "assessmentGroup", data: { mode, memberBlockIds: ["a", "b"] } },
	] as unknown as PraxityBlock[];
	expect(scorm12SavedIds(blocks, ["g"])).toEqual({ requiredResultIds });
});
