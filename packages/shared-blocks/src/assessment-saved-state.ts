import { validFillBlankSelections } from "@praxity/content-model";
import type { SavedAssessmentState } from "./learner-state";
import type {
	AssessmentBlockData,
	CategorizeResponse,
	FillBlankResponse,
	HotspotResponse,
	MatchingResponse,
	MatrixResponse,
	SequenceResponse,
	TextResponseConfig,
} from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringRecord(value: unknown, validKeys: Set<string>): value is Record<string, string> {
	return (
		isRecord(value) &&
		Object.entries(value).every(([key, item]) => validKeys.has(key) && typeof item === "string")
	);
}

export interface CategorizeItem {
	key: string;
	nodeId?: string;
	index: number;
	text: string;
	correctCategoryId: string;
}

export function categorizeItems(categories: CategorizeResponse["categories"]): CategorizeItem[] {
	const occurrences = new Map<string, number>();
	let index = 0;
	return categories.flatMap((category) =>
		category.items.map((text, itemIndex) => {
			const occurrence = occurrences.get(text) ?? 0;
			occurrences.set(text, occurrence + 1);
			return {
				key: JSON.stringify([text, occurrence]),
				nodeId: (category as { itemIds?: string[] }).itemIds?.[itemIndex],
				index: index++,
				text,
				correctCategoryId: category.id,
			};
		}),
	);
}

export function admitSavedAssessmentState(
	value: unknown,
	assessmentType: string,
	response: AssessmentBlockData["response"],
): SavedAssessmentState | null {
	if (
		!isRecord(value) ||
		value.version !== 1 ||
		value.kind !== "assessment" ||
		value.assessmentType !== assessmentType ||
		!Number.isSafeInteger(value.attemptCount) ||
		(value.attemptCount as number) < 0 ||
		typeof value.checked !== "boolean" ||
		typeof value.correct !== "boolean" ||
		typeof value.completed !== "boolean" ||
		typeof value.interacted !== "boolean"
	) {
		return null;
	}

	const answer = value.answer;
	switch (assessmentType) {
		case "hotspot": {
			const hotspotResponse = response as HotspotResponse | undefined;
			const validIds = new Set(
				(
					hotspotResponse?.hotspots ??
					(hotspotResponse as unknown as { regions?: HotspotResponse["hotspots"] })?.regions ??
					[]
				).map(({ id }) => id),
			);
			if (
				!Array.isArray(answer) ||
				!answer.every((id) => typeof id === "string" && validIds.has(id)) ||
				new Set(answer).size !== answer.length ||
				((hotspotResponse?.selectionMode ?? "single") === "single" && answer.length > 1)
			) {
				return null;
			}
			break;
		}
		case "matching": {
			const matching = response as MatchingResponse | undefined;
			const pairs = matching?.pairs ?? [];
			const validKeys = new Set(pairs.map(({ id }) => id));
			const validValues = new Set([
				...pairs.map(({ correctMatch }) => correctMatch),
				...(matching?.distractors ?? []),
			]);
			if (
				!isStringRecord(answer, validKeys) ||
				!Object.values(answer).every((item) => validValues.has(item)) ||
				(value.checked && Object.keys(answer).length !== validKeys.size)
			) {
				return null;
			}
			break;
		}
		case "sequence": {
			const itemIds = (response as SequenceResponse | undefined)?.items?.map(({ id }) => id) ?? [];
			if (
				!Array.isArray(answer) ||
				answer.length !== itemIds.length ||
				!answer.every((id) => typeof id === "string" && itemIds.includes(id)) ||
				new Set(answer).size !== answer.length
			) {
				return null;
			}
			break;
		}
		case "categorize": {
			const categories = (response as CategorizeResponse | undefined)?.categories ?? [];
			const validKeys = new Set(categorizeItems(categories).map(({ key }) => key));
			const validValues = new Set(categories.map(({ id }) => id));
			if (
				!isStringRecord(answer, validKeys) ||
				!Object.values(answer).every((item) => validValues.has(item)) ||
				(value.checked && Object.keys(answer).length !== validKeys.size)
			) {
				return null;
			}
			break;
		}
		case "fillBlank": {
			const config = response as FillBlankResponse | undefined;
			if (!config || !validFillBlankSelections(config, {})) return null;
			const validKeys = new Set(config.blanks.map(({ id }) => id));
			if (
				!isStringRecord(answer, validKeys) ||
				!validFillBlankSelections(response as FillBlankResponse, answer) ||
				(value.checked &&
					(Object.keys(answer).length !== validKeys.size ||
						Object.values(answer).some((item) => !item.trim())))
			) {
				return null;
			}
			break;
		}
		case "textResponse": {
			const config = response as TextResponseConfig | undefined;
			if (
				typeof answer !== "string" ||
				(config?.maxLength !== undefined && answer.length > config.maxLength)
			) {
				return null;
			}
			break;
		}
		case "matrix":
		case "likert": {
			const matrix = response as MatrixResponse | undefined;
			const validKeys = new Set((matrix?.statements ?? []).map(({ id }) => id));
			const validValues = new Set((matrix?.scalePoints ?? []).map(({ value: item }) => item));
			const entries = isRecord(answer) ? Object.entries(answer) : [];
			if (
				!isRecord(answer) ||
				validKeys.size === 0 ||
				(value.checked && entries.length !== validKeys.size) ||
				!entries.every(
					([key, values]) =>
						validKeys.has(key) &&
						Array.isArray(values) &&
						(!value.checked || values.length > 0) &&
						values.every((item) => typeof item === "number" && validValues.has(item)) &&
						new Set(values).size === values.length &&
						(matrix?.selectionMode === "multiple" || values.length === 1),
				)
			) {
				return null;
			}
			break;
		}
		case "fileUpload":
			if (answer !== null) return null;
			break;
		default:
			return null;
	}

	return value as unknown as SavedAssessmentState;
}
