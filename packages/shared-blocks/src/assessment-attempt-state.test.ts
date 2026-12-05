import { describe, expect, it } from "vitest";
import {
	type AssessmentAttemptAction,
	type AssessmentAttemptState,
	assessmentAttemptAnswer,
	assessmentAttemptCompleted,
	createAssessmentAttemptState,
	reduceAssessmentAttempt,
	serializeAssessmentAttempt,
} from "./assessment-attempt-state";
import type { LearnerStateValue, SavedAssessmentState } from "./learner-state";

const items = [
	{ id: "b", label: "Second", correctPosition: 1 },
	{ id: "a", label: "First", correctPosition: 0 },
];
const initial = () =>
	createAssessmentAttemptState({
		assessmentType: "choice",
		multiple: false,
		journal: false,
		restored: null,
		restoredIds: [],
		restoredRecord: {},
		restoredSequence: items,
		restoredCorrect: false,
	});

describe("assessment attempt", () => {
	it("initializes every field without an admitted saved answer", () => {
		expect(initial()).toEqual({
			selectedOption: "",
			choiceSelectedIds: new Set(),
			hotspotSelectedIds: new Set(),
			matchingSelections: {},
			categorizeAssignments: {},
			sequenceOrder: items,
			textResponseValue: "",
			fillBlankValues: {},
			matrixSelections: {},
			hasInteracted: false,
			isChecked: false,
			journalSavedAt: null,
			isCorrectAnswer: false,
			attemptCount: 0,
			reviewedChoiceIds: new Set(),
			newChoiceAttempt: false,
		});
	});

	it.each<[AssessmentAttemptAction, Partial<AssessmentAttemptState>]>([
		[
			{ type: "option-selected", optionId: "a", multiple: false },
			{ selectedOption: "a", hasInteracted: true },
		],
		[
			{ type: "option-selected", optionId: "b", multiple: true },
			{ choiceSelectedIds: new Set(["b"]), hasInteracted: true },
		],
		[{ type: "interacted" }, { hasInteracted: true }],
		[
			{ type: "matching-edited", value: { pair: "match" } },
			{ matchingSelections: { pair: "match" } },
		],
		[
			{ type: "categorize-edited", value: { item: "category" } },
			{ categorizeAssignments: { item: "category" } },
		],
		[{ type: "sequence-edited", value: [] }, { sequenceOrder: [] }],
		[
			{ type: "text-edited", value: "Answer", journal: false, reopen: false },
			{ textResponseValue: "Answer" },
		],
		[
			{ type: "fill-blank-edited", value: { blank: "Answer" } },
			{ fillBlankValues: { blank: "Answer" } },
		],
		[{ type: "matrix-edited", value: { row: [2] } }, { matrixSelections: { row: [2] } }],
		[
			{ type: "hotspot-edited", value: new Set(["region"]) },
			{ hotspotSelectedIds: new Set(["region"]) },
		],
		[
			{ type: "submission-prepared", reviewedChoiceIds: ["b", "a"] },
			{ reviewedChoiceIds: new Set(["b", "a"]) },
		],
		[{ type: "attempt-counted", attemptCount: 2 }, { attemptCount: 2 }],
		[{ type: "submitted" }, { isChecked: true }],
		[{ type: "scored", correct: true }, { isCorrectAnswer: true }],
		[{ type: "retry" }, {}],
		[{ type: "retry-answers-reset" }, {}],
		[{ type: "start-new-choice-attempt" }, { newChoiceAttempt: true }],
	])("applies $type", (action, changed) => {
		const state = initial();
		expect(reduceAssessmentAttempt(state, action)).toEqual({ ...state, ...changed });
		expect(state).toEqual(initial());
	});

	it("toggles multiple options without mutating the preceding set", () => {
		const state = { ...initial(), choiceSelectedIds: new Set(["b", "a"]) };
		const next = reduceAssessmentAttempt(state, {
			type: "option-selected",
			optionId: "b",
			multiple: true,
		});
		expect([...next.choiceSelectedIds]).toEqual(["a"]);
		expect([...state.choiceSelectedIds]).toEqual(["b", "a"]);
		expect(assessmentAttemptAnswer(next, "choice", true)).toEqual(["a"]);
	});

	it("restores the prior attempt after a refused submission", () => {
		const before = {
			...initial(),
			selectedOption: "b",
			attemptCount: 1,
			hasInteracted: true,
			reviewedChoiceIds: new Set(["a"]),
		};
		let state = reduceAssessmentAttempt(before, {
			type: "submission-prepared",
			reviewedChoiceIds: ["b"],
		});
		state = reduceAssessmentAttempt(state, { type: "attempt-counted", attemptCount: 2 });
		state = reduceAssessmentAttempt(state, { type: "submitted" });
		state = reduceAssessmentAttempt(state, { type: "scored", correct: true });
		expect(state).toEqual({
			...before,
			attemptCount: 2,
			isChecked: true,
			isCorrectAnswer: true,
			reviewedChoiceIds: new Set(["b"]),
		});
		expect(
			reduceAssessmentAttempt(state, {
				type: "submission-refused",
				previous: { attemptCount: 1, isCorrectAnswer: false, reviewedChoiceIds: new Set(["a"]) },
			}),
		).toEqual(before);
	});

	it("keeps the new journal timestamp on refusal and reopens a checked journal on edit", () => {
		const before = initial();
		let state = reduceAssessmentAttempt(before, {
			type: "submission-prepared",
			savedAt: "2026-01-02T03:04:05.000Z",
		});
		state = reduceAssessmentAttempt(state, { type: "attempt-counted", attemptCount: 1 });
		state = reduceAssessmentAttempt(state, { type: "submitted" });
		const refused = reduceAssessmentAttempt(state, {
			type: "submission-refused",
			previous: { attemptCount: 0, isCorrectAnswer: false, reviewedChoiceIds: new Set() },
		});
		expect(refused).toEqual({ ...before, journalSavedAt: "2026-01-02T03:04:05.000Z" });
		expect(
			reduceAssessmentAttempt(state, {
				type: "text-edited",
				value: "Revised",
				journal: true,
				reopen: true,
			}),
		).toEqual({ ...before, textResponseValue: "Revised" });
		expect(
			reduceAssessmentAttempt(state, {
				type: "text-edited",
				value: "Revised",
				journal: false,
				reopen: true,
			}),
		).toEqual({ ...state, textResponseValue: "Revised" });
		expect(
			reduceAssessmentAttempt(state, {
				type: "text-edited",
				value: "Revised",
				journal: true,
				reopen: false,
			}),
		).toEqual({ ...state, textResponseValue: "Revised" });
	});

	it("retries an incorrect answer in the two stages around the hotspot reset", () => {
		const before = {
			...initial(),
			selectedOption: "b",
			choiceSelectedIds: new Set(["b"]),
			hotspotSelectedIds: new Set(["h"]),
			matchingSelections: { p: "m" },
			categorizeAssignments: { i: "c" },
			hasInteracted: true,
			isChecked: true,
			attemptCount: 1,
			reviewedChoiceIds: new Set(["b"]),
			textResponseValue: "Keep",
			fillBlankValues: { f: "Keep" },
			matrixSelections: { r: [1] },
		};
		const retry = reduceAssessmentAttempt(before, { type: "retry" });
		expect(retry).toEqual({
			...before,
			isChecked: false,
			selectedOption: "",
			choiceSelectedIds: new Set(),
			hotspotSelectedIds: new Set(),
		});
		expect(
			reduceAssessmentAttempt(retry, {
				type: "retry-answers-reset",
				sequenceOrder: [items[1], items[0]],
			}),
		).toEqual({
			...retry,
			matchingSelections: {},
			categorizeAssignments: {},
			sequenceOrder: [items[1], items[0]],
			hasInteracted: false,
		});
		expect(reduceAssessmentAttempt(retry, { type: "retry-answers-reset" }).sequenceOrder).toEqual(
			items,
		);
	});

	it("completes at the attempt limit, on a correct answer, or without auto scoring", () => {
		let state = reduceAssessmentAttempt(initial(), { type: "attempt-counted", attemptCount: 1 });
		state = reduceAssessmentAttempt(state, { type: "submitted" });
		expect(assessmentAttemptCompleted(state, true, 2)).toBe(false);
		expect(assessmentAttemptCompleted(state, false, 2)).toBe(true);
		expect(assessmentAttemptCompleted({ ...state, isCorrectAnswer: true }, true, Infinity)).toBe(
			true,
		);
		state = reduceAssessmentAttempt(state, { type: "attempt-counted", attemptCount: 2 });
		expect(assessmentAttemptCompleted(state, true, 2)).toBe(true);
		expect(assessmentAttemptCompleted({ ...state, isChecked: false }, true, 2)).toBe(false);
	});

	it("filters unanswered matching and categorize entries and sorts selected ids", () => {
		const state = {
			...initial(),
			matchingSelections: { b: "2", a: null },
			categorizeAssignments: { b: null, a: "1" },
			hotspotSelectedIds: new Set(["b", "a"]),
			choiceSelectedIds: new Set(["b", "a"]),
		};
		expect(assessmentAttemptAnswer(state, "matching", false)).toEqual({ b: "2" });
		expect(assessmentAttemptAnswer(state, "categorize", false)).toEqual({ a: "1" });
		expect(assessmentAttemptAnswer(state, "hotspot", false)).toEqual(["a", "b"]);
		expect(assessmentAttemptAnswer(state, "choice", true)).toEqual(["a", "b"]);
		expect(assessmentAttemptAnswer(state, "choice", false)).toEqual([]);
	});
});

describe("restored assessment serialization", () => {
	it.each<[string, LearnerStateValue, boolean, boolean, string]>([
		[
			"choice",
			["b"],
			false,
			false,
			'{"version":1,"kind":"assessment","assessmentType":"choice","attemptCount":2,"checked":true,"correct":false,"completed":true,"interacted":true,"answer":["b"],"reviewedChoiceIds":["b"]}',
		],
		[
			"choice",
			["b", "a"],
			true,
			false,
			'{"version":1,"kind":"assessment","assessmentType":"choice","attemptCount":2,"checked":true,"correct":false,"completed":true,"interacted":true,"answer":["a","b"],"reviewedChoiceIds":["b","a"]}',
		],
		[
			"hotspot",
			["b", "a"],
			false,
			false,
			'{"version":1,"kind":"assessment","assessmentType":"hotspot","attemptCount":2,"checked":true,"correct":false,"completed":true,"interacted":true,"answer":["a","b"]}',
		],
		[
			"matching",
			{ b: "2", a: "1" },
			false,
			false,
			'{"version":1,"kind":"assessment","assessmentType":"matching","attemptCount":2,"checked":true,"correct":false,"completed":true,"interacted":true,"answer":{"b":"2","a":"1"}}',
		],
		[
			"sequence",
			["b", "a"],
			false,
			false,
			'{"version":1,"kind":"assessment","assessmentType":"sequence","attemptCount":2,"checked":true,"correct":false,"completed":true,"interacted":true,"answer":["b","a"]}',
		],
		[
			"categorize",
			{ b: "2", a: "1" },
			false,
			false,
			'{"version":1,"kind":"assessment","assessmentType":"categorize","attemptCount":2,"checked":true,"correct":false,"completed":true,"interacted":true,"answer":{"b":"2","a":"1"}}',
		],
		[
			"fillBlank",
			{ b: "Second", a: "First" },
			false,
			false,
			'{"version":1,"kind":"assessment","assessmentType":"fillBlank","attemptCount":2,"checked":true,"correct":false,"completed":true,"interacted":true,"answer":{"b":"Second","a":"First"}}',
		],
		[
			"textResponse",
			"Draft",
			false,
			true,
			'{"version":1,"kind":"assessment","assessmentType":"textResponse","attemptCount":2,"checked":true,"correct":false,"completed":true,"interacted":true,"answer":"Draft","savedAt":"2026-01-02T03:04:05.000Z"}',
		],
		[
			"matrix",
			{ row: [2, 0] },
			false,
			false,
			'{"version":1,"kind":"assessment","assessmentType":"matrix","attemptCount":2,"checked":true,"correct":false,"completed":true,"interacted":true,"answer":{"row":[2,0]}}',
		],
		[
			"likert",
			{ row: [1] },
			false,
			false,
			'{"version":1,"kind":"assessment","assessmentType":"likert","attemptCount":2,"checked":true,"correct":false,"completed":true,"interacted":true,"answer":{"row":[1]}}',
		],
		[
			"fileUpload",
			null,
			false,
			false,
			'{"version":1,"kind":"assessment","assessmentType":"fileUpload","attemptCount":2,"checked":true,"correct":false,"completed":true,"interacted":true,"answer":null}',
		],
	])(
		"preserves %s answer %j bytes (multiple %s, journal %s)",
		(assessmentType, answer, multiple, journal, expected) => {
			const restored: SavedAssessmentState = {
				version: 1,
				kind: "assessment",
				assessmentType,
				attemptCount: 2,
				checked: true,
				correct: false,
				completed: true,
				interacted: true,
				answer,
				savedAt: "2026-01-02T03:04:05.000Z",
			};
			const state = createAssessmentAttemptState({
				assessmentType,
				multiple,
				journal,
				restored,
				restoredIds: Array.isArray(answer) ? (answer as string[]) : [],
				restoredRecord:
					answer !== null && !Array.isArray(answer) && typeof answer === "object" ? answer : {},
				restoredSequence: items,
				restoredCorrect: false,
			});
			expect(
				serializeAssessmentAttempt(state, {
					assessmentType,
					multiple,
					journal,
					canAutoScore: true,
					maxAttempts: 2,
				}),
			).toBe(expected);
		},
	);

	it("uses restored correctness, explicit review order and only valid checked journal timestamps", () => {
		const restored: SavedAssessmentState = {
			version: 1,
			kind: "assessment",
			assessmentType: "choice",
			attemptCount: 1,
			checked: true,
			correct: false,
			completed: false,
			interacted: true,
			answer: ["a"],
			reviewedChoiceIds: ["b", "a"],
			savedAt: "invalid",
		};
		const options = {
			assessmentType: "choice",
			multiple: false,
			journal: true,
			restored,
			restoredIds: ["a"],
			restoredRecord: {},
			restoredSequence: items,
			restoredCorrect: true,
		};
		const state = createAssessmentAttemptState(options);
		expect(state.isCorrectAnswer).toBe(true);
		expect([...state.reviewedChoiceIds]).toEqual(["b", "a"]);
		expect(state.journalSavedAt).toBeNull();
		expect(
			createAssessmentAttemptState({
				...options,
				restored: { ...restored, checked: false, savedAt: "2026-01-02T03:04:05.000Z" },
			}).journalSavedAt,
		).toBeNull();
	});
});
