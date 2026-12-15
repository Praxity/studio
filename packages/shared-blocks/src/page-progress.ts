import type { PraxityBlock } from "@praxity/content-model";
import { hasSubmittedChoice } from "./choice-learner-state";

export type PageProgress = "none" | "started" | "done";

export interface PageEvidence {
	visited: boolean;
	endReached: boolean;
	seconds: number;
	requiredSeconds: number;
	checksAnswered: readonly boolean[];
}

export function isKnowledgeCheck(block: Pick<PraxityBlock, "type" | "data">): boolean {
	if (block.type === "selfCheck") return true;
	return block.type === "assessment" && block.data.assessmentType !== "textResponse";
}

export function checkAnswered(state: unknown): boolean {
	if (hasSubmittedChoice(state)) return true;
	if (!state || typeof state !== "object") return false;
	const value = state as { kind?: unknown; submitted?: unknown };
	return (
		value.kind === "self-check" &&
		typeof value.submitted === "object" &&
		(value.submitted as { shown?: unknown } | null)?.shown === true
	);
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
