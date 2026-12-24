import {
	type LessonErrorCode,
	lessonErrorMessage,
} from "@praxity/grammar/src/lesson-error-messages.ts";
import type { HighlightData, RetrievalSheetData } from "@praxity/shared-blocks/types";
import { validateContent as validateHighlightContent } from "learning-patterns/patterns/highlight/logic.js";
import { validateContent } from "learning-patterns/patterns/retrieval-sheet/logic.js";

export class PracticeAdmissionError extends Error {
	readonly messageRef;
	constructor(
		readonly code: LessonErrorCode,
		readonly blockId: string,
		readonly referencePath: string,
		locale = "en",
		blockType?: "write-distractors",
	) {
		super(
			lessonErrorMessage(
				code === "unsupported-runtime" && blockType === "write-distractors"
					? "write-distractors-unsupported-runtime"
					: code,
				locale,
			),
		);
		this.name = "PracticeAdmissionError";
		const args: Record<string, string> = blockType ? { type: blockType } : {};
		this.messageRef = { key: `grammar.v4.${code}` as const, args };
	}
}

export function assertRetrievalSheetData(
	data: unknown,
	blockId: string,
	referencePath: string,
	locale = "en",
): asserts data is RetrievalSheetData {
	try {
		if (!data || typeof data !== "object" || Array.isArray(data) || !("content" in data))
			throw new Error();
		const content = data.content;
		validateContent(content);
		if (
			[content.title, ...content.questions.flatMap((row) => [row.question, row.answer])].some(
				(text) => !text.trim(),
			)
		)
			throw new Error();
	} catch {
		throw new PracticeAdmissionError("retrieval-sheet-invalid", blockId, referencePath, locale);
	}
}

export function assertHighlightData(
	data: unknown,
	blockId: string,
	referencePath: string,
	locale = "en",
): asserts data is HighlightData {
	try {
		if (!data || typeof data !== "object" || Array.isArray(data) || !("content" in data))
			throw new Error();
		validateHighlightContent(data.content);
	} catch {
		throw new PracticeAdmissionError("highlight-invalid", blockId, referencePath, locale);
	}
}
