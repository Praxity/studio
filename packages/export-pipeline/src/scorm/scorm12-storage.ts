import { choiceContentSignature } from "@praxity/shared-blocks/assessment-choice";
import { categorizeItems } from "@praxity/shared-blocks/assessment-saved-state";
import { compileBlockStatePolicy } from "@praxity/shared-blocks/block-state-policy";
import {
	countedRuleKey,
	isCountingRule,
	type LogicAction,
} from "@praxity/shared-blocks/logic/evaluate";
import { flattenLogicBlocks } from "@praxity/shared-blocks/logic/flatten-blocks";
import type { AssessmentBlockData, PraxityBlock } from "@praxity/shared-blocks/types";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import { SCORM2004_RESPONSE_LIMIT } from "./interaction-response.ts";
import {
	RESULT_ROOM,
	SCORM12_SUSPEND_DATA_LIMIT,
	type Scorm12CourseRecords,
	type Scorm12SuspendData,
	scorm12SavedLength,
} from "./scorm12-suspend-data";
import type { InteractionRecord } from "./types";

const BLOCK_STATE_ALLOWANCE = 512;
const ESTIMATED_WRITTEN_LENGTH = 600;
const ESTIMATED_TIMESTAMP = 1_800_000_000_000;

function sampleText(length: number, seed: number): string {
	let state = seed;
	return Array.from({ length }, () => {
		state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
		return "etaoinshrdlu "[(state >>> 16) % 13];
	}).join("");
}

type StorageUse = "pages" | "writtenAnswers" | "selfChecks" | "questions";

export interface Scorm12StorageEstimate {
	atRisk: boolean;
	estimatedLength: number;
	limit: number;
	largest?: { kind: StorageUse; count: number };
}

interface SavedRecord {
	kind: StorageUse;
	row: InteractionRecord;
	state?: object;
}

function fullAnswer(response: AssessmentBlockData["response"] | undefined): unknown {
	switch (response?.type) {
		case "matching":
			return Object.fromEntries(response.pairs.map(({ id, correctMatch }) => [id, correctMatch]));
		case "categorize":
			return Object.fromEntries(
				categorizeItems(response.categories).map(({ key, correctCategoryId }) => [
					key,
					correctCategoryId,
				]),
			);
		case "sequence":
			return response.items.map(({ id }) => id);
		case "matrix":
			return Object.fromEntries(
				response.statements.map(({ id, correctValues }) => [
					id,
					correctValues?.length
						? correctValues
						: response.scalePoints.slice(0, 1).map(({ value }) => value),
				]),
			);
	}
}

function savedQuestion(
	block: PraxityBlock,
	seed: number,
): Pick<SavedRecord, "state"> & { row?: Partial<InteractionRecord> } {
	const data = block.data as unknown as AssessmentBlockData;
	const { assessmentType, response } = data;
	const saved = (answer: unknown, correct = true) => ({
		version: 1,
		kind: "assessment",
		assessmentType,
		attemptCount: 1,
		checked: true,
		correct,
		completed: true,
		interacted: true,
		answer,
	});
	if (assessmentType === "textResponse")
		return { state: saved(sampleText(ESTIMATED_WRITTEN_LENGTH, seed), false) };
	const placed = fullAnswer(response);
	if (placed) return { state: saved(placed) };
	if (assessmentType !== "choice" || response?.type !== "choice") return {};
	const correct = response.options.filter(({ isCorrect }) => isCorrect).map(({ id }) => id);
	const answer = correct.length ? correct : response.options.slice(0, 1).map(({ id }) => id);
	const contentSignature = choiceContentSignature(data, block.data._dontKnow === true);
	return {
		row: { attemptsUsed: 1, maxAttempts: 2, contentSignature },
		state: {
			...saved(answer, correct.length > 0),
			contentSignature,
			writtenAt: ESTIMATED_TIMESTAMP,
			reviewedChoiceIds: answer,
		},
	};
}

function savedSelfCheck(block: PraxityBlock, seed: number) {
	const answer = sampleText(SCORM2004_RESPONSE_LIMIT, -seed);
	const content = block.data.content as { parts?: Array<{ id: string }> } | undefined;
	const ticked = content?.parts?.map((part) => part.id) ?? [];
	return {
		version: 1,
		kind: "self-check",
		draft: { answer, ticked, shown: false },
		submitted: { answer, ticked, shown: true, contentRevision: `sha256:${"0".repeat(64)}` },
	};
}

export function estimateScorm12Storage(course: { blocks: PraxityBlock[] }): Scorm12StorageEstimate {
	const shown = splitBlocksIntoPages(course.blocks, "");
	const pages = shown.map(({ id }) => id);
	const blocks = shown.flatMap((page) => page.blocks);
	const policy = compileBlockStatePolicy(blocks);
	const { countedRuleKeys = [], boundedVariableNames = [] } = scorm12SavedIds(blocks, []);
	const ones = (names: string[]) => Object.fromEntries(names.map((name) => [name, 1]));
	const saved = flattenLogicBlocks(blocks).flatMap((block, index): SavedRecord[] => {
		const row = { id: block.id, response: "", timestamp: ESTIMATED_TIMESTAMP };
		if (block.type === "selfCheck" && policy[block.id] === "lms")
			return [{ kind: "selfChecks", row, state: savedSelfCheck(block, index + 1) }];
		if (
			block.type !== "assessmentGroup" &&
			!(block.type === "assessment" && block.data.private !== true)
		)
			return [];
		const question = savedQuestion(block, index + 1);
		return [
			{
				kind: block.data.assessmentType === "textResponse" ? "writtenAnswers" : "questions",
				row: { ...row, correct: true, score: 100, ...question.row },
				state: question.state,
			},
		];
	});
	const measure = (without?: StorageUse) => {
		const kept = saved.filter(({ kind }) => kind !== without);
		const measured = kept.filter(({ state }) => state);
		const states = measured.map(({ row, state }) => [row.id, state]);
		const attempt: Scorm12SuspendData = {
			visitedPages: without === "pages" ? [] : pages,
			interactions: measured.map(({ row }) => row),
			...(states.length || countedRuleKeys.length || boundedVariableNames.length
				? {
						custom: JSON.stringify({
							...(states.length ? { blockState: Object.fromEntries(states) } : {}),
							...(countedRuleKeys.length ? { r: ones(countedRuleKeys) } : {}),
							...(boundedVariableNames.length ? { v: ones(boundedVariableNames) } : {}),
						}),
					}
				: {}),
		};
		const room = BLOCK_STATE_ALLOWANCE + (kept.length - measured.length) * RESULT_ROOM;
		try {
			return scorm12SavedLength(attempt, room);
		} catch (error) {
			if (!(error instanceof Error) || !error.message.includes("ESCORM12STORAGE")) throw error;
			return JSON.stringify(attempt).length + room;
		}
	};
	const estimatedLength = measure();
	const atRisk = estimatedLength > SCORM12_SUSPEND_DATA_LIMIT;
	const counts = {
		pages: pages.length,
		writtenAnswers: saved.filter(({ kind }) => kind === "writtenAnswers").length,
		selfChecks: saved.filter(({ kind }) => kind === "selfChecks").length,
		questions: saved.filter(({ kind }) => kind === "questions").length,
	};
	const [largest] = atRisk
		? (Object.keys(counts) as StorageUse[])
				.map((kind) => ({ kind, count: counts[kind], rest: measure(kind) }))
				.sort((a, b) => a.rest - b.rest)
		: [];
	return {
		atRisk,
		estimatedLength,
		limit: SCORM12_SUSPEND_DATA_LIMIT,
		...(largest ? { largest: { kind: largest.kind, count: largest.count } } : {}),
	};
}

export function scorm12SavedIds(
	blocks: PraxityBlock[],
	requiredIds: string[],
): Omit<Scorm12CourseRecords, "pageIdMap" | "deckGateIds"> {
	const required = new Set(requiredIds);
	const countedRuleKeys: string[] = [];
	const boundedVariableNames = new Set<string>();
	for (const { id, type, data } of flattenLogicBlocks(blocks)) {
		if (type === "assessmentGroup" && required.has(id) && data.mode !== "oneOf")
			for (const member of data.memberBlockIds as string[]) required.add(member);
		if (type === "logic" && isCountingRule((data.actions ?? []) as LogicAction[]))
			countedRuleKeys.push(countedRuleKey(id));
		if (type === "variable" && data.dataType !== "text")
			boundedVariableNames.add(String(data.variableName));
	}
	return {
		...(required.size ? { requiredResultIds: [...required] } : {}),
		...(countedRuleKeys.length ? { countedRuleKeys } : {}),
		...(boundedVariableNames.size ? { boundedVariableNames: [...boundedVariableNames] } : {}),
	};
}
