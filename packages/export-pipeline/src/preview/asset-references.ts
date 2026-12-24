import { ASSET_FIELDS } from "@praxity/shared-blocks/constants";
import {
	matchingDesktopAssetPath,
	normalizeDesktopAssetPath,
} from "@praxity/shared-blocks/desktop-asset-path";
import { getFileTypeLabel } from "@praxity/shared-blocks/file-link-utils";
import { isLiteralTextBlockType, type PraxityPage } from "@praxity/shared-blocks/types";
import { decodeHtmlEntities } from "@praxity/shared-blocks/viewer/page-slug";

export interface AssetReference {
	value: string;
	link: boolean;
	nodeIds: readonly string[];
}

export interface MissingAsset {
	path: string;
	nodeIds: readonly string[];
}

const LINK_FIELDS = new Set(["href", "url", "sourceUrl"]);
const MEDIA_FIELDS = new Set<string>(
	ASSET_FIELDS.filter((field) => field !== "url" && field !== "cornerImage"),
);
const INLINE_REFERENCE = /<(?:a|img)\b(?:[^>"]|"[^"]*")*?\s(href|src)="([^"]*)"/g;

function childOf(value: unknown, key: string): unknown {
	return value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
}

export function assetReferences(pages: readonly PraxityPage[]): AssetReference[] {
	const references: AssetReference[] = [];
	const visit = (
		value: unknown,
		key: string,
		nodeIds: readonly string[],
		html = false,
		source?: unknown,
	): void => {
		if (typeof value === "string") {
			if (LINK_FIELDS.has(key) || MEDIA_FIELDS.has(key))
				references.push({ value, link: LINK_FIELDS.has(key), nodeIds });
			else if ((html && value !== source) || value.startsWith("<div data-node-id="))
				for (const [, attribute, reference] of value.matchAll(INLINE_REFERENCE))
					references.push({
						value: decodeHtmlEntities(reference),
						link: attribute === "href",
						nodeIds,
					});
		} else if (value && typeof value === "object") {
			if (isLiteralTextBlockType(childOf(value, "type"))) return;
			const id = childOf(value, "id");
			const owners = typeof id === "string" ? [id, ...nodeIds] : nodeIds;
			const marked = childOf(value, "_htmlFields");
			const htmlFields = Array.isArray(marked) ? marked : [];
			for (const [name, child] of Object.entries(value))
				if (name === "_inline") visit(child, "", owners, true, value);
				else if (!name.startsWith("_"))
					visit(
						child,
						Array.isArray(value) ? "" : name,
						owners,
						html || htmlFields.includes(name) || (name === "content" && typeof child === "string"),
						html ? childOf(source, name) : undefined,
					);
		}
	};
	for (const page of pages) visit(page.blocks, "", [page.id]);
	return references;
}

function localPath({ value, link }: AssetReference): string | undefined {
	const [reference] = value.trim().split(/[?#]/, 1);
	if (!reference || reference.startsWith("//") || /^[a-z][a-z\d+.-]*:/i.test(reference)) return;
	const path = normalizeDesktopAssetPath(reference);
	if (link && !/^(?:\.\.\/)*assets\//.test(path)) {
		const file = getFileTypeLabel(new URL(path, "https://course.invalid/").href);
		if (!file || path.startsWith("../")) return;
	}
	try {
		return decodeURIComponent(path);
	} catch {
		return path;
	}
}

export function missingAssets(
	references: readonly AssetReference[],
	available: ReadonlySet<string>,
): MissingAsset[] {
	return references.flatMap((reference) => {
		const path = localPath(reference);
		return path && !matchingDesktopAssetPath(reference.value.trim(), available)
			? [{ path, nodeIds: reference.nodeIds }]
			: [];
	});
}

export class MissingAssetError extends Error {
	constructor(
		readonly kind: "avatar" | "caption" | "local brand logo" | "narration",
		readonly assets: readonly MissingAsset[],
	) {
		super(`Missing ${kind} asset: ${assets.map(({ path }) => path).join(", ")}`);
		this.name = "MissingAssetError";
	}
}
