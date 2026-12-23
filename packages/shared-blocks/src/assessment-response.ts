import { htmlToPlainText } from "./sanitize";

export function assessmentSubmissionOutcome(input: {
	isCorrect?: boolean;
	unknown: boolean;
	graded: boolean;
	points: number;
}): { correct?: boolean; score?: number } {
	if (input.isCorrect === undefined) return { correct: input.unknown ? false : undefined };
	return {
		correct: input.isCorrect,
		score: input.graded ? (input.isCorrect ? input.points : 0) : undefined,
	};
}

export function assessmentResponseDetail(input: {
	blockId: string;
	responseText: string;
	stemPlainText: string;
	reportTitle?: string;
	descriptionHtml: string;
	language: string;
	assessmentType: string;
	contentSignature?: string;
	choiceDefinition?: unknown;
	selectedOptionIds?: readonly string[];
	matchingTargets?: number[];
	correct?: boolean;
	score?: number;
	unknown: boolean;
	attemptsUsed: number;
	maxAttempts: number;
	graded: boolean;
	canAutoScore?: boolean;
	points: number;
}) {
	return {
		blockId: input.blockId,
		responseText: input.responseText,
		questionText: [
			input.stemPlainText || input.reportTitle,
			input.assessmentType === "textResponse" ? htmlToPlainText(input.descriptionHtml) : "",
		]
			.filter(Boolean)
			.join(" ")
			.replace(/\s+/gu, " ")
			.trim(),
		language: input.language,
		assessmentType: input.assessmentType,
		...(input.contentSignature ? { contentSignature: input.contentSignature } : {}),
		choiceDefinition: input.choiceDefinition,
		...(input.selectedOptionIds ? { selectedOptionIds: input.selectedOptionIds } : {}),
		matchingTargets: input.matchingTargets,
		correct: input.correct,
		...(input.unknown ? { result: "neutral" } : {}),
		submitted: true,
		attemptsUsed: input.attemptsUsed,
		maxAttempts: input.maxAttempts,
		score: input.score,
		maxScore: input.graded && input.canAutoScore ? input.points : undefined,
	};
}
