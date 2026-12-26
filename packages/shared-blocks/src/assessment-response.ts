import { DONT_KNOW } from "learning-patterns/patterns/dont-know/logic.js";
import { optionReport } from "./assessment-content";
import { categorizeItems } from "./assessment-saved-state";
import { interpolate, type LearnerStrings } from "./i18n/strings";
import type { LearnerStateValue } from "./learner-state";
import { accessibleNameText, htmlToPlainText } from "./sanitize";
import type {
	AssessmentBlockData,
	ChoiceResponse,
	HotspotResponse,
	MatchingResponse,
} from "./types";

const SHORTEST_LABEL = 12;

type AnswerStrings = Pick<LearnerStrings, "categoryChoiceFor" | "dontKnow" | "hotspotLabel">;
type Cut = (label: string, comparing?: boolean) => string;
type Entry = (cut: Cut) => string;

export function matchingOptions(
	pairs: MatchingResponse["pairs"],
	distractors: MatchingResponse["distractors"],
) {
	const options = pairs.map((pair) => pair.correctMatch).filter(Boolean);
	const extra = Array.isArray(distractors)
		? distractors.filter((value): value is string => typeof value === "string")
		: [];
	return [...new Set([...options, ...extra])];
}

function cutText(text: string, max: number): string {
	if (text.length <= max) return text;
	let end = max - 1;
	while (
		end > 0 &&
		(text[end - 1] === "\u200d" ||
			/(?:^|\P{RI})(?:\p{RI}{2})*\p{RI}$/u.test(text.slice(0, end)) ||
			/^(?:\p{M}|\p{Emoji_Modifier}|\u200d|[\udc00-\udfff])/u.test(text.slice(end)))
	)
		end--;
	return `${text.slice(0, end).trimEnd()}…`;
}

function labelNames(
	labels: readonly (string | undefined)[],
	unnamed: (position: number) => string = String,
): Entry[] {
	const names = labels.map((label, index) => label?.trim() || unnamed(index + 1));
	return names.map((name, index) => (cut) => {
		const repeated = names.some(
			(other, place) => place !== index && cut(other, true) === cut(name, true),
		);
		return repeated ? `${cut(name)} (${index + 1})` : cut(name);
	});
}

function answerEntries(
	response: NonNullable<AssessmentBlockData["response"]>,
	answer: LearnerStateValue,
	strings: AnswerStrings,
): Entry[] {
	const chosen = answer as Record<string, string>;
	const pair =
		(item: Entry, category: Entry): Entry =>
		(cut) =>
			interpolate(strings.categoryChoiceFor, { item: item(cut), category: category(cut) });
	switch (response.type) {
		case "choice": {
			const names = labelNames(
				response.options.map(
					(option) => optionReport(option as unknown as Record<string, unknown>).label,
				),
			);
			const selected = answer as string[];
			return selected.includes(DONT_KNOW)
				? [() => strings.dontKnow]
				: names.filter((_, index) => selected.includes(response.options[index].id));
		}
		case "matching": {
			const prompts = labelNames(response.pairs.map(({ prompt }) => accessibleNameText(prompt)));
			const options = matchingOptions(response.pairs, response.distractors);
			const matches = labelNames(options.map(accessibleNameText));
			return response.pairs.flatMap(({ id }, index) => {
				const match = options.indexOf(chosen[id]);
				return match < 0 ? [] : [pair(prompts[index], matches[match])];
			});
		}
		case "categorize": {
			const items = categorizeItems(response.categories);
			const names = labelNames(items.map(({ text }) => accessibleNameText(text)));
			const categories = labelNames(response.categories.map(({ name }) => name));
			return items.flatMap(({ key }, index) => {
				const category = response.categories.findIndex(({ id }) => id === chosen[key]);
				return category < 0 ? [] : [pair(names[index], categories[category])];
			});
		}
		case "matrix": {
			const statements = labelNames(
				response.statements.map(({ text }) => accessibleNameText(text)),
			);
			const scale = labelNames(response.scalePoints.map(({ label }) => label));
			return response.statements.flatMap(({ id }, index) => {
				const values = (answer as Record<string, number[]>)[id] ?? [];
				const points = scale.filter((_, point) =>
					values.includes(response.scalePoints[point].value),
				);
				return points.length
					? [pair(statements[index], (cut) => points.map((point) => point(cut)).join(", "))]
					: [];
			});
		}
		case "sequence": {
			const names = labelNames(response.items.map(({ label }) => accessibleNameText(label)));
			return (answer as string[]).map((id, position) => (cut) => {
				const item = response.items.findIndex((candidate) => candidate.id === id);
				return `${position + 1}. ${names[item](cut)}`;
			});
		}
		case "fillBlank":
			return response.blanks.flatMap(({ id }, index) => {
				const value = chosen[id]?.replace(/\s+/gu, " ").trim();
				return value ? [(cut: Cut) => `${index + 1}. ${cut(value)}`] : [];
			});
		case "hotspot": {
			const spots =
				response.hotspots ??
				(response as unknown as { regions?: HotspotResponse["hotspots"] }).regions ??
				[];
			const names = labelNames(
				spots.map(({ label }) => label),
				(index) => interpolate(strings.hotspotLabel, { index }),
			);
			return spots.flatMap(({ id }, index) =>
				(answer as string[]).includes(id) ? [names[index]] : [],
			);
		}
		default:
			return [];
	}
}

function joinEntries(entries: readonly Entry[], longest: number, numberCutLabels = true): string {
	const cut: Cut = (label, comparing) =>
		comparing && !numberCutLabels ? label : cutText(label, longest);
	return entries.map((entry) => entry(cut)).join(" | ");
}

function shortenEntries(entries: readonly Entry[], limit: number, numberCutLabels: boolean) {
	let text = joinEntries(entries, Number.POSITIVE_INFINITY);
	for (
		let longest = limit;
		text.length > limit && longest >= SHORTEST_LABEL;
		longest = Math.floor(longest * 0.9)
	)
		text = joinEntries(entries, longest, numberCutLabels);
	return text;
}

export function choiceAnswerText(
	response: ChoiceResponse,
	answer: readonly string[],
	strings: AnswerStrings,
	limit: number,
): string | null {
	const everyOption = answerEntries(
		response,
		response.options.map(({ id }) => id),
		strings,
	);
	return response.selectionMode === "multiple" &&
		joinEntries(everyOption, SHORTEST_LABEL).length > limit
		? null
		: assessmentAnswerText(response, [...answer], strings, limit);
}

export function assessmentAnswerText(
	response: NonNullable<AssessmentBlockData["response"]>,
	answer: LearnerStateValue,
	strings: AnswerStrings,
	limit = Number.POSITIVE_INFINITY,
): string {
	const entries = answerEntries(response, answer, strings);
	const numbered = shortenEntries(entries, limit, true);
	return numbered.length > limit ? cutText(shortenEntries(entries, limit, false), limit) : numbered;
}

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
	answerInWords?: boolean;
	stemPlainText: string;
	reportTitle?: string;
	descriptionHtml: string;
	language: string;
	assessmentType: string;
	contentSignature?: string;
	choiceDefinition?: unknown;
	selectedOptionIds?: readonly string[];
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
		...(input.answerInWords ? { answerInWords: true } : {}),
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
		correct: input.correct,
		...(input.unknown ? { result: "neutral" } : {}),
		submitted: true,
		attemptsUsed: input.attemptsUsed,
		maxAttempts: input.maxAttempts,
		score: input.score,
		maxScore: input.graded && input.canAutoScore ? input.points : undefined,
	};
}
