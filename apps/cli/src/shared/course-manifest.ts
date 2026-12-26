import { intendedLanguageTag, languageTag } from "@praxity/content-model/language-tag";
import {
	type DialogueCast,
	normalizeDialogueCast,
	normalizeLineEndings,
	type PronunciationConfig,
} from "@praxity/grammar";
import { parse as parseYaml } from "yaml";

export interface CourseManifest {
	title: string;
	description?: string;
	locale?: string;
	courseHomeUrl?: string;
	narrationEnabled?: boolean;
	moduleDeck?: boolean;
	theme?: string;
	lessons: string[];
	design: Record<string, unknown>;
	pronunciation?: PronunciationConfig;
	cast?: DialogueCast;
	castRaw?: unknown;
	castWarnings?: string[];
}

export interface ManifestValidation {
	missingFiles: string[];
	unlistedFiles: string[];
	duplicates: string[];
}

const courseSettingMessages = {
	courseHomeUrl: {
		en: "courseHomeUrl must be a relative URL or an absolute HTTPS URL.",
		fr: "courseHomeUrl doit être une URL relative ou une URL HTTPS absolue.",
	},
	locale: {
		en: "The language code in course.yaml (locale) isn’t valid. Use {code}.",
		fr: "Le code de langue dans course.yaml (locale) n’est pas valide. Utilisez {code}.",
	},
	defaultLocale: {
		en: "The language code in workspace.praxity.yaml (defaultLocale) isn’t valid. Use {code}.",
		fr: "Le code de langue dans workspace.praxity.yaml (defaultLocale) n’est pas valide. Utilisez {code}.",
	},
	pageBreakHide: {
		en: "Studio no longer hides pages with design.componentDefaults.pageBreak.hide. Delete this setting from course.yaml and from the lessons. Then add {hide=true} to the title of each page that should stay hidden, as in # Page title {hide=true}.",
		fr: "Studio ne masque plus les pages avec design.componentDefaults.pageBreak.hide. Supprimez ce réglage de course.yaml et des leçons. Ajoutez ensuite {hide=true} au titre de chaque page qui doit rester masquée, comme dans # Titre de la page {hide=true}.",
	},
};
const codeExamples = { en: "a code such as en, fr or fr-CA", fr: "un code comme en, fr ou fr-CA" };

export class CourseSettingError extends Error {
	constructor(
		readonly setting: keyof typeof courseSettingMessages,
		locale = "en",
		readonly value?: unknown,
	) {
		const language = locale.startsWith("fr") ? "fr" : "en";
		super(
			courseSettingMessages[setting][language].replace(
				"{code}",
				intendedLanguageTag(value) ?? codeExamples[language],
			),
		);
	}

	static in(locale: string, error: unknown): CourseSettingError | undefined {
		const found = [error, error instanceof Error ? error.cause : undefined].find(
			(candidate) => candidate instanceof CourseSettingError,
		);
		return found && new CourseSettingError(found.setting, locale, found.value);
	}
}

export function parseLanguageSetting(
	setting: "locale" | "defaultLocale",
	value: unknown,
	locale = "en",
): string | undefined {
	if (value == null) return undefined;
	if (String(value).trim() === "") return "";
	const language = languageTag(value);
	if (language) return language;
	throw new CourseSettingError(setting, locale, value);
}

function parseCourseHomeUrl(value: unknown, locale: string): string | undefined {
	if (value === undefined) return undefined;
	if (
		typeof value !== "string" ||
		!value ||
		value !== value.trim() ||
		/[\u0000-\u001f\u007f\\]/u.test(value) ||
		value.startsWith("//")
	) {
		throw new CourseSettingError("courseHomeUrl", locale);
	}
	const hasScheme = /^[a-z][a-z\d+.-]*:/iu.test(value);
	try {
		const url = new URL(value, "https://course.invalid/");
		if (url.protocol === "https:" && (!hasScheme || /^https:\/\//iu.test(value))) return value;
	} catch {}
	throw new CourseSettingError("courseHomeUrl", locale);
}

export function parseCourseManifest(yamlContent: string, locale = "en"): CourseManifest {
	let raw: Record<string, unknown> = {};
	try {
		const parsed = parseYaml(normalizeLineEndings(yamlContent));
		if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
			raw = parsed as Record<string, unknown>;
		}
	} catch {}

	if (raw.moduleDeck !== undefined && typeof raw.moduleDeck !== "boolean") {
		throw new Error("moduleDeck must be a boolean");
	}
	const language = parseLanguageSetting("locale", raw.locale, locale);
	const { cast, warnings: castWarnings } = normalizeDialogueCast(raw.cast, language ?? "en");

	return {
		title: typeof raw.title === "string" ? raw.title : "",
		description: typeof raw.description === "string" ? raw.description : undefined,
		locale: language,
		...(raw.courseHomeUrl === undefined
			? {}
			: {
					courseHomeUrl: parseCourseHomeUrl(raw.courseHomeUrl, locale),
				}),
		moduleDeck: raw.moduleDeck as boolean | undefined,
		narrationEnabled: typeof raw.narrationEnabled === "boolean" ? raw.narrationEnabled : undefined,
		theme: typeof raw.theme === "string" ? raw.theme : undefined,
		lessons: Array.isArray(raw.lessons)
			? raw.lessons.filter((item): item is string => typeof item === "string")
			: [],
		design:
			raw.design && typeof raw.design === "object" && !Array.isArray(raw.design)
				? (raw.design as Record<string, unknown>)
				: {},
		pronunciation:
			raw.pronunciation && typeof raw.pronunciation === "object"
				? (raw.pronunciation as PronunciationConfig)
				: undefined,
		cast: Object.keys(cast).length ? cast : undefined,
		...(Object.hasOwn(raw, "cast") ? { castRaw: raw.cast } : {}),
		...(castWarnings.length ? { castWarnings } : {}),
	};
}

export function validateManifest(
	manifest: CourseManifest,
	praxFilesOnDisk: string[],
): ManifestValidation {
	const seen = new Set<string>();
	const duplicates: string[] = [];
	for (const lesson of manifest.lessons) {
		if (seen.has(lesson)) {
			duplicates.push(lesson);
		}
		seen.add(lesson);
	}

	const listedSet = new Set(manifest.lessons);
	const diskSet = new Set(praxFilesOnDisk);

	return {
		missingFiles: manifest.lessons.filter((f) => !diskSet.has(f)),
		unlistedFiles: praxFilesOnDisk.filter((f) => !listedSet.has(f)),
		duplicates,
	};
}
