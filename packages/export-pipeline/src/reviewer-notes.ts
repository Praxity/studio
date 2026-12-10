import { escapeJsonForScript } from "@praxity/content-model/constants";
import { isInlineProjectionMetadataKey } from "@praxity/content-model/inline-fields";
import { compileVisibleExpression } from "@praxity/grammar";
import { blocksToText } from "@praxity/shared-blocks/assessment-content";
import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import { needsAltText } from "@praxity/shared-blocks/image-a11y";
import { type LogicConditions, normalizeAction } from "@praxity/shared-blocks/logic/evaluate";
import { flattenLogicBlocks, isLogicBlock } from "@praxity/shared-blocks/logic/flatten-blocks";
import { resolveBlockRef } from "@praxity/shared-blocks/logic/visibility";
import { htmlToPlainText } from "@praxity/shared-blocks/sanitize";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { fullyDecodeEntities } from "./html-entities.ts";
import { wrapReviewOnly } from "./review-only.ts";

export interface ReviewerNote {
	blockId: string;
	text: string;
	revealedBy?: string;
}

export interface CoursePages {
	ids: ReadonlySet<string>;
	files: ReadonlySet<string>;
}

type LinkProblem = "empty" | "placeholder" | "missingPage";

const STRINGS = {
	en: {
		empty: (text: string) => `Link “${text}” has no destination.`,
		placeholder: (text: string, href: string) =>
			`Link “${text}” goes to “${href}”, which looks like a placeholder.`,
		missingPage: (text: string, href: string) =>
			`Link “${text}” goes to “${href}”, a page this course doesn’t have.`,
		image: (name: string) => `Image “${name}” has no alt text and isn’t marked decorative.`,
		unnamedImage: "An image has no alt text and isn’t marked decorative.",
		afterChoice: (label: string, question: string, condition: string) =>
			`“${label}” appears only after a choice in “${question}” (${condition}).`,
		when: (label: string, condition: string) => `“${label}” appears only when ${condition}.`,
		thisBlock: "This block",
		and: " and ",
		or: " or ",
		comparisons: {
			is: "is",
			isNot: "is not",
			contains: "contains",
			isAnyOf: "is one of",
			isEmpty: "is empty",
			isNotEmpty: "is not empty",
		} as Record<string, string>,
	},
	fr: {
		empty: (text: string) => `Le lien « ${text} » n’a pas de destination.`,
		placeholder: (text: string, href: string) =>
			`Le lien « ${text} » mène à « ${href} », qui semble être un espace réservé.`,
		missingPage: (text: string, href: string) =>
			`Le lien « ${text} » mène à « ${href} », une page que ce cours n’a pas.`,
		image: (name: string) =>
			`L’image « ${name} » n’a pas de texte de remplacement et n’est pas marquée comme décorative.`,
		unnamedImage:
			"Une image n’a pas de texte de remplacement et n’est pas marquée comme décorative.",
		afterChoice: (label: string, question: string, condition: string) =>
			`« ${label} » n’apparaît qu’après un choix dans « ${question} » (${condition}).`,
		when: (label: string, condition: string) => `« ${label} » n’apparaît que si ${condition}.`,
		thisBlock: "Ce bloc",
		and: " et ",
		or: " ou ",
		comparisons: {
			is: "est",
			isNot: "n’est pas",
			contains: "contient",
			isAnyOf: "est l’un de",
			isEmpty: "est vide",
			isNotEmpty: "n’est pas vide",
		} as Record<string, string>,
	},
};

const SYMBOLS: Record<string, string> = { gt: ">", lt: "<", gte: ">=", lte: "<=" };
const ANCHOR = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
const HREF = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const PLACEHOLDER_HOST =
	/^(?:[a-z][a-z\d+.-]*:)?(?:\/\/)?(?:[^/?#]*\.)?example\.(?:com|org|net)(?:[/:?#]|$)/i;
const PLACEHOLDER_WORD = /\b(?:todo|tbd|placeholder)\b/i;
const SCHEME = /^[a-z][a-z\d+.-]*:/i;

function plain(html: string): string {
	return htmlToPlainText(html).replace(/\s+/g, " ").trim();
}

function short(text: string): string {
	const characters = Array.from(text);
	return characters.length > 60 ? `${characters.slice(0, 59).join("")}…` : text;
}

function blockLabel(block: PraxityBlock | undefined): string {
	if (!block) return "";
	const data = block.data as Record<string, unknown>;
	const html =
		block.type === "assessment"
			? blocksToText(data.stem ?? data.question)
			: [data.title, data.content, data.text, data.label].find(
					(value): value is string => typeof value === "string" && value.trim() !== "",
				);
	return short(typeof html === "string" ? plain(html) : "");
}

function linkProblem(rawHref: string, pages: CoursePages): LinkProblem | null {
	const href = fullyDecodeEntities(rawHref).trim();
	if (!href) return "empty";
	if (href === "#" || PLACEHOLDER_HOST.test(href) || PLACEHOLDER_WORD.test(href))
		return "placeholder";
	if (SCHEME.test(href) || href.startsWith("#") || href.startsWith("/")) return null;
	const file = href.split(/[?#]/)[0].replace(/^\.\//, "");
	return /^[^/]+\.html?$/i.test(file) && !pages.files.has(file) ? "missingPage" : null;
}

function ownStrings(value: unknown, found: string[] = []): string[] {
	if (typeof value === "string") {
		found.push(value);
	} else if (Array.isArray(value)) {
		for (const item of value) if (!isLogicBlock(item)) ownStrings(item, found);
	} else if (value && typeof value === "object" && !isLogicBlock(value)) {
		for (const [key, child] of Object.entries(value))
			if (!isInlineProjectionMetadataKey(key, { keepDisplay: true })) ownStrings(child, found);
	}
	return found;
}

function blockLinks(block: PraxityBlock): { text: string; href: string }[] {
	const data = block.data as Record<string, unknown>;
	if (block.type === "button" && data.action !== "goToPage")
		return [
			{
				text: plain(typeof data.text === "string" ? data.text : ""),
				href: typeof data.href === "string" ? data.href : "",
			},
		];
	return ownStrings(data).flatMap((value) =>
		Array.from(value.matchAll(ANCHOR), ([, attributes = "", inner = ""]) => {
			const href = HREF.exec(attributes);
			return href ? [{ text: plain(inner), href: href[1] ?? href[2] ?? "" }] : [];
		}).flat(),
	);
}

function blockImages(block: PraxityBlock): Record<string, unknown>[] {
	const data = block.data as Record<string, unknown>;
	const type = block.type as string;
	const record = (value: unknown) =>
		value && typeof value === "object" ? [value as Record<string, unknown>] : [];
	if (type === "image") return needsAltText(data, block.a11y) ? [data] : [];
	if (type !== "imageComparison" && type !== "comparison") return [];
	return [
		...record(data.beforeImage),
		...record(data.afterImage),
		...(type === "comparison" && Array.isArray(data.images)
			? data.images.flatMap(record)
			: []),
	].filter((image) => needsAltText(image));
}

function imageName(src: unknown): string {
	if (typeof src !== "string" || src.startsWith("data:")) return "";
	const file = src.split(/[?#]/)[0].split("/").pop() ?? "";
	try {
		return decodeURIComponent(file);
	} catch {
		return file;
	}
}

export function pageReviewerNotes(
	blocks: readonly PraxityBlock[],
	pages: CoursePages,
	locale: string,
): ReviewerNote[] {
	const t = STRINGS[resolveLocale(locale)];
	const flat = flattenLogicBlocks(blocks as PraxityBlock[]);
	const order = new Map(flat.map((block, index) => [block.id, index]));
	const byId = new Map(flat.map((block) => [block.id, block]));
	const notes: ReviewerNote[] = [];
	const describe = (conditions: LogicConditions) =>
		conditions.rules
			.map((rule) => {
				const comparison =
					t.comparisons[rule.comparison] ?? SYMBOLS[rule.comparison] ?? rule.comparison;
				const subject = rule.source.startsWith("block:")
					? (rule.field ?? "")
					: rule.source.replace(/^variable:/, "");
				const value = Array.isArray(rule.value) ? rule.value.join(", ") : String(rule.value);
				return [
					subject,
					comparison,
					["isEmpty", "isNotEmpty"].includes(rule.comparison) ? "" : value,
				]
					.filter(Boolean)
					.join(" ");
			})
			.join(conditions.operator === "or" ? t.or : t.and);
	const reveal = (blockId: string, conditions: LogicConditions) => {
		const block = byId.get(blockId);
		if (!block) return;
		const label = blockLabel(block) || t.thisBlock;
		const source = conditions.rules.find((rule) => rule.source.startsWith("block:"))?.source;
		const question = source
			? byId.get(resolveBlockRef(flat, source.slice("block:".length)))
			: undefined;
		const condition = describe(conditions);
		notes.push(
			question
				? {
						blockId,
						text: t.afterChoice(
							label,
							blockLabel(question) || question.name || question.id,
							condition,
						),
						revealedBy: question.id,
					}
				: { blockId, text: t.when(label, condition) },
		);
	};

	for (const block of flat) {
		const data = block.data as Record<string, unknown>;
		for (const link of blockLinks(block)) {
			const problem = linkProblem(link.href, pages);
			if (problem)
				notes.push({ blockId: block.id, text: t[problem](link.text || link.href, link.href) });
		}
		const target = typeof data.targetPageId === "string" ? data.targetPageId.trim() : "";
		if (block.type === "button" && data.action === "goToPage" && !pages.ids.has(target)) {
			const text = plain(typeof data.text === "string" ? data.text : "");
			notes.push({
				blockId: block.id,
				text: target ? t.missingPage(text || target, target) : t.empty(text),
			});
		}
		for (const image of blockImages(block)) {
			const name = imageName(image.src);
			notes.push({ blockId: block.id, text: name ? t.image(name) : t.unnamedImage });
		}
		if (typeof data.visible === "string" && data.visible.trim())
			reveal(block.id, compileVisibleExpression(data.visible));
		if (block.type === "logic" && Array.isArray(data.actions)) {
			const conditions = data.conditions as LogicConditions | undefined;
			if (!conditions || !Array.isArray(conditions.rules)) continue;
			for (const action of data.actions) {
				const normalized = normalizeAction(action);
				if (normalized?.type !== "show") continue;
				for (const ref of normalized.targets) reveal(resolveBlockRef(flat, ref), conditions);
			}
		}
	}
	return notes
		.map((note, index) => ({ note, index }))
		.sort(
			(a, b) =>
				(order.get(a.note.blockId) ?? 0) - (order.get(b.note.blockId) ?? 0) || a.index - b.index,
		)
		.map(({ note }) => note);
}

export function renderReviewerNotes(notes: readonly ReviewerNote[]): string {
	return wrapReviewOnly(
		"reviewer-notes",
		`<script type="application/json" data-praxity-reviewer-notes>${escapeJsonForScript(JSON.stringify(notes))}</script>`,
	);
}
