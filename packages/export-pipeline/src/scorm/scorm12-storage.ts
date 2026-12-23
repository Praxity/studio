import { choiceContentSignature } from "@praxity/shared-blocks/assessment-choice";
import { categorizeItems } from "@praxity/shared-blocks/assessment-saved-state";
import { compileBlockStatePolicy } from "@praxity/shared-blocks/block-state-policy";
import type {
	ChoiceStateFacts,
	ChoiceStateQuestion,
} from "@praxity/shared-blocks/choice-state-facts";
import { flattenLogicBlocks } from "@praxity/shared-blocks/logic/flatten-blocks";
import type {
	AssessmentBlockData,
	ChoiceResponse,
	PraxityBlock,
} from "@praxity/shared-blocks/types";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import {
	SCORM12_SUSPEND_DATA_LIMIT,
	type Scorm12SuspendData,
	serializeScorm12SuspendData,
} from "./api/scorm12.ts";
import { SCORM2004_RESPONSE_LIMIT } from "./api/scorm2004.ts";
import {
	ESTIMATED_TIMESTAMP,
	SCORM12_RESPONSE_LIMIT,
	sampleNumbers,
	serializeScorm12CompactSuspendData,
} from "./scorm12-suspend-data";

const BLOCK_STATE_ALLOWANCE = 512;

const ESTIMATED_RESPONSE_LENGTH = 32;
const ESTIMATED_WRITTEN_LENGTH = 600;

function finishedChoice(
	contentSignature: string | undefined,
	answer: readonly string[],
	correct: boolean,
) {
	return {
		version: 1,
		kind: "assessment",
		assessmentType: "choice",
		contentSignature,
		writtenAt: ESTIMATED_TIMESTAMP,
		attemptCount: 1,
		checked: true,
		correct,
		completed: true,
		interacted: true,
		answer,
		reviewedChoiceIds: answer,
	};
}

export interface Scorm12StorageEstimate {
	atRisk: boolean;
	estimatedLength: number;
	limit: number;
	reportingSelfCheckCount: number;
}

export function estimateScorm12Storage(course: { blocks: PraxityBlock[] }): Scorm12StorageEstimate {
	const pages = splitBlocksIntoPages(course.blocks, "");
	const policy = compileBlockStatePolicy(course.blocks);
	const choices = flattenLogicBlocks(course.blocks).filter(
		(block) =>
			block.type === "assessment" &&
			block.data.assessmentType === "choice" &&
			block.data.private !== true &&
			(block.data.response as ChoiceResponse | undefined)?.type === "choice",
	);
	const checks = flattenLogicBlocks(course.blocks).filter(
		(block) => block.type === "selfCheck" && policy[block.id] === "lms",
	);
	const writtenAnswers = new Map(
		flattenLogicBlocks(course.blocks)
			.filter(
				(block) =>
					block.type === "assessment" &&
					block.data.assessmentType === "textResponse" &&
					block.data.private !== true,
			)
			.map((block, index) => [
				block.id,
				sampleNumbers(ESTIMATED_WRITTEN_LENGTH, index + 1)
					.map((sample) => "etaoinshrdlu "[sample % 13])
					.join(""),
			]),
	);
	const selfCheckIds = new Set(checks.map((block) => block.id));
	const signatures = new Map(
		choices.map((block) => [
			block.id,
			choiceContentSignature(
				block.data as unknown as AssessmentBlockData,
				block.data._dontKnow === true,
			),
		]),
	);
	const interactionIds = pages.flatMap((page) =>
		flattenLogicBlocks(page.blocks).flatMap((block) =>
			(block.type === "assessment" && block.data.private !== true) ||
			(block.type === "selfCheck" && policy[block.id] === "lms") ||
			block.type === "assessmentGroup"
				? [block.id]
				: [],
		),
	);
	const fullAttempt: Scorm12SuspendData = {
		visitedPages: pages.map((page) => page.id),
		interactions: interactionIds.map((id) => ({
			id,
			response:
				writtenAnswers.get(id)?.slice(0, SCORM12_RESPONSE_LIMIT) ??
				"x".repeat(ESTIMATED_RESPONSE_LENGTH),
			...(selfCheckIds.has(id) ? {} : { correct: true, score: 100 }),
			timestamp: ESTIMATED_TIMESTAMP,
			...(signatures.has(id)
				? { attemptsUsed: 1, maxAttempts: 2, contentSignature: signatures.get(id) }
				: {}),
		})),
	};
	if (checks.length || choices.length || writtenAnswers.size) {
		fullAttempt.custom = JSON.stringify({
			blockState: Object.fromEntries([
				...checks.map((block) => {
					const answer = "x".repeat(SCORM2004_RESPONSE_LIMIT);
					const content = block.data.content as { parts?: Array<{ id: string }> } | undefined;
					const ticked = content?.parts?.map((part) => part.id) ?? [];
					return [
						block.id,
						{
							version: 1,
							kind: "self-check",
							draft: { answer, ticked, shown: false },
							submitted: {
								answer,
								ticked,
								shown: true,
								contentRevision: `sha256:${"0".repeat(64)}`,
							},
						},
					];
				}),
				...Array.from(writtenAnswers, ([id, answer]) => [
					id,
					{
						version: 1,
						kind: "assessment",
						assessmentType: "textResponse",
						attemptCount: 1,
						checked: true,
						correct: false,
						completed: true,
						interacted: true,
						answer,
					},
				]),
				...choices.map((block) => {
					const data = block.data as unknown as AssessmentBlockData;
					const response = data.response as ChoiceResponse;
					const correct = response.options
						.filter((option) => option.isCorrect)
						.map((option) => option.id);
					const answer = correct.length
						? correct
						: response.options.slice(0, 1).map((option) => option.id);
					return [block.id, finishedChoice(signatures.get(block.id), answer, correct.length > 0)];
				}),
			]),
		});
	}
	let estimatedLength: number;
	try {
		estimatedLength =
			(choices.length ? serializeScorm12CompactSuspendData : serializeScorm12SuspendData)(
				fullAttempt,
				BLOCK_STATE_ALLOWANCE,
			).length + BLOCK_STATE_ALLOWANCE;
	} catch (error) {
		if (!(error instanceof Error) || !error.message.includes("ESCORM12STORAGE")) throw error;
		estimatedLength = SCORM12_SUSPEND_DATA_LIMIT + 1;
	}
	if (choices.length && interactionIds.some((id) => !choices.some((block) => block.id === id))) {
		const measuredIds = new Set([...choices.map((block) => block.id), ...writtenAnswers.keys()]);
		const otherState = fullAttempt.custom ? JSON.parse(fullAttempt.custom).blockState : undefined;
		const otherAttempt = {
			...fullAttempt,
			interactions: fullAttempt.interactions.filter((row) => !measuredIds.has(row.id)),
			...(otherState
				? {
						custom: JSON.stringify({
							blockState: Object.fromEntries(
								Object.entries(otherState).filter(([id]) => !measuredIds.has(id)),
							),
						}),
					}
				: {}),
		};
		estimatedLength = Math.max(
			estimatedLength,
			JSON.stringify(otherAttempt).length + BLOCK_STATE_ALLOWANCE,
		);
	}
	return {
		atRisk: estimatedLength > SCORM12_SUSPEND_DATA_LIMIT,
		estimatedLength,
		limit: SCORM12_SUSPEND_DATA_LIMIT,
		reportingSelfCheckCount: checks.length,
	};
}

function expectedResponse(block: PraxityBlock): string {
	const response = block.data.response as AssessmentBlockData["response"];
	switch (response?.type) {
		case "hotspot":
			return response.hotspots
				.filter(({ isCorrect }) => isCorrect)
				.map(({ id }) => id)
				.join(",");
		case "matching":
			return JSON.stringify(
				Object.fromEntries(response.pairs.map(({ id, correctMatch }) => [id, correctMatch])),
			);
		case "sequence":
			return response.items.map(({ id }) => id).join(",");
		case "categorize":
			return JSON.stringify(
				Object.fromEntries(
					categorizeItems(response.categories).map(({ key, correctCategoryId }) => [
						key,
						correctCategoryId,
					]),
				),
			);
		case "fillBlank":
			return JSON.stringify(
				Object.fromEntries((response.blanks ?? []).map(({ id, answer }) => [id, answer])),
			);
		default:
			return "";
	}
}

function savedChoice(
	{ options, selectionMode, correctIds }: ChoiceStateQuestion,
	contentSignature: string,
): string {
	const labels = options.map(({ content }) => content.text);
	const response =
		selectionMode === "multiple"
			? labels.join("[,]")
			: labels.reduce((longest, label) => (label.length > longest.length ? label : longest));
	return [response.slice(0, SCORM12_RESPONSE_LIMIT), contentSignature, ...correctIds].join("");
}

export function scorm12RequiredResultLengths(
	blocks: PraxityBlock[],
	requiredIds: string[],
	{ choiceStateQuestions, choiceStateSignatures }: ChoiceStateFacts,
): Record<string, number> {
	const byId = new Map(flattenLogicBlocks(blocks).map((block) => [block.id, block]));
	const lengths: Record<string, number> = {};
	let fieldNames = Object.keys(finishedChoice("", [], true)).join("");
	const measure = (id: string) => {
		const block = byId.get(id);
		if (!block) return;
		let result: string;
		if (block.type === "assessmentGroup") {
			const memberIds = block.data.memberBlockIds as string[];
			memberIds.slice(0, block.data.mode === "oneOf" ? 1 : undefined).forEach(measure);
			result = `100%${JSON.stringify({ memberIds })}`;
		} else if (choiceStateQuestions[id]) {
			result = savedChoice(choiceStateQuestions[id], choiceStateSignatures[id]) + fieldNames;
			fieldNames = "";
		} else
			result = JSON.stringify(expectedResponse(block).slice(0, SCORM12_RESPONSE_LIMIT)).slice(
				1,
				-1,
			);
		if (result) lengths[id] = result.length;
	};
	requiredIds.forEach(measure);
	return lengths;
}
