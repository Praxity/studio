import type { PraxityBlock } from "@praxity/content-model";
import { admitSavedAssessmentState } from "./assessment-saved-state";
import {
	type ChoiceDependencyView,
	choiceAttemptedForCurrentContent,
} from "./choice-learner-state";
import { readSelfCheckField, type SelfCheckConsumers } from "./self-check-consumers";
import type { AssessmentBlockData } from "./types";

export type PageProgress = "none" | "started" | "done";

export interface PageEvidence {
	visited: boolean;
	endReached: boolean;
	seconds: number;
	requiredSeconds: number;
	checksAnswered: readonly boolean[];
}

export interface ProgressCheckReaders {
	block(id: string): Pick<PraxityBlock, "type" | "data"> | undefined;
	choices: ChoiceDependencyView;
	selfChecks?: Pick<SelfCheckConsumers, "read">;
}

const PROGRESS_QUESTION_TYPES = new Set([
	"choice",
	"fillBlank",
	"matching",
	"sequence",
	"categorize",
	"hotspot",
	"matrix",
	"likert",
]);

function questionType(block: Pick<PraxityBlock, "type" | "data">): string | undefined {
	return block.type === "assessment"
		? String((block.data as { assessmentType?: unknown }).assessmentType ?? "choice")
		: undefined;
}

export function isProgressCheck(block: Pick<PraxityBlock, "type" | "data">): boolean {
	if (block.type === "selfCheck") return true;
	return PROGRESS_QUESTION_TYPES.has(questionType(block) ?? "");
}

export function checkAnswered(id: string, readers: ProgressCheckReaders): boolean {
	const block = readers.block(id);
	if (!block || !isProgressCheck(block)) return false;
	if (block.type === "selfCheck")
		return readSelfCheckField(readers.selfChecks, id, "isAttempted") === true;
	const type = questionType(block) ?? "choice";
	if (type === "choice") return choiceAttemptedForCurrentContent(id, readers.choices);
	const saved = admitSavedAssessmentState(
		readers.choices.readState(id),
		type,
		block.data.response as AssessmentBlockData["response"],
	);
	return (saved?.attemptCount ?? 0) > 0;
}

export function requiredSeconds(minutes: number): number {
	return Math.min(240, Math.max(20, Math.round(minutes * 21)));
}

export function pageState(evidence: PageEvidence): PageProgress {
	if (
		evidence.endReached &&
		evidence.seconds >= evidence.requiredSeconds &&
		evidence.checksAnswered.every(Boolean)
	)
		return "done";
	return evidence.visited ? "started" : "none";
}
