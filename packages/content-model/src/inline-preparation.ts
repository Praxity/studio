import { inlineMarkdown, parseInlineMarkdown } from "./inline-markdown";
import type { InlineInteractivity, InlineTerm, InlineTree } from "./inline-tree";
import { renderInlineTree, replaceMentions } from "./inline-tree";
import { narrationDisplayText } from "./narration-display";
import { isLiteralTextBlockType, type PraxityBlock } from "./types";

type RecordData = Record<string, unknown>;
type FieldPath = string | readonly (string | number)[];

export { isInlineProjectionMetadataKey, withoutInlineProjectionMetadata } from "./inline-fields";

const DISPLAY_FIELDS: Record<string, string[]> = {
	heading: ["kicker"],
	note: ["title"],
	image: ["caption"],
	audio: ["title", "caption"],
	video: ["title", "caption"],
	table: ["title", "caption"],
	checklist: ["title"],
	chart: ["title", "subtitle", "caption"],
	stats: ["caption"],
	dialogue: ["caption"],
	card: ["title"],
};

function record(value: unknown): RecordData | undefined {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as RecordData)
		: undefined;
}

function readPath(value: unknown, path: FieldPath): unknown {
	for (const key of typeof path === "string" ? [path] : path) {
		if (!value || typeof value !== "object") return undefined;
		value = (value as Record<string | number, unknown>)[key];
	}
	return value;
}

export const isInlineHtml = (value: string) =>
	/<(?:p|span|strong|em|a|code|mark|s|del|ul|ol|br)\b/i.test(value);

export function inlineTextTree(value: string): InlineTree | undefined {
	return isInlineHtml(value) ? undefined : parseInlineMarkdown(value);
}

export function formatInlineText(
	value: string,
	interactive: InlineInteractivity = true,
	dialogue = false,
): string {
	if (dialogue) value = narrationDisplayText(value);
	return isInlineHtml(value) ? value : inlineMarkdown(value, { interactive });
}

export function getInlineField(
	owner: unknown,
	path: FieldPath,
	interactive: InlineInteractivity = true,
): string {
	const prepared = readPath(record(owner)?._inline, path);
	if (typeof prepared === "string") return prepared;
	const source = readPath(owner, path);
	return typeof source === "string"
		? formatInlineText(source, interactive, Array.isArray(path) && path[0] === "paragraphs")
		: typeof source === "number"
			? String(source)
			: "";
}

export type TermResolver = (term: InlineTerm) => string | undefined;

function mentionHtml(
	source: string,
	interactive: InlineInteractivity,
	resolveTerm: TermResolver,
): string | undefined {
	const tree = parseInlineMarkdown(source);
	const html = replaceMentions(tree, (mention) =>
		resolveTerm(mention) === undefined
			? undefined
			: renderInlineTree({ ...tree, children: [mention] }, { interactive, resolveTerm }),
	);
	if (html === source) return undefined;
	if (isInlineHtml(source)) return html;
	return interactive === true ? renderInlineTree(tree, { interactive, resolveTerm }) : undefined;
}

export function prepareInlineBlocks(
	blocks: PraxityBlock[],
	resolveTerm?: TermResolver,
): PraxityBlock[] {
	const prepared = structuredClone(blocks);
	let changed = false;
	const render = (source: string, interactive: InlineInteractivity = true, dialogue = false) =>
		resolveTerm
			? (mentionHtml(dialogue ? narrationDisplayText(source) : source, interactive, resolveTerm) ??
				source)
			: formatInlineText(source, interactive, dialogue);
	const field = (
		owner: RecordData,
		key: string,
		interactive: InlineInteractivity = true,
		keepTree = false,
	) => {
		const source = owner[key];
		if (typeof source !== "string" || typeof record(owner._inline)?.[key] === "string") return;
		if (resolveTerm && Array.isArray(owner._htmlFields) && owner._htmlFields.includes(key)) return;
		const tree = keepTree && !resolveTerm ? inlineTextTree(source) : undefined;
		const html = tree ? renderInlineTree(tree, { interactive }) : render(source, interactive);
		if (html !== source) {
			owner._inline = { ...record(owner._inline), [key]: html };
			if (tree)
				owner._inlineTrees = {
					...record(owner._inlineTrees),
					[key]: { trees: [tree], display: html },
				};
			changed = true;
		}
	};
	const fieldAt = (owner: RecordData, [key, index]: [string, number]) => {
		const source = readPath(owner, [key, index]);
		const cached = record(owner._inline) ?? {};
		if (typeof source !== "string" || typeof readPath(cached, [key, index]) === "string") return;
		const html = render(source, true, true);
		if (html !== source) {
			const values = Array.isArray(cached[key]) ? [...cached[key]] : [];
			values[index] = html;
			owner._inline = { ...cached, [key]: values };
			changed = true;
		}
	};
	const fields = (
		owner: RecordData,
		keys: string[],
		interactive: InlineInteractivity = true,
		keepTree = false,
	) => {
		for (const key of keys) field(owner, key, interactive, keepTree);
	};
	const items = (
		value: unknown,
		keys: string[],
		interactive: InlineInteractivity = true,
		keepTree = false,
	) => {
		if (!Array.isArray(value)) return;
		for (const item of value) {
			const owner = record(item);
			if (owner) fields(owner, keys, interactive, keepTree);
		}
	};
	const fallbackItems = (
		value: unknown,
		keys: string[],
		interactive: InlineInteractivity = true,
	) => {
		if (!Array.isArray(value)) return;
		for (const item of value) {
			const owner = record(item);
			const key = owner && keys.find((candidate) => typeof owner[candidate] === "string");
			if (owner && key) field(owner, key, interactive);
		}
	};
	const visit = (value: unknown): void => {
		if (Array.isArray(value)) {
			for (const child of value) visit(child);
			return;
		}
		const owner = record(value);
		if (!owner) return;
		const data = record(owner.data);
		if (data && typeof owner.type === "string") {
			if (isLiteralTextBlockType(owner.type)) return;
			fields(
				data,
				(DISPLAY_FIELDS[owner.type] ?? []).filter(
					(key) => key !== "caption" || data.captionEnabled !== false,
				),
			);
			switch (owner.type) {
				case "dialogue":
					if (Array.isArray(data.turns))
						for (const turn of data.turns) {
							const owner = record(turn);
							if (owner && Array.isArray(owner.paragraphs))
								owner.paragraphs.forEach((_, index) => fieldAt(owner, ["paragraphs", index]));
						}
					break;
				case "accordion":
				case "tabs":
					fallbackItems(data.items, ["label", "title"], false);
					break;
				case "sequence":
				case "card":
				case "columns":
					fallbackItems(data.items, ["label", "title"]);
					break;
				case "table": {
					const cells = [data.headers, data.rows].flat(2).map(String);
					if (resolveTerm && cells.every((cell) => render(cell) === cell)) break;
					const cached = record(data._inline) ?? {};
					const cellHtml = (cell: unknown) =>
						(resolveTerm && mentionHtml(String(cell), true, resolveTerm)) ??
						formatInlineText(String(cell));
					if (!cached.headers && Array.isArray(data.headers)) {
						changed = true;
						cached.headers = data.headers.map(cellHtml);
					}
					if (!cached.rows && Array.isArray(data.rows)) {
						changed = true;
						cached.rows = data.rows.map((row) => (Array.isArray(row) ? row.map(cellHtml) : []));
					}
					const { caption, ...beforeCaption } = cached;
					data._inline = caption === undefined ? beforeCaption : { ...beforeCaption, caption };
					break;
				}
				case "checklist":
					items(data.items, ["text"], "links");
					break;
				case "stats":
					items(data.items, ["label"]);
					break;
				case "button":
					field(data, "text", false);
					break;
				case "assessmentGroup":
					field(data, "groupName");
					break;
				case "assessment": {
					const response = record(data.response);
					if (response) {
						items(
							response.options,
							["label", "text", "feedback"],
							false,
							response.type === "choice",
						);
						items(response.items, ["label", "feedback"]);
						items(response.pairs, ["prompt", "feedback"]);
					}
					break;
				}
			}
		}
		for (const [key, child] of Object.entries(owner)) {
			if (!key.startsWith("_")) visit(child);
		}
	};
	visit(prepared);
	return changed ? prepared : blocks;
}
