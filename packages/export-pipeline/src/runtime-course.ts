import type { ChoiceStateFacts } from "@praxity/shared-blocks/choice-state-facts";
import { interpolate } from "@praxity/shared-blocks/i18n/interpolate";
import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import { getStrings } from "@praxity/shared-blocks/i18n/strings";
import { flattenLogicBlocks } from "@praxity/shared-blocks/logic/flatten-blocks";
import type {
	AssessmentBlockData,
	ChoiceResponse,
	HighlightContent,
	PraxityBlock,
	PraxityPage,
} from "@praxity/shared-blocks/types";
import { markLimit } from "learning-patterns/patterns/highlight/logic.js";
import { fullyDecodeEntities } from "./html-entities.ts";

export interface RuntimeCourseContent {
	pages: readonly PraxityPage[];
	choiceFacts: ChoiceStateFacts;
}

interface RuntimeQuestion {
	id: string;
	pattern: "choice" | "highlight" | "self-check" | "write-distractors";
	wording: string;
	multiple: boolean;
	limit?: number;
	dontKnow: boolean;
	options: { id: string; label: string; correct: boolean | null }[];
}

interface RuntimeLesson {
	id: string;
	title: string;
	language: "en" | "fr";
	pageIds: string[];
	questions: RuntimeQuestion[];
}

const MAX_OPTIONS = 256;
const RUNTIME_ID = /^[A-Za-z0-9_-]{1,128}$/;

function runtimeId(value: string | undefined, owner: string): string {
	if (value === undefined || !RUNTIME_ID.test(value))
		throw new Error(`The runtime export can't use this ${owner} ID: ${value ?? "none"}`);
	return value;
}

function questionSources(data: AssessmentBlockData): string[] {
	return [data.stem, data.description]
		.flatMap((field) => (Array.isArray(field) ? (field as PraxityBlock[]) : []))
		.map((block) =>
			block?.type === "code"
				? block.data.code
				: block?.type === "equation"
					? block.data.latex
					: undefined,
		)
		.filter((source): source is string => typeof source === "string" && source !== "");
}

function runtimeQuestion(
	block: PraxityBlock,
	facts: ChoiceStateFacts,
	optionLabel: string,
): RuntimeQuestion | undefined {
	const written = { id: block.id, multiple: false, dontKnow: false, options: [] };
	if (block.type === "selfCheck") {
		const { task } = block.data.content as { task: string };
		return { ...written, pattern: "self-check", wording: task };
	}
	if (block.type === "writeDistractors") {
		const { question } = block.data.content as { question: string };
		return { ...written, pattern: "write-distractors", wording: question };
	}
	if (block.type === "highlight") {
		const content = block.data.content as HighlightContent;
		const passages = content.paragraphs.flat();
		const limit = markLimit(content);
		return {
			id: block.id,
			pattern: "highlight",
			wording: content.question ?? content.title,
			multiple: Math.min(limit, passages.length) > 1,
			...(limit > 1 && limit < passages.filter(({ key }) => key === true).length ? { limit } : {}),
			dontKnow: false,
			options: passages.map(({ id, text, key }) => ({ id, label: text, correct: key === true })),
		};
	}
	if (block.type !== "assessment" || !Object.hasOwn(facts.choiceStateQuestions, block.id)) return;
	const data = block.data as unknown as AssessmentBlockData;
	if (data.private === true) return;
	const question = facts.choiceStateQuestions[block.id];
	const labels = new Map(question.options.map(({ id, content }) => [id, content.text]));
	return {
		id: block.id,
		pattern: "choice",
		wording: [question.content.text, ...questionSources(data)].join("\n"),
		multiple: question.selectionMode === "multiple",
		dontKnow: question.dontKnow,
		options: (data.response as ChoiceResponse).options.map(({ id }, index) => ({
			id,
			label: labels.get(id) || interpolate(optionLabel, { index: index + 1 }),
			correct: question.canAutoScore ? question.correctIds.includes(id) : null,
		})),
	};
}

export function runtimeCourse(
	course: { id: string; title: string; sourceLocale: string },
	version: string,
	{ pages, choiceFacts }: RuntimeCourseContent,
) {
	const lessons = new Map<string, RuntimeLesson>();
	const questionIds = new Set<string>();
	for (const page of pages) {
		const lessonId = runtimeId(page.lessonId, "lesson");
		const language = resolveLocale(page.locale ?? course.sourceLocale);
		const lesson = lessons.get(lessonId) ?? {
			id: lessonId,
			title: fullyDecodeEntities(page.lessonTitle ?? course.title),
			language,
			pageIds: [],
			questions: [],
		};
		lessons.set(lessonId, lesson);
		lesson.pageIds.push(runtimeId(page.id, "page"));
		for (const block of flattenLogicBlocks(page.blocks)) {
			const question = runtimeQuestion(block, choiceFacts, getStrings(language).optionLabel);
			if (!question) continue;
			runtimeId(question.id, "question");
			if (questionIds.has(question.id))
				throw new Error(`The runtime export found this question ID twice: ${question.id}`);
			questionIds.add(question.id);
			if (question.options.length > MAX_OPTIONS)
				throw new Error(
					`The runtime export allows ${MAX_OPTIONS} options or passages in a question: ${question.id}`,
				);
			for (const option of question.options) runtimeId(option.id, "option");
			lesson.questions.push(question);
		}
	}
	return {
		format: 1,
		courseId: runtimeId(course.id, "course"),
		version,
		title: course.title,
		lessons: [...lessons.values()],
	};
}
