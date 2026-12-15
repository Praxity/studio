import type { PraxityBlock } from "@praxity/content-model";
import {
	type ChoiceDependencyView,
	choiceDependencyStatus,
	hasSubmittedChoice,
} from "./choice-learner-state";
import { readSelfCheckField, type SelfCheckConsumers } from "./self-check-consumers";

export type PageProgress = "none" | "started" | "done";

export interface PageEvidence {
	visited: boolean;
	endReached: boolean;
	seconds: number;
	requiredSeconds: number;
	checksAnswered: readonly boolean[];
}

export interface ProgressCheckReaders {
	choices: ChoiceDependencyView;
	selfChecks?: Pick<SelfCheckConsumers, "read">;
}

export function isProgressCheck(block: Pick<PraxityBlock, "type" | "data">): boolean {
	if (block.type === "selfCheck") return true;
	return block.type === "assessment" && block.data.assessmentType !== "textResponse";
}

export function checkAnswered(id: string, readers: ProgressCheckReaders): boolean {
	const selfCheck = readSelfCheckField(readers.selfChecks, id, "isAttempted");
	if (selfCheck !== undefined) return selfCheck;
	const { choices } = readers;
	if (Object.hasOwn(choices.questions, id) || Object.hasOwn(choices.groups ?? {}, id))
		return choiceDependencyStatus(id, choices) === "current";
	return hasSubmittedChoice(choices.readState(id));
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
