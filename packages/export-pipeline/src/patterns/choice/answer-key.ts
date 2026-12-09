import { choiceAnswerResult, choiceStatePolicy } from "@praxity/shared-blocks/assessment-choice";
import {
	blocksToText,
	optionFeedbackHtml,
	optionFeedbackRepeats,
} from "@praxity/shared-blocks/assessment-content";
import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import { processMathSpans } from "@praxity/shared-blocks/math";
import { sanitizeHtml } from "@praxity/shared-blocks/sanitize";
import type { AssessmentBlockData, PraxityBlock } from "@praxity/shared-blocks/types";
import { escapeHtml } from "../../published-markup.ts";
import { choiceOptionLabel } from "./render.ts";

const OPEN = "<!--praxity-answer-key-->";
const CLOSE = "<!--/praxity-answer-key-->";
const WRAPPED = /<!--praxity-answer-key-->([\s\S]*?)<!--\/praxity-answer-key-->/g;
const MARKER = "data-praxity-answer-key";

const STRINGS = {
	en: {
		title: "Answer key",
		best: "Best answer",
		notBest: "Not the best answer",
		noKey: "This question has no answer key.",
		labelSeparator: ": ",
	},
	fr: {
		title: "Corrigé",
		best: "Meilleure réponse",
		notBest: "Pas la meilleure réponse",
		noKey: "Cette question n’a pas de corrigé.",
		labelSeparator: "\u00a0: ",
	},
};

function feedbackHtml(html: string): string {
	return html
		? `<div class="prx-answer-key-feedback">${processMathSpans(sanitizeHtml(html))}</div>`
		: "";
}

export function renderAnswerKey(
	block: PraxityBlock,
	locale: string,
	fallbackLabel: (index: number) => string,
): string {
	const data = block.data as unknown as AssessmentBlockData & {
		_feedbackOptionIds?: { correct?: string; incorrect?: string };
	};
	if (data.assessmentType !== "choice" || data.response?.type !== "choice") return "";
	const t = STRINGS[resolveLocale(locale)];
	const response = data.response;
	const options = response.options ?? [];
	const verdict = (correct: boolean) =>
		`<strong class="prx-answer-key-verdict">${escapeHtml(correct ? t.best : t.notBest)}</strong>`;
	const perOption = options.map((option) => optionFeedbackHtml(data, option));
	const submissions = [
		...options.map((option) => [option.id]),
		...(response.selectionMode === "multiple"
			? [options.filter((option) => option.isCorrect === true).map((option) => option.id)]
			: []),
	];
	const body = !choiceStatePolicy(data).canAutoScore
		? `<p>${escapeHtml(t.noKey)}</p>`
		: [
				`<ul class="prx-answer-key-options">${options
					.map(
						(option, index) =>
							`<li><span class="prx-answer-key-option">${choiceOptionLabel(option, fallbackLabel(index))}</span>${escapeHtml(t.labelSeparator)}${verdict(option.isCorrect === true)} ${feedbackHtml(perOption[index] ?? "")}</li>`,
					)
					.join(" ")}</ul>`,
				...(["correct", "incorrect"] as const)
					.map((result) => [result, blocksToText(data.feedback?.[result])] as const)
					.filter(
						([result, html]) =>
							html &&
							submissions.some(
								(ids) =>
									choiceAnswerResult(response, ids) === result &&
									!optionFeedbackRepeats(
										data._feedbackOptionIds,
										options,
										result,
										html,
										new Set(ids),
									),
							),
					)
					.map(
						([result, html]) =>
							`<div class="prx-answer-key-overall">${verdict(result === "correct")}${escapeHtml(t.labelSeparator)}${feedbackHtml(html)}</div>`,
					),
			].join(" ");
	return `${OPEN}<div class="prx-answer-key" ${MARKER} hidden><p class="prx-answer-key-title">${escapeHtml(t.title)}</p> ${body}</div>${CLOSE}`;
}

export const DEPLOYED_ANSWER_KEY_SELECTOR = `[${MARKER}]`;

export function hasAnswerKeys(html: string): boolean {
	return html.includes(OPEN);
}

export function deployAnswerKeys(html: string, review: boolean): string {
	return html.replace(WRAPPED, (_match, key: string) => (review ? key : ""));
}
