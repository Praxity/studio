import { assessmentStatePolicy } from "@praxity/content-model";
import { normalizeHeadingLevel } from "../heading-styles";
import type { PraxityBlock } from "../types";
import {
	compareValues,
	type LogicAction,
	type LogicConditions,
	type LogicRule,
	normalizeAction,
} from "./evaluate";
import { flattenLogicBlocks, type ScopedLogicBlock } from "./flatten-blocks";

export interface VisibilityBlock {
	id: string;
	type: string;
	name?: string;
	data?: Record<string, unknown>;
	logicScope?: string;
}

export function startsHidden(data: Record<string, unknown>): boolean {
	return (
		(typeof data.visible === "string" && data.visible.trim().length > 0) ||
		data.hide === true ||
		data.hidden === true
	);
}

export function initiallyHiddenBlockIds(blocks: readonly PraxityBlock[]): Set<string> {
	const hidden = new Set<string>();
	const hiddenHeadingLevels = new Map<string, number>();
	for (const block of flattenLogicBlocks(blocks)) {
		let hiddenHeadingLevel = hiddenHeadingLevels.get(block.logicScope) ?? null;
		const data =
			block.data && typeof block.data === "object" && !Array.isArray(block.data) ? block.data : {};
		const headingLevel =
			block.type === "heading"
				? normalizeHeadingLevel(typeof data.level === "number" ? data.level : 2, 2)
				: null;
		if (
			hiddenHeadingLevel !== null &&
			headingLevel !== null &&
			headingLevel <= hiddenHeadingLevel
		) {
			hiddenHeadingLevel = null;
			hiddenHeadingLevels.delete(block.logicScope);
		}
		const metadata = block.type === "logic" || block.type === "variable";
		const hiddenAtStart = block.visible === false || startsHidden(data);
		if (hiddenAtStart && headingLevel !== null) {
			hiddenHeadingLevel = headingLevel;
			hiddenHeadingLevels.set(block.logicScope, headingLevel);
		}
		if (metadata || hiddenAtStart || hiddenHeadingLevel !== null) hidden.add(block.id);
	}
	return hidden;
}

export function resolveBlockRef(blocks: readonly VisibilityBlock[], ref: string): string {
	const normalized = ref.startsWith("@") ? ref.slice(1) : ref;
	return (
		blocks.find(
			(block) =>
				block.id === normalized || block.name === normalized || block.data?.name === normalized,
		)?.id ?? normalized
	);
}

export function resolveBlockTargetIds(blocks: readonly VisibilityBlock[], ref: string): string[] {
	const targetId = resolveBlockRef(blocks, ref);
	const targetIndex = blocks.findIndex((block) => block.id === targetId);
	if (targetIndex < 0 || blocks[targetIndex].type !== "heading") return [targetId];
	const rawLevel = Number(blocks[targetIndex].data?.level ?? 2);
	const level = Number.isFinite(rawLevel) ? rawLevel : 2;
	const scope = blocks[targetIndex].logicScope ?? "root";
	const ids = [targetId];
	for (let index = targetIndex + 1; index < blocks.length; index++) {
		const block = blocks[index];
		const blockScope = block.logicScope ?? "root";
		const sameScope = blockScope === scope;
		if (!sameScope && !blockScope.startsWith(`${scope}/`)) break;
		if (sameScope && block.type === "heading") {
			const rawNextLevel = Number(block.data?.level ?? 2);
			const nextLevel = Number.isFinite(rawNextLevel) ? rawNextLevel : 2;
			if (nextLevel <= level) break;
		}
		ids.push(block.id);
	}
	return ids;
}

const unanswered = {
	isAttempted: false,
	isCompleted: false,
	isCorrect: false,
	passed: false,
	score: 0,
	result: "",
};

function finishedStates(block: VisibilityBlock | undefined): Record<string, unknown>[] {
	const done = { isAttempted: true, isCompleted: true };
	const data = block?.data ?? {};
	switch (block?.type) {
		case "selfCheck":
			return [done];
		case "signature":
			return [{ ...done, isSigned: true, signed: true }];
		case "checklist":
			return [{ ...done, allChecked: true, completedCount: (data.items as unknown[]).length }];
		case "card": {
			const backs = (data.items as { back?: unknown[] }[]).filter(({ back }) => back?.length);
			return [{ ...done, flippedPercentage: 100, flippedCount: backs.length }];
		}
		case "rating":
			return Array.from({ length: Number(data.maxValue) }, (_, index) => ({
				...done,
				value: index + 1,
				ratingScore: index + 1,
			}));
		case "assessment": {
			const right = { ...done, isCorrect: true, passed: true, score: 100, result: "correct" };
			const wrong = { ...unanswered, ...done, result: "incorrect" };
			const policy = data as Parameters<typeof assessmentStatePolicy>[0];
			return assessmentStatePolicy(policy, true).maxAttempts === Infinity
				? [right]
				: [right, wrong];
		}
		default:
			return [{}];
	}
}

export function findRuleHidingQuestions(
	blocks: readonly ScopedLogicBlock[],
	questionIds: readonly string[],
): string | undefined {
	const keepsResult = ({ source, field = "", comparison, value }: LogicRule) => {
		if (!source.startsWith("block:")) return true;
		const id = resolveBlockRef(blocks, source.slice(6));
		const states: Record<string, unknown>[] = questionIds.includes(id)
			? [unanswered]
			: finishedStates(blocks.find((block) => block.id === id));
		return !states.some((state) => compareValues(state[field], comparison, value));
	};
	const hiddenBy = new Map<string, Set<string>>();
	for (const block of blocks) {
		if (block.type !== "logic") continue;
		const { conditions, actions } = block.data as {
			conditions?: LogicConditions;
			actions?: LogicAction[];
		};
		const rules = conditions?.rules ?? [];
		if (
			!rules.length ||
			(conditions?.operator === "or" ? rules.every(keepsResult) : rules.some(keepsResult))
		)
			continue;
		const key = JSON.stringify(conditions);
		const hidden = hiddenBy.get(key) ?? new Set();
		hiddenBy.set(key, hidden);
		const targets = (actions ?? [])
			.map(normalizeAction)
			.flatMap((action) => (action?.type === "hide" ? action.targets : []))
			.flatMap((target) => resolveBlockTargetIds(blocks, target));
		for (const child of flattenLogicBlocks(blocks.filter(({ id }) => targets.includes(id))))
			hidden.add(child.id);
		if (questionIds.every((id) => hidden.has(id))) return block.id;
	}
	return undefined;
}
