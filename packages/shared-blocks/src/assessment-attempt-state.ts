import { readJournalSavedAt } from "./journal";
import type { LearnerStateValue, SavedAssessmentState } from "./learner-state";
import type { SequenceResponse } from "./types";

export interface AssessmentAttemptState {
	selectedOption: string;
	choiceSelectedIds: Set<string>;
	hotspotSelectedIds: Set<string>;
	matchingSelections: Record<string, string | null>;
	categorizeAssignments: Record<string, string | null>;
	sequenceOrder: SequenceResponse["items"];
	textResponseValue: string;
	fillBlankValues: Record<string, string>;
	matrixSelections: Record<string, number[]>;
	hasInteracted: boolean;
	isChecked: boolean;
	journalSavedAt: string | null;
	isCorrectAnswer: boolean;
	attemptCount: number;
	reviewedChoiceIds: Set<string>;
	newChoiceAttempt: boolean;
}

export function createAssessmentAttemptState({
	assessmentType,
	multiple,
	journal,
	restored,
	restoredIds,
	restoredRecord,
	restoredSequence,
	restoredCorrect,
}: {
	assessmentType: string;
	multiple: boolean;
	journal: boolean;
	restored: SavedAssessmentState | null;
	restoredIds: string[];
	restoredRecord: Record<string, LearnerStateValue>;
	restoredSequence: SequenceResponse["items"];
	restoredCorrect: boolean;
}): AssessmentAttemptState {
	return {
		selectedOption: assessmentType === "choice" && !multiple ? (restoredIds[0] ?? "") : "",
		choiceSelectedIds: new Set(assessmentType === "choice" && multiple ? restoredIds : []),
		hotspotSelectedIds: new Set(assessmentType === "hotspot" ? restoredIds : []),
		matchingSelections:
			assessmentType === "matching" ? (restoredRecord as Record<string, string>) : {},
		categorizeAssignments:
			assessmentType === "categorize" ? (restoredRecord as Record<string, string>) : {},
		sequenceOrder: restoredSequence,
		textResponseValue:
			assessmentType === "textResponse" && typeof restored?.answer === "string"
				? restored.answer
				: "",
		fillBlankValues:
			assessmentType === "fillBlank" ? (restoredRecord as Record<string, string>) : {},
		matrixSelections:
			assessmentType === "matrix" || assessmentType === "likert"
				? (restoredRecord as Record<string, number[]>)
				: {},
		hasInteracted: restored?.interacted ?? false,
		isChecked: restored?.checked ?? false,
		journalSavedAt: journal && restored?.checked ? readJournalSavedAt(restored.savedAt) : null,
		isCorrectAnswer: restoredCorrect,
		attemptCount: restored?.attemptCount ?? 0,
		reviewedChoiceIds: new Set(
			restored?.reviewedChoiceIds ??
				(assessmentType === "choice" && restored?.checked ? (restored.answer as string[]) : []),
		),
		newChoiceAttempt: false,
	};
}

export type AssessmentAttemptAction =
	| { type: "option-selected"; optionId: string; multiple: boolean }
	| { type: "interacted" }
	| { type: "matching-edited"; value: AssessmentAttemptState["matchingSelections"] }
	| { type: "categorize-edited"; value: AssessmentAttemptState["categorizeAssignments"] }
	| { type: "sequence-edited"; value: AssessmentAttemptState["sequenceOrder"] }
	| { type: "text-edited"; value: string; journal: boolean; reopen: boolean }
	| { type: "fill-blank-edited"; value: AssessmentAttemptState["fillBlankValues"] }
	| { type: "matrix-edited"; value: AssessmentAttemptState["matrixSelections"] }
	| { type: "hotspot-edited"; value: Set<string> }
	| { type: "submission-prepared"; savedAt?: string; reviewedChoiceIds?: string[] }
	| { type: "attempt-counted"; attemptCount: number }
	| { type: "submitted" }
	| { type: "scored"; correct: boolean }
	| {
			type: "submission-refused";
			previous: Pick<
				AssessmentAttemptState,
				"attemptCount" | "isCorrectAnswer" | "reviewedChoiceIds"
			>;
	  }
	| { type: "retry" }
	| { type: "retry-answers-reset"; sequenceOrder?: SequenceResponse["items"] }
	| { type: "start-new-choice-attempt" };

export function reduceAssessmentAttempt(
	state: AssessmentAttemptState,
	action: AssessmentAttemptAction,
): AssessmentAttemptState {
	switch (action.type) {
		case "option-selected": {
			if (!action.multiple)
				return { ...state, selectedOption: action.optionId, hasInteracted: true };
			const ids = new Set(state.choiceSelectedIds);
			if (ids.has(action.optionId)) ids.delete(action.optionId);
			else ids.add(action.optionId);
			return { ...state, choiceSelectedIds: ids, hasInteracted: true };
		}
		case "interacted":
			return state.hasInteracted ? state : { ...state, hasInteracted: true };
		case "matching-edited":
			return { ...state, matchingSelections: action.value };
		case "categorize-edited":
			return { ...state, categorizeAssignments: action.value };
		case "sequence-edited":
			return { ...state, sequenceOrder: action.value };
		case "text-edited":
			return {
				...state,
				textResponseValue: action.value,
				...(action.journal && action.reopen
					? { journalSavedAt: null, isChecked: false, attemptCount: 0 }
					: {}),
			};
		case "fill-blank-edited":
			return { ...state, fillBlankValues: action.value };
		case "matrix-edited":
			return { ...state, matrixSelections: action.value };
		case "hotspot-edited":
			return { ...state, hotspotSelectedIds: action.value };
		case "submission-prepared":
			return {
				...state,
				...(action.savedAt !== undefined ? { journalSavedAt: action.savedAt } : {}),
				...(action.reviewedChoiceIds !== undefined
					? { reviewedChoiceIds: new Set(action.reviewedChoiceIds) }
					: {}),
			};
		case "attempt-counted":
			return { ...state, attemptCount: action.attemptCount };
		case "submitted":
			return { ...state, isChecked: true };
		case "scored":
			return { ...state, isCorrectAnswer: action.correct };
		case "submission-refused":
			return { ...state, ...action.previous, isChecked: false };
		case "retry":
			return {
				...state,
				isChecked: false,
				selectedOption: "",
				choiceSelectedIds: new Set(),
				hotspotSelectedIds: new Set(),
			};
		case "retry-answers-reset":
			return {
				...state,
				matchingSelections: {},
				categorizeAssignments: {},
				...(action.sequenceOrder !== undefined ? { sequenceOrder: action.sequenceOrder } : {}),
				hasInteracted: false,
			};
		case "start-new-choice-attempt":
			return { ...state, newChoiceAttempt: true };
	}
}

export function assessmentAttemptCompleted(
	state: AssessmentAttemptState,
	canAutoScore: boolean,
	maxAttempts: number,
): boolean {
	return (
		state.isChecked && (!canAutoScore || state.isCorrectAnswer || state.attemptCount >= maxAttempts)
	);
}

export function assessmentAttemptAnswer(
	state: AssessmentAttemptState,
	assessmentType: string,
	multiple: boolean,
): LearnerStateValue {
	switch (assessmentType) {
		case "choice":
			return multiple
				? [...state.choiceSelectedIds].sort()
				: state.selectedOption
					? [state.selectedOption]
					: [];
		case "hotspot":
			return [...state.hotspotSelectedIds].sort();
		case "matching":
		case "categorize":
			return Object.fromEntries(
				Object.entries(
					assessmentType === "matching" ? state.matchingSelections : state.categorizeAssignments,
				).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
			);
		case "sequence":
			return state.sequenceOrder.map(({ id }) => id);
		case "fillBlank":
			return state.fillBlankValues;
		case "textResponse":
			return state.textResponseValue;
		case "matrix":
		case "likert":
			return state.matrixSelections;
		default:
			return null;
	}
}

export function serializeAssessmentAttempt(
	state: AssessmentAttemptState,
	options: {
		assessmentType: string;
		multiple: boolean;
		journal: boolean;
		canAutoScore: boolean;
		maxAttempts: number;
	},
): string {
	return JSON.stringify({
		version: 1,
		kind: "assessment",
		assessmentType: options.assessmentType,
		attemptCount: state.attemptCount,
		checked: state.isChecked,
		correct: state.isCorrectAnswer,
		completed: assessmentAttemptCompleted(state, options.canAutoScore, options.maxAttempts),
		interacted: state.hasInteracted,
		answer: assessmentAttemptAnswer(state, options.assessmentType, options.multiple),
		...(options.journal && state.journalSavedAt ? { savedAt: state.journalSavedAt } : {}),
		...(options.assessmentType === "choice"
			? { reviewedChoiceIds: [...state.reviewedChoiceIds] }
			: {}),
	});
}
