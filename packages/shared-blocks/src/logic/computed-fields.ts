import type { BLOCK_FIELDS } from "@praxity/content-model/block-fields";

export interface ComputedFieldValues {
	[fieldName: string]: string | number | boolean;
}

type ComputedBlockType = Exclude<keyof typeof BLOCK_FIELDS, "selfCheck">;

const computers: {
	[Type in ComputedBlockType]: (
		blockEl: Element,
	) => Record<(typeof BLOCK_FIELDS)[Type][number], string | number | boolean>;
} = {
	checklist: (el) => {
		const items = el.querySelectorAll("[data-checklist-item]");
		const checked = el.querySelectorAll("[data-checklist-item][data-checked]");
		const selectedLabels: string[] = [];
		for (let i = 0; i < checked.length; i++) {
			selectedLabels.push(checked[i].textContent ?? "");
		}
		return {
			isAttempted: checked.length > 0,
			isCompleted: items.length > 0 && checked.length === items.length,
			completedCount: checked.length,
			allChecked: items.length > 0 && checked.length === items.length,
			selectedOptions: selectedLabels.join(","),
		};
	},
	rating: (el) => {
		const val = Number(el.getAttribute("data-rating-value") ?? 0);
		return {
			isAttempted: el.getAttribute("data-rating-value") !== null,
			isCompleted: el.getAttribute("data-rating-value") !== null,
			ratingScore: val,
			value: val,
		};
	},
	signature: (el) => {
		const s = el.getAttribute("data-signed") === "true";
		return {
			isAttempted: s,
			isCompleted: s,
			isSigned: s,
			signed: s,
		};
	},
	assessment: (el) => {
		const score = Number(el.getAttribute("data-score") ?? 0);
		const passed = el.getAttribute("data-passed") === "true";
		const selectedOption = el.getAttribute("data-selected-option") ?? "";
		const result = el.getAttribute("data-result") ?? "";
		return {
			isAttempted: el.getAttribute("data-attempted") === "true",
			isCompleted: el.getAttribute("data-completed") === "true",
			score,
			passed,
			selectedOption,
			result,
			isCorrect: result === "correct" || passed,
		};
	},
	card: (el) => ({
		isAttempted: el.getAttribute("data-attempted") === "true",
		isCompleted: el.getAttribute("data-completed") === "true",
		flippedPercentage: Number(el.getAttribute("data-flipped-percentage") ?? 0),
		flippedCount: Number(el.getAttribute("data-flipped-count") ?? 0),
	}),
};

export function computeBlockFields(blockType: string, blockEl: Element): ComputedFieldValues {
	return Object.hasOwn(computers, blockType)
		? computers[blockType as ComputedBlockType](blockEl)
		: {};
}
