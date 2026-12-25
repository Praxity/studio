import {
	type DesignSettingWarning,
	getDesignSettingWarnings,
	ignoredLessonLayout,
	mergeTypography,
	normalizeDeckDesign,
	normalizeTypography,
	resolveDesignNavArchetype,
} from "@praxity/grammar";
import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import { createTranslator } from "use-intl/core";
import { type CourseManifest, CourseSettingError, parseLanguageSetting } from "./course-manifest";
import en from "./messages/en.json" with { type: "json" };
import fr from "./messages/fr.json" with { type: "json" };
import type { WorkspaceConfig } from "./types";

export interface ResolvedSettings {
	locale: string;
	localeSource: "lesson" | "course" | "workspace" | "default";
	theme: string | undefined;
	design: Record<string, unknown>;
	designWarnings: Array<DesignSettingWarning & { source: "course" | "lesson"; message: string }>;
}

export type DesignWarning = Omit<ResolvedSettings["designWarnings"][number], "source"> & {
	file: string;
};

export function resolveNarrationLocale(
	lessonLanguage: unknown,
	courseLocale: unknown,
): "en" | "fr" {
	const language =
		lessonLanguage === "en" || lessonLanguage === "fr" ? lessonLanguage : courseLocale;
	return language === "fr" ? "fr" : "en";
}

export function resolveDesignSettings(
	workspace: WorkspaceConfig | null,
	course: CourseManifest,
	lessonFrontmatter: Record<string, unknown>,
): ResolvedSettings {
	const lessonLocale =
		typeof lessonFrontmatter.lang === "string" ? lessonFrontmatter.lang.trim() : "";
	const workspaceLocale =
		lessonLocale || course.locale
			? undefined
			: parseLanguageSetting("defaultLocale", workspace?.defaultLocale);
	const locale = lessonLocale || course.locale || workspaceLocale || "en";
	const localeSource = lessonLocale
		? "lesson"
		: course.locale
			? "course"
			: workspaceLocale
				? "workspace"
				: "default";
	const theme = course.theme ?? workspace?.defaultTheme;

	const authoredLessonDesign =
		lessonFrontmatter.design &&
		typeof lessonFrontmatter.design === "object" &&
		!Array.isArray(lessonFrontmatter.design)
			? (lessonFrontmatter.design as Record<string, unknown>)
			: {};
	for (const design of [course.design, authoredLessonDesign]) {
		const defaults = design?.componentDefaults as
			| { pageBreak?: { hide?: unknown } | null }
			| null
			| undefined;
		if (defaults?.pageBreak?.hide === true) throw new CourseSettingError("pageBreakHide", locale);
	}
	const ignoredLayout =
		course.moduleDeck === true
			? undefined
			: ignoredLessonLayout(course.design, authoredLessonDesign);
	const ignoredKeys: string[] = ignoredLayout?.keys ?? [];
	const lessonDesign = Object.fromEntries(
		Object.entries(authoredLessonDesign).filter(([key]) => !ignoredKeys.includes(key)),
	);

	const design = { ...course.design, ...lessonDesign };
	if (course.design?.deck !== undefined || lessonDesign.deck !== undefined) {
		design.deck = {
			...normalizeDeckDesign(course.design?.deck),
			...normalizeDeckDesign(lessonDesign.deck),
		};
	}
	const typography = mergeTypography(course.design?.typography, lessonDesign.typography);
	if (typography) design.typography = typography;
	if (
		course.moduleDeck !== true &&
		resolveDesignNavArchetype(course.design) !== "steps" &&
		resolveDesignNavArchetype(design) !== resolveDesignNavArchetype(design, "sidebar")
	)
		design.navLayout = "sidebar";

	const normalized = normalizeTypography(design.typography);
	const designWarnings = (
		[
			["course", course.design],
			["lesson", lessonDesign],
		] as const
	).flatMap(([source, design]) =>
		[
			...getDesignSettingWarnings(design, normalized),
			...(source === "lesson" && ignoredLayout
				? [
						{
							code: "ignored-lesson-layout-setting",
							path: `design.${ignoredLayout.keys[0]}`,
							reason: ignoredLayout.reason,
						} satisfies DesignSettingWarning,
					]
				: []),
		].map((warning) => ({
			...warning,
			source,
			message: designWarningMessage(warning, resolveLocale(locale)),
		})),
	);
	return { locale, localeSource, theme, design, designWarnings };
}

export function designWarningMessage(warning: DesignSettingWarning, locale: "en" | "fr"): string {
	return createTranslator({
		locale,
		messages: locale === "fr" ? fr : en,
		namespace: "a11yAudit",
	})(`rules.${warning.code}.description`, {
		path: warning.path,
		...("pairing" in warning ? { pairing: warning.pairing } : {}),
		...("reason" in warning ? { reason: warning.reason } : {}),
	});
}
