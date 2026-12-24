import { nestedBlockHtml } from "@praxity/content-model";
import { inlineField } from "@praxity/content-model/inline-fields";
import { parseInlineMarkdown } from "@praxity/content-model/inline-markdown";
import { inlineTextTree, isInlineHtml } from "@praxity/content-model/inline-preparation";
import {
	type InlineTree,
	inlineMaterial,
	mentionLabel,
	renderInlineTree,
	replaceMentions,
} from "@praxity/content-model/inline-tree";
import DOMPurify from "isomorphic-dompurify";
import type { ChoiceMaterialContent } from "./choice-state-facts";
import { escapeHtml } from "./constants";
import { getInlineField, inlineMarkdown } from "./inline-markdown";
import { processMathBlocks, processMathSpans } from "./math/process-math-spans";
import { accessibleNameText, htmlToPlainText, sanitizeHtml, splitHeadingContent } from "./sanitize";
import type { AssessmentBlockData, ChoiceResponse, PraxityBlock } from "./types";

export function optionFeedbackHtml(
	data: Pick<AssessmentBlockData, "feedback" | "_feedbackOptionIds">,
	option: ChoiceResponse["options"][number],
): string {
	const result = (["incorrect", "correct"] as const).find(
		(result) => data._feedbackOptionIds?.[result] === option.id,
	);
	return result ? blocksToText(data.feedback?.[result]) : inlineMarkdown(option.feedback ?? "");
}

type FeedbackData = Pick<
	AssessmentBlockData,
	"feedback" | "_feedbackOptionIds" | "_genericFeedback"
>;

export function questionFeedback(
	data: FeedbackData,
	result: "correct" | "incorrect",
): PraxityBlock[] | undefined {
	const slot = data._feedbackOptionIds?.[result] ? data._genericFeedback : result;
	return slot && data.feedback?.[slot];
}

export function questionFeedbackHtml(
	data: FeedbackData & Pick<AssessmentBlockData, "response">,
	result: "correct" | "incorrect",
	chosenIds: ReadonlySet<string>,
): string {
	const html = blocksToText(questionFeedback(data, result));
	if (!html || data.response?.type !== "choice") return html;
	const text = htmlToPlainText(html);
	return (data.response as ChoiceResponse).options.some(
		(option) =>
			chosenIds.has(option.id) &&
			option.feedback &&
			((data._feedbackOptionIds?.[result] &&
				(option.isCorrect === true) === (result === "correct")) ||
				htmlToPlainText(sanitizeHtml(inlineMarkdown(option.feedback))) === text),
	)
		? ""
		: html;
}

export function proseMirrorToText(nodes: unknown[]): string {
	return nodes
		.map((n) => {
			if (typeof n === "string") return n;
			if (n && typeof n === "object" && "text" in n) return (n as { text: string }).text;
			if (n && typeof n === "object" && "content" in n)
				return proseMirrorToText((n as { content: unknown[] }).content);
			return "";
		})
		.join("");
}

export function questionBlockHtml(block: Pick<PraxityBlock, "type" | "data">): string {
	return block.type === "equation"
		? `<div class="praxity-block-equation"><div class="praxity-math-block" data-math-latex="${escapeHtml(String(block.data.latex ?? ""))}"></div></div>`
		: nestedBlockHtml(block);
}

export function blocksToText(blocks: unknown): string {
	if (typeof blocks === "string") return blocks;
	if (!Array.isArray(blocks) || blocks.length === 0) return "";
	const first = blocks[0];
	if (first && typeof first === "object" && "data" in first) {
		return blocks
			.map((block: PraxityBlock | null) => (block?.data ? questionBlockHtml(block) : ""))
			.join("");
	}
	if (first && typeof first === "object" && "type" in first && "content" in first) {
		return blocks
			.filter(
				(b: unknown) =>
					b && typeof b === "object" && "type" in (b as object) && "content" in (b as object),
			)
			.map((b: unknown) => {
				const text = proseMirrorToText((b as { content: unknown[] }).content ?? []);
				return text ? `<p>${text}</p>` : "";
			})
			.join("");
	}
	return "";
}

export function prepareAssessmentContent(
	data: Pick<AssessmentBlockData, "stem" | "description">,
	fallbackHeading: string,
) {
	const stemHtml = blocksToText(data.stem);
	const stemContent = splitHeadingContent(sanitizeHtml(stemHtml));
	const descriptionHtml = blocksToText(data.description);
	return {
		stemHtml,
		stemPlainText: htmlToPlainText(stemHtml),
		stemName: accessibleNameText(stemHtml),
		stemContent: {
			heading: processMathSpans(stemContent.heading || fallbackHeading),
			body: processMathSpans(stemContent.body),
		},
		descriptionHtml,
	};
}

export function prepareAssessmentDescriptionHtml(
	descriptionHtml: string,
	equationLabel: string,
): string {
	return processMathBlocks(processMathSpans(sanitizeHtml(descriptionHtml)), equationLabel);
}

function optionLabelSource(option: Record<string, unknown>) {
	const field =
		typeof option.label === "string" && option.label
			? "label"
			: typeof option.text === "string" && option.text
				? "text"
				: undefined;
	return {
		field,
		text: field
			? String(option[field])
			: Array.isArray(option.content)
				? proseMirrorToText(option.content)
				: "",
	};
}

export function optionLabelHtml(option: Record<string, unknown>): string {
	const { field, text } = optionLabelSource(option);
	return field
		? getInlineField(option, field, false)
		: inlineMarkdown(text, { interactive: false });
}

export function optionReport(option: Record<string, unknown>) {
	const { field, text } = optionLabelSource(option);
	const html = optionLabelHtml(option);
	const label = htmlToPlainText(html);
	const tree = parseInlineMarkdown(text);
	const withTerms = (write: typeof mentionLabel) =>
		field ? getInlineField({ [field]: replaceMentions(tree, write) }, field, false) : html;
	return {
		label,
		identifierText:
			withTerms(mentionLabel) === html
				? htmlToPlainText(withTerms((mention) => ` ${mentionLabel(mention)} `))
				: label,
	};
}

export function prepareAssessmentOptionHtml(option: Record<string, unknown>): string {
	return sanitizeHtml(optionLabelHtml(option), { interactive: false });
}

function fieldTrees(
	owner: Record<string, unknown>,
	field: string,
	display: string,
	interactive: boolean,
): InlineTree[] | undefined {
	const bound = inlineField(owner, field);
	if (bound) return bound.display === display ? bound.trees : undefined;
	const legacy = (owner._inlineTrees as Record<string, unknown> | undefined)?.[field];
	return Array.isArray(legacy) &&
		legacy.map((tree) => renderInlineTree(tree, { interactive })).join("") === display
		? legacy
		: undefined;
}

function htmlMaterial(html: string): ChoiceMaterialContent {
	const root = DOMPurify.sanitize(sanitizeHtml(html), { RETURN_DOM: true }) as Element;
	for (const paragraph of root.querySelectorAll("p")) paragraph.append(" ");
	return {
		text: root.textContent ?? "",
		images: Array.from(
			root.querySelectorAll("img[src]"),
			(image) => image.getAttribute("src") ?? "",
		),
		icons: [],
	};
}

function combineMaterial(parts: ChoiceMaterialContent[]): ChoiceMaterialContent {
	return {
		text: parts
			.map((part) => part.text)
			.join(" ")
			.replace(/\s+/gu, " ")
			.trim(),
		images: parts.flatMap((part) => part.images),
		icons: parts.flatMap((part) => part.icons),
	};
}

function treeMaterial(trees: InlineTree[]): ChoiceMaterialContent {
	const parts = trees.map(inlineMaterial);
	return {
		text: parts.map((part) => part.text).join(" "),
		images: [],
		icons: parts.flatMap((part) => part.icons),
	};
}

export function assessmentMaterialContent(
	data: Pick<AssessmentBlockData, "stem" | "description">,
): ChoiceMaterialContent {
	const field = (value: unknown): ChoiceMaterialContent => {
		if (!Array.isArray(value)) return htmlMaterial(blocksToText(value));
		return combineMaterial(
			value.map((block) => {
				const owner = block?.data;
				if (owner && typeof owner.content !== "string") return { text: "", images: [], icons: [] };
				const trees = owner && fieldTrees(owner, "content", owner.content ?? "", true);
				return trees ? treeMaterial(trees) : htmlMaterial(blocksToText([block]));
			}),
		);
	};
	return combineMaterial([
		field(data.stem),
		{ text: " ", images: [], icons: [] },
		field(data.description),
	]);
}

export function assessmentMaterialOption(option: Record<string, unknown>): ChoiceMaterialContent {
	const { field, text } = optionLabelSource(option);
	const trees = field && fieldTrees(option, field, optionLabelHtml(option), false);
	if (trees) return combineMaterial([treeMaterial(trees)]);
	if (
		!isInlineHtml(text) &&
		field &&
		typeof (option._inline as Record<string, unknown> | undefined)?.[field] === "string"
	)
		return combineMaterial([htmlMaterial(prepareAssessmentOptionHtml(option))]);
	const tree = inlineTextTree(text);
	return tree ? combineMaterial([treeMaterial([tree])]) : combineMaterial([htmlMaterial(text)]);
}
