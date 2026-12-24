import type {
	HiddenPassMarkQuestion,
	MissingAsset,
	MissingAssetError,
} from "@praxity/export-pipeline";
import type { ReadLessonResult } from "@praxity/grammar";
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

export function hiddenQuestionWarnings(
	hidden: readonly HiddenPassMarkQuestion[],
	lessons: ReadonlyMap<string, ReadLessonResult>,
	locale?: "en" | "fr",
): AuthorWarning[] {
	const t = exportTranslator(locale);
	return hidden.flatMap(({ ruleId, countedId, isGroup }) =>
		[...lessons].flatMap(([file, { spans }]) => {
			const rule = spans.get(ruleId);
			const counted = spans.get(countedId);
			if (!rule || !counted) return [];
			const line = rule.startLine + 1;
			const target = `${file}:${counted.startLine + 1}`;
			return {
				code: "scored-question-hidden",
				severity: "warning" as const,
				file,
				line,
				message: t(isGroup ? "groupHidden" : "questionHidden", { line, target }),
				hint: t(isGroup ? "groupHiddenHint" : "questionHiddenHint"),
			};
		}),
	);
}

export function requiredAssetWarnings(
	{ kind, assets }: MissingAssetError,
	lessons: ReadonlyMap<string, ReadLessonResult>,
	logoFile: string,
	locale?: "en" | "fr",
): AuthorWarning[] {
	const t = exportTranslator(locale);
	return assets.flatMap(({ path, nodeIds }) => {
		const askingLessons = [...lessons].filter(([, read]) =>
			nodeIds.some((id) => read.spans.has(id)),
		);
		const files = {
			caption: () => askingLessons.map(([file]) => file),
			avatar: () =>
				askingLessons.map(([file, { frontmatter }]) =>
					Object.values(frontmatter.cast ?? {}).some(
						(speaker) => (speaker as { avatar?: unknown } | null)?.avatar === path,
					)
						? file
						: "course.yaml",
				),
			narration: () => ["narration.yaml"],
			"local brand logo": () => [logoFile],
		}[kind]();
		return [...new Set(files)].map((file) => ({
			code: "required-asset-missing",
			severity: "warning" as const,
			file,
			message: t("assetMissing", { path }),
			hint: t("requiredAssetHint"),
		}));
	});
}

export function unreadableAssetsWarning(locale?: "en" | "fr"): AuthorWarning {
	const t = exportTranslator(locale);
	return {
		code: "assets-unreadable",
		severity: "warning",
		file: "assets",
		message: t("assetsUnreadable"),
		hint: t("assetsUnreadableHint"),
	};
}
