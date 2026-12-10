import { isInlineProjectionMetadataKey } from "@praxity/content-model/inline-fields";
import { isLogicBlock } from "@praxity/shared-blocks/logic/flatten-blocks";
import { initiallyHiddenBlockIds, startsHidden } from "@praxity/shared-blocks/logic/visibility";
import type { AssessmentBlockData, BlockType, PraxityBlock } from "@praxity/shared-blocks/types";

export type ReadingTreatment =
	| "content"
	| "structure"
	| "media"
	| "nested"
	| "question"
	| "response"
	| "practice"
	| "pending";

type AssessmentResponseKind = AssessmentBlockData["response"]["type"];

export const BLOCK_READING_TREATMENT = {
	text: "content",
	heading: "content",
	note: "content",
	quote: "content",
	dialogue: "content",
	divider: "content",
	code: "content",
	equation: "content",
	table: "content",
	stats: "content",
	heroCover: "content",
	image: "content",
	document: "content",
	resourceEntry: "content",
	video: "media",
	audio: "media",
	embed: "media",
	button: "media",
	imageComparison: "pending",
	chart: "media",
	columns: "nested",
	sequence: "nested",
	card: "nested",
	accordion: "nested",
	tabs: "nested",
	labeledGraphic: "nested",
	assessment: "byResponse",
	assessmentGroup: "response",
	checklist: "practice",
	rating: "practice",
	signature: "practice",
	selfCheck: "practice",
	highlight: "practice",
	writeDistractors: "practice",
	retrievalSheet: "practice",
	logic: "structure",
	variable: "structure",
	pageBreak: "structure",
	blockBreak: "structure",
} as const satisfies Record<BlockType, ReadingTreatment | "byResponse">;

export const RESPONSE_READING_TREATMENT = {
	choice: "question",
	fillBlank: "question",
	matching: "response",
	sequence: "response",
	categorize: "response",
	hotspot: "response",
	matrix: "response",
	textResponse: "response",
	fileUpload: "response",
	audioRecording: "response",
	videoRecording: "response",
	speech: "response",
	dictation: "response",
} as const satisfies Record<AssessmentResponseKind, ReadingTreatment>;

const READING_FORMS: ReadonlySet<ReadingTreatment> = new Set([
	"content",
	"structure",
	"media",
	"nested",
	"question",
]);

export function readingTreatment(block: PraxityBlock): ReadingTreatment {
	const treatment = Object.hasOwn(BLOCK_READING_TREATMENT, block.type)
		? BLOCK_READING_TREATMENT[block.type]
		: undefined;
	if (treatment === undefined)
		throw new Error(`Block "${block.id}" has no reading form for type "${String(block.type)}".`);
	if (block.type === "columns" && block.data.preset === "comparison") return "pending";
	if (treatment !== "byResponse") return treatment;
	const kind = (block.data as { response?: { type?: unknown } }).response?.type;
	const responseTreatment =
		typeof kind === "string" && Object.hasOwn(RESPONSE_READING_TREATMENT, kind)
			? RESPONSE_READING_TREATMENT[kind as AssessmentResponseKind]
			: undefined;
	if (responseTreatment === undefined)
		throw new Error(`Assessment "${block.id}" has no reading form for response "${String(kind)}".`);
	return responseTreatment;
}

export function hasReadingForm(block: PraxityBlock): boolean {
	return READING_FORMS.has(readingTreatment(block));
}

export function readingBlocks(blocks: PraxityBlock[]): PraxityBlock[] {
	const hidden = initiallyHiddenBlockIds(blocks);
	const shown = (value: unknown) =>
		!isLogicBlock(value) || (!hidden.has(value.id) && hasReadingForm(value as PraxityBlock));
	const record = (value: unknown): value is Record<string, unknown> =>
		Boolean(value) && typeof value === "object" && !Array.isArray(value);
	const prune = (value: unknown, key?: string): unknown => {
		if (Array.isArray(value))
			return value
				.filter(
					(entry) => shown(entry) && !(key === "items" && record(entry) && startsHidden(entry)),
				)
				.map((entry) => prune(entry));
		if (!record(value)) return value;
		const unanswered =
			isLogicBlock(value) && value.type === "assessment"
				? { ...value, data: withoutFeedback(value.data) }
				: value;
		const faces =
			record(value.backVisibility) && startsHidden(value.backVisibility)
				? { ...unanswered, back: [] }
				: unanswered;
		return Object.fromEntries(
			Object.entries(faces).map(([name, child]) => [
				name,
				isInlineProjectionMetadataKey(name, { keepDisplay: true }) ? child : prune(child, name),
			]),
		);
	};
	return prune(blocks) as PraxityBlock[];
}

function withoutFeedback(data: Record<string, unknown>): Record<string, unknown> {
	const response = data.response as { options?: unknown } | undefined;
	const options = Array.isArray(response?.options)
		? (response.options as Record<string, unknown>[]).map(({ feedback: _, ...option }) => option)
		: undefined;
	return {
		...data,
		feedback: {},
		...(options ? { response: { ...response, options } } : {}),
	};
}
