import type { AssessmentDeckOptions } from "@praxity/content-model";
import {
	choiceAnswerResult,
	choiceInteractionReport,
	choiceStateQuestion,
	DONT_KNOW,
	resolveAssessmentDontKnow,
} from "@praxity/shared-blocks/assessment-choice";
import {
	optionLabelHtml,
	prepareAssessmentContent,
} from "@praxity/shared-blocks/assessment-content";
import {
	assessmentResponseDetail,
	assessmentSubmissionOutcome,
} from "@praxity/shared-blocks/assessment-response";
import { compileBlockStatePolicy } from "@praxity/shared-blocks/block-state-policy";
import { getStrings } from "@praxity/shared-blocks/i18n/strings";
import { prepareInlineBlocks } from "@praxity/shared-blocks/inline-markdown";
import { flattenLogicBlocks } from "@praxity/shared-blocks/logic/flatten-blocks";
import { preparePageFootnotes } from "@praxity/shared-blocks/page-footnotes";
import { htmlToPlainText } from "@praxity/shared-blocks/sanitize";
import type {
	AssessmentBlockData,
	ChoiceResponse,
	PraxityBlock,
} from "@praxity/shared-blocks/types";
import { plainTextFromHtml } from "../html-gen";
import { declaredCourseActivityId } from "./activity-id";
import {
	type XapiActor,
	type XapiStatement,
	xapiInteractionStatement,
	xapiStatement,
} from "./api/xapi";
import { assessmentInteraction } from "./types";

export type XapiChoiceExample =
	| { status: "unsupported" }
	| { status: "private" }
	| { status: "missing-option"; optionCount: number; dontKnow: boolean }
	| {
			status: "example";
			option: number | typeof DONT_KNOW;
			label: string;
			result: "correct" | "incorrect" | "dont-know" | "no-correct-answer";
			statement: XapiStatement;
	  };

export function xapiChoiceExample(input: {
	pages: ReadonlyArray<{ id: string; title: string; blocks: PraxityBlock[] }>;
	blockId: string;
	locale: string;
	moduleDeck?: AssessmentDeckOptions;
	courseId: string;
	option?: number | typeof DONT_KNOW;
	actor: XapiActor;
	statementId: string;
	timestamp: string;
}): XapiChoiceExample {
	const page = input.pages.find((candidate) =>
		flattenLogicBlocks(candidate.blocks).some((block) => block.id === input.blockId),
	);
	if (!page) return { status: "unsupported" };
	const { locale } = input;
	const strings = getStrings(locale);
	const blocks = preparePageFootnotes(
		resolveAssessmentDontKnow(prepareInlineBlocks(page.blocks), input.moduleDeck),
		page.id,
		strings,
	);
	const flat = flattenLogicBlocks(blocks);
	const block = flat.find((candidate) => candidate.id === input.blockId);
	const data = block?.data as unknown as AssessmentBlockData | undefined;
	const response = data?.response as ChoiceResponse | undefined;
	if (
		!block ||
		!data ||
		block.type !== "assessment" ||
		(data.assessmentType ?? "choice") !== "choice" ||
		response?.type !== "choice" ||
		response.selectionMode !== "single" ||
		flat.some(
			(group) =>
				group.type === "assessmentGroup" &&
				Array.isArray(group.data.memberBlockIds) &&
				group.data.memberBlockIds.includes(input.blockId),
		)
	)
		return { status: "unsupported" };
	const blockStatePolicy = compileBlockStatePolicy(flat);
	if (blockStatePolicy[block.id] === "device") return { status: "private" };

	const dontKnow = data._dontKnow === true;
	const option = input.option ?? 1;
	const selectedId =
		option === DONT_KNOW ? (dontKnow ? DONT_KNOW : undefined) : response.options[option - 1]?.id;
	if (!selectedId)
		return { status: "missing-option", optionCount: response.options.length, dontKnow };

	const question = choiceStateQuestion(data, dontKnow);
	const options = response.options.map((candidate) => ({
		id: candidate.id,
		label: htmlToPlainText(optionLabelHtml(candidate as unknown as Record<string, unknown>)),
	}));
	const report = choiceInteractionReport(
		options,
		new Set([selectedId]),
		locale,
		undefined,
		dontKnow,
	);
	const unknown = selectedId === DONT_KNOW;
	const isCorrect = question.canAutoScore
		? choiceAnswerResult(response, [selectedId]) === "correct"
		: undefined;
	const outcome = assessmentSubmissionOutcome({
		isCorrect,
		unknown,
		graded: question.graded,
		points: data.points ?? 100,
	});
	const { stemPlainText, descriptionHtml } = prepareAssessmentContent(data, strings.questionLabel);
	const reportTitle = plainTextFromHtml(page.title);
	const interaction = assessmentInteraction(
		assessmentResponseDetail({
			blockId: block.id,
			responseText: report.responseText,
			stemPlainText,
			reportTitle,
			descriptionHtml,
			language: locale,
			assessmentType: "choice",
			choiceDefinition: report.choiceDefinition,
			correct: outcome.correct,
			score: outcome.score,
			unknown,
			attemptsUsed: 1,
			maxAttempts: question.maxAttempts || Infinity,
			graded: question.graded,
			canAutoScore: question.canAutoScore,
			points: data.points ?? 100,
		}),
		reportTitle,
	);
	const { object, result } = xapiInteractionStatement({
		courseActivityId: declaredCourseActivityId(input.courseId),
		blockStatePolicy,
		...interaction,
	});
	return {
		status: "example",
		option,
		label: unknown ? strings.dontKnow : (options.find(({ id }) => id === selectedId)?.label ?? ""),
		result: unknown
			? "dont-know"
			: isCorrect === undefined
				? "no-correct-answer"
				: isCorrect
					? "correct"
					: "incorrect",
		statement: xapiStatement(
			"answered",
			object,
			result,
			input.actor,
			input.statementId,
			input.timestamp,
		),
	};
}
