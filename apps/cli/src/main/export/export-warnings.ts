import type { MissingAsset, MissingAssetError } from "@praxity/export-pipeline";
import { lessonSourceText, type ReadLessonResult } from "@praxity/grammar";
import { createTranslator } from "use-intl/core";
import cliEn from "../cli-messages/en.json" with { type: "json" };
import cliFr from "../cli-messages/fr.json" with { type: "json" };
import type { AuthorWarning } from "./accessibility-enforcement";

function exportTranslator(locale: "en" | "fr" = "en") {
	return createTranslator({
		locale,
		messages: locale === "fr" ? cliFr : cliEn,
		namespace: "exportWarnings",
	});
}

export function outdatedRecordingWarnings(
	file: string,
	count: number,
	locale?: "en" | "fr",
): AuthorWarning[] {
	if (count === 0) return [];
	const t = exportTranslator(locale);
	return [
		{
			code: "narration-outdated",
			severity: "warning",
			file,
			message: t("recordingsOutdated", { count }),
			hint: t("recordingsHint"),
		},
	];
}

export function missingAssetWarnings(
	missing: readonly MissingAsset[],
	lessons: ReadonlyMap<string, ReadLessonResult>,
	locale?: "en" | "fr",
): AuthorWarning[] {
	const t = exportTranslator(locale);
	const places = [...lessons].flatMap(([file, read]) =>
		[...read.spans].map(([id, span]) => [id, { file, line: span.startLine + 1 }] as const),
	);
	const placeOf = new Map(places);
	const warnings = new Map<string, AuthorWarning>();
	for (const { path, nodeIds } of missing) {
		const place = nodeIds.map((id) => placeOf.get(id)).find((entry) => entry !== undefined);
		const { file, line } = place ?? { file: "course.yaml", line: undefined };
		warnings.set(JSON.stringify([file, line, path]), {
			code: "asset-missing",
			severity: "warning",
			file,
			...(line === undefined ? {} : { line }),
			message:
				line === undefined ? t("assetMissing", { path }) : t("assetMissingAtLine", { path, line }),
			hint: t("assetHint"),
		});
	}
	return [...warnings.values()];
}

export function requiredAssetWarnings(
	kind: MissingAssetError["kind"],
	paths: readonly string[],
	lessons: ReadonlyMap<string, ReadLessonResult>,
	locale?: "en" | "fr",
): AuthorWarning[] {
	const t = exportTranslator(locale);
	return paths.flatMap((path) => {
		const lines = [...lessons].flatMap(([file, read]) =>
			lessonSourceText(read)
				.split("\n")
				.flatMap((text, index) => (text.includes(path) ? [{ file, line: index + 1 }] : [])),
		);
		const places: { file: string; line?: number }[] = lines.length
			? lines
			: [{ file: kind === "narration" ? "narration.yaml" : "course.yaml" }];
		return places.map((place) => ({
			code: "required-asset-missing",
			severity: "warning" as const,
			...place,
			message: t("assetMissing", { path }),
			hint: t("requiredAssetHint"),
		}));
	});
}
