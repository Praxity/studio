import { ASSET_FIELDS } from "@praxity/shared-blocks/constants";
import {
	matchingDesktopAssetPath,
	normalizeDesktopAssetPath,
} from "@praxity/shared-blocks/desktop-asset-path";
import { getFileTypeLabel } from "@praxity/shared-blocks/file-link-utils";
import { isInlineProjectionMetadataKey } from "@praxity/shared-blocks/inline-markdown";
import type { PraxityPage } from "@praxity/shared-blocks/types";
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

export function assetReferences(pages: readonly PraxityPage[]): AssetReference[] {
	const references: AssetReference[] = [];
	const visit = (value: unknown, key: string, nodeIds: readonly string[]): void => {
		if (typeof value === "string") {
			if (LINK_FIELDS.has(key) || MEDIA_FIELDS.has(key))
				references.push({ value, link: LINK_FIELDS.has(key), nodeIds });
			else
				for (const [, attribute, reference] of value.matchAll(INLINE_REFERENCE))
					references.push({
						value: decodeHtmlEntities(reference),
						link: attribute === "href",
						nodeIds,
					});
		} else if (Array.isArray(value)) for (const child of value) visit(child, "", nodeIds);
		else if (value && typeof value === "object") {
			const owners =
				"id" in value && typeof value.id === "string" ? [value.id, ...nodeIds] : nodeIds;
			for (const [name, child] of Object.entries(value))
				if (!isInlineProjectionMetadataKey(name, { keepDisplay: true })) visit(child, name, owners);
		}
	};
	for (const page of pages) visit(page.blocks, "", [page.id]);
	return references;
}

function localPath({ value, link }: AssetReference): string | undefined {
	const [reference] = value.trim().split(/[?#]/, 1);
	if (!reference || reference.startsWith("//") || /^[a-z][a-z\d+.-]*:/i.test(reference)) return;
	const path = normalizeDesktopAssetPath(reference);
	if (link && !path.startsWith("assets/")) {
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
