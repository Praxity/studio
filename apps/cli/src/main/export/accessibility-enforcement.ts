import type { DesktopExportInput } from "@praxity/export-pipeline";
import {
	type ReadLessonResult,
	readLessonsAt,
	ruleTargetDiagnostics,
	settingsWithoutEffect,
} from "@praxity/grammar";
import { matchingDesktopAssetPath } from "@praxity/shared-blocks/desktop-asset-path";
import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import type { PraxityPage } from "@praxity/shared-blocks/types";
import { createTranslator } from "use-intl/core";
import en from "../../shared/messages/en.json" with { type: "json" };
import fr from "../../shared/messages/fr.json" with { type: "json" };
import {
	type A11yIssue,
	checkCourseAccessibility,
	checkLessonTitleAccessibility,
	collectAllBlocksDeep,
} from "../accessibility/checker";
import { findFlashingGifSources, type GifSkipReason } from "../accessibility/gif-flash-detector";
import { isExportBlockingIssue } from "../accessibility/rule-metadata";
import { checkWriteDistractorsAccessibility } from "../accessibility/write-distractors-advice";

export interface AuthorWarning {
	code: string;
	severity: "warning";
	file: string;
	line?: number;
	message: string;
	hint: string;
}

export function lessonAuthorWarnings(
	lesson: Pick<ReadLessonResult, "frontmatter" | "tree">,
	file: string,
	locale: string,
	pdf = false,
): AuthorWarning[] {
	const t = createTranslator({
		locale,
		messages: resolveLocale(locale) === "fr" ? fr : en,
		namespace: "a11yAudit",
	});
	const titles = checkLessonTitleAccessibility(lesson.frontmatter, file).map(
		(issue): AuthorWarning => ({
			code: issue.rule,
			severity: "warning",
			file,
			message: t("rules.lesson-title.title"),
			hint: t("rules.lesson-title.description"),
		}),
	);
	const settings = settingsWithoutEffect(lesson)
		.filter(({ pdfOnly }) => !pdf || !pdfOnly)
		.map(({ block, setting, pdfOnly, lines }): AuthorWarning => {
			const code = pdfOnly ? "block-setting-pdf-only" : "block-setting-without-effect";
			return {
				code,
				severity: "warning",
				file,
				message: t(`rules.${code}.title`, { block, setting, lines: lines.join(", ") }),
				hint: t(`rules.${code}.description`),
			};
		});
	return [...titles, ...settings];
}

export function logicWarnings(
	files: readonly string[],
	lessons: ReadonlyMap<string, ReadLessonResult>,
	locale: string,
	moduleDeck = false,
): AuthorWarning[] {
	const t = createTranslator({
		locale,
		messages: resolveLocale(locale) === "fr" ? fr : en,
		namespace: "logicAdvice",
	});
	return ruleTargetDiagnostics(readLessonsAt(files, lessons)).map(
		({ code, path, line, message }) => {
			const advice =
				code === "logic-block-other-page"
					? message.args.action
						? "otherPageAction"
						: "otherPage"
					: message.args.kind === "page"
						? "jump"
						: message.args.kind === "variable"
							? "undeclaredVariable"
							: "unknownBlock";
			const args = Object.fromEntries(
				Object.entries(message.args).map(([key, value]) => [key, String(value)]),
			);
			return {
				code,
				severity: "warning" as const,
				file: path,
				message: t(`${advice}.message`, { ...args, line: String(line) }),
				hint: t(
					moduleDeck && advice === "undeclaredVariable" ? `${advice}.slidesHint` : `${advice}.hint`,
					args,
				),
			};
		},
	);
}

export const ACCESSIBILITY_EXPORT_ERROR_PREFIX = "export_accessibility_blocked";

export interface ExportAccessibilityIssue extends A11yIssue {
	file?: string;
	line?: number;
}

export class ExportAccessibilityError extends Error {
	readonly issues: ExportAccessibilityIssue[];

	constructor(issues: ExportAccessibilityIssue[]) {
		super(`${ACCESSIBILITY_EXPORT_ERROR_PREFIX}:${issues.length}`);
		this.name = "ExportAccessibilityError";
		this.issues = issues;
	}
}

export async function findExportBlockingIssues(
	page: PraxityPage,
	sources: readonly ReadLessonResult[],
	readAsset: (relativePath: string) => Promise<Uint8Array>,
	options: {
		checkFlashing?: boolean;
		resolveAssetPath?: (reference: string) => string | undefined;
	} = {},
): Promise<{ issues: A11yIssue[]; blocking: A11yIssue[] }> {
	const uncheckedSources = new Map<string, GifSkipReason>();
	const flashingGifSources =
		options.checkFlashing === false
			? new Set<string>()
			: await findFlashingGifSources([page], readAsset, undefined, {
					resolveAssetPath: options.resolveAssetPath,
					uncheckedSources,
				});
	const { issues } = checkCourseAccessibility([page], {
		flashingGifSources,
		uncheckedGifSources: uncheckedSources,
	});
	const blocking = [
		...issues,
		...sources.flatMap((read) =>
			read.pages.flatMap((sourcePage) =>
				checkWriteDistractorsAccessibility(sourcePage.id, collectAllBlocksDeep(sourcePage.blocks), {
					read,
				}),
			),
		),
	].filter(isExportBlockingIssue);
	return { issues, blocking };
}

export async function assertExportAccessibility(
	input: DesktopExportInput,
	enforcementEnabled = true,
	readAsset: (relativePath: string) => Promise<Uint8Array> = async (relativePath) => {
		const bytes = input.resolvedAssets.get(relativePath);
		if (!bytes) throw new Error(`Missing export asset: ${relativePath}`);
		return bytes;
	},
	sources: ReadonlyMap<string, ReadLessonResult> = new Map(),
	options: { locale?: string; authorWarnings?: AuthorWarning[]; checkFlashing?: boolean } = {},
): Promise<ExportAccessibilityIssue[]> {
	const rawTitle = input.frontmatter?.title;
	const title =
		typeof rawTitle === "string" && rawTitle.trim().length > 0 ? rawTitle.trim() : "Course export";
	const locale = options.locale ?? input.locale;
	const t = createTranslator({
		locale,
		messages: resolveLocale(locale) === "fr" ? fr : en,
		namespace: "a11yAudit",
	});
	const assetPaths = new Set(input.resolvedAssets.keys());
	const { issues, blocking } = await findExportBlockingIssues(
		{ id: "export", title, blocks: Array.isArray(input.blocks) ? input.blocks : [] },
		[...sources.values()],
		readAsset,
		{
			checkFlashing: options.checkFlashing,
			resolveAssetPath: (reference) => matchingDesktopAssetPath(reference, assetPaths),
		},
	);
	for (const issue of issues.filter((issue) => issue.rule === "gif-flash-unchecked"))
		options.authorWarnings?.push({
			code: issue.rule,
			severity: "warning",
			file: issue.sourceLocation,
			message: t("rules.gif-flash-unchecked.description", issue.messageValues),
			hint: t("rules.gif-flash-unchecked.guidance.bullet1"),
		});

	const criticalIssues = blocking.map((issue): ExportAccessibilityIssue => {
		const rule = issue.rule as "empty-link";
		const [file, read] =
			[...sources].find(([, read]) => issue.blockId && read.spans.has(issue.blockId)) ?? [];
		const span = read?.spans.get(issue.blockId ?? "");
		return {
			...issue,
			message:
				issue.rule === "gif-flash-threshold"
					? `${issue.sourceLocation}: ${t("rules.gif-flash-threshold.description")}`
					: t.has(`rules.${rule}.description`)
						? `${t(`rules.${rule}.title`)}. ${t(`rules.${rule}.description`)}`
						: issue.message,
			...(file && span ? { file, line: span.startLine + 1 } : {}),
		};
	});

	if (enforcementEnabled && criticalIssues.length > 0) {
		throw new ExportAccessibilityError(criticalIssues);
	}

	return criticalIssues;
}
