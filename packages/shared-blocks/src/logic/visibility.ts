import type { PraxityBlock } from "../types";
import { flattenLogicBlocks } from "./flatten-blocks";

export interface VisibilityBlock {
	id: string;
	type: string;
	name?: string;
	data?: Record<string, unknown>;
	logicScope?: string;
}

export function isHidden(data: Record<string, unknown>): boolean {
	return data.hide === true || data.hidden === true;
}

export function startsHidden(data: Record<string, unknown>): boolean {
	return (typeof data.visible === "string" && data.visible.trim().length > 0) || isHidden(data);
}

function headingLevel(block: VisibilityBlock): number | null {
	if (block.type !== "heading") return null;
	const level = Number(block.data?.level ?? 2);
	return Number.isFinite(level) ? level : 2;
}

export function hiddenWithSections<T extends VisibilityBlock>(
	blocks: readonly T[],
	hiddenAtStart: (block: T) => boolean,
): Set<string> {
	const hidden = new Set<string>();
	const hiddenLevels = new Map<string, number>();
	for (const block of blocks) {
		if (block.type === "pageBreak") hiddenLevels.clear();
		const scope = block.logicScope ?? "root";
		const level = headingLevel(block);
		if (level !== null && level <= (hiddenLevels.get(scope) ?? 0)) hiddenLevels.delete(scope);
		const isHidden = hiddenAtStart(block);
		if (isHidden && level !== null && !block.data?._titleOf && !hiddenLevels.has(scope))
			hiddenLevels.set(scope, level);
		if (isHidden || hiddenLevels.has(scope)) hidden.add(block.id);
	}
	return hidden;
}

export function initiallyHiddenBlockIds(blocks: readonly PraxityBlock[]): Set<string> {
	return hiddenWithSections(
		flattenLogicBlocks(blocks),
		(block) =>
			block.type === "logic" ||
			block.type === "variable" ||
			block.visible === false ||
			startsHidden(block.data ?? {}),
	);
}

export function authorHiddenBlockIds(blocks: readonly PraxityBlock[]): Set<string> {
	return hiddenWithSections(
		flattenLogicBlocks(blocks),
		(block) => block.visible === false || isHidden(block.data ?? {}),
	);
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
	const target = blocks[targetIndex];
	const level = target && !target.data?._titleOf ? headingLevel(target) : null;
	if (level === null) {
		const title = blocks.find((block) => block.data?._titleOf === targetId);
		return title ? [title.id, targetId] : [targetId];
	}
	const scope = target.logicScope ?? "root";
	const ids = [targetId];
	for (const block of blocks.slice(targetIndex + 1)) {
		const blockScope = block.logicScope ?? "root";
		const sameScope = blockScope === scope;
		if (!sameScope && !blockScope.startsWith(`${scope}/`)) break;
		const nextLevel = sameScope ? headingLevel(block) : null;
		if (nextLevel !== null && nextLevel <= level) break;
		ids.push(block.id);
	}
	return ids;
}

export function resolveShownBlockIds<T extends VisibilityBlock>(
	blocks: readonly T[],
	ref: string,
	hiddenItself: (block: T) => boolean,
): string[] {
	const targetId = resolveBlockRef(blocks, ref);
	const ids = resolveBlockTargetIds(blocks, ref);
	const hidden = hiddenWithSections(
		blocks.filter(({ id }) => ids.includes(id)),
		(block) => block.id !== targetId && block.data?._titleOf !== targetId && hiddenItself(block),
	);
	return ids.filter((id) => !hidden.has(id));
}

export function unseenBlockIds(blocks: readonly PraxityBlock[]): Set<string> {
	const unseen = initiallyHiddenBlockIds(blocks);
	for (const block of flattenLogicBlocks(blocks)) {
		if (!unseen.has(block.id)) continue;
		for (const child of flattenLogicBlocks([block])) unseen.add(child.id);
	}
	return unseen;
}
