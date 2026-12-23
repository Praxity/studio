import path from "node:path";
import {
	extractDesktopDesignFromFrontmatter,
	resolveCourseColorTokens,
} from "@praxity/export-pipeline";
import {
	findFrontmatterRange,
	lessonSourceText,
	normalizeLineEndings,
	resolveCoursePresetId,
} from "@praxity/grammar";
import { colorToHex } from "@praxity/shared-blocks/color-math";
import { parse as parseYaml } from "yaml";
import {
	type DesignWarning,
	designWarningMessage,
	resolveDesignSettings,
} from "../../shared/settings-inheritance";
import cliEn from "../cli-messages/en.json" with { type: "json" };
import cliFr from "../cli-messages/fr.json" with { type: "json" };
import { readCourseManifestData } from "../course-manifest-io";
import { resolveLessonSources } from "../lesson-source";
import { missingLessonWarnings } from "../missing-lessons";
import { withProjectFileTransaction } from "../project-file-transactions";
import type { AuthorWarning } from "./accessibility-enforcement";
import { buildAdmittedCoursePreviewInput } from "./build-export-input-from-project";

export const INSPECT_DESIGN_SCHEMA = "praxity-inspect-design/0";

type Mode = "light" | "dark";
const ROLES = ["background", "text", "accent", "success", "warning", "error"] as const;
const SHARED_ACCENT = {
	buttonBackground: "button-background",
	buttonText: "button-text",
	focus: "focus",
	link: "link",
	secondary: "secondary",
	tertiary: "tertiary",
} as const;
const NO_EFFECT_KEYS = [
	"colorButtonBackground",
	"colorButtonText",
	"colorSecondary",
	"colorTertiary",
];
const MOTION_KEYS = ["motionEntrance", "motionStagger", "slideTransition"] as const;

function roleKeys(role: (typeof ROLES)[number], mode: Mode): string[] {
	const key = `color${role[0].toUpperCase()}${role.slice(1)}`;
	const suffix = mode === "dark" ? "Dark" : "Light";
	if (role === "background") return [key, `${key}${suffix}`];
	return role === "text" || role === "accent" ? [key] : [key, `${key}On${suffix}`];
}

const PUBLISHED_KEYS = new Set([
	"palette",
	"colorMode",
	"typography",
	"customCss",
	...MOTION_KEYS,
	...NO_EFFECT_KEYS,
	...ROLES.flatMap((role) => [...roleKeys(role, "light"), ...roleKeys(role, "dark")]),
]);

export interface AuthoredSetting {
	path: string;
	value: unknown;
	file: string;
}

export interface SavedSetting extends AuthoredSetting {
	differs: boolean;
}

export interface DesignInspection {
	schema: typeof INSPECT_DESIGN_SCHEMA;
	studioVersion: string;
	course: { id: string | null; title: string; locale: string };
	sources: string[];
	palette: { generated: string; saved: SavedSetting[] };
	colorMode: "light" | "dark" | "auto";
	colors: Array<{
		role: (typeof ROLES)[number];
		mode: Mode;
		generated: string;
		saved: SavedSetting[];
	}>;
	sharedAccent: Array<{ mode: Mode } & Record<keyof typeof SHARED_ACCENT, string>>;
	noEffect: AuthoredSetting[];
	typography: { pairing: string; body: string; headings: string; saved: SavedSetting[] };
	motion: Record<(typeof MOTION_KEYS)[number], string>;
	customCss: Omit<AuthoredSetting, "value"> | null;
	pageStyles: string[];
	notPublished: Array<{ file: string; path: string }>;
	warnings: Array<DesignWarning | AuthorWarning>;
}

function designOf(frontmatter: unknown): Record<string, unknown> {
	const design = (frontmatter as { design?: unknown } | undefined)?.design;
	return design && typeof design === "object" && !Array.isArray(design)
		? (design as Record<string, unknown>)
		: {};
}

function savedDesign(source: string | undefined, parsed: Record<string, unknown>) {
	const range = source === undefined ? null : findFrontmatterRange(source);
	if (!source || !range || range.endIndex === -1 || !Object.keys(parsed).length) return {};
	return designOf(parseYaml(normalizeLineEndings(source.slice(range.yamlStart, range.yamlEnd))));
}

export function inspectDesign(
	projectDir: string,
	studioVersion: string,
	viewerVersionPath: string,
	locale: "en" | "fr",
): Promise<DesignInspection> {
	return withProjectFileTransaction(projectDir, async (root) => {
		const data = await readCourseManifestData(root, { requireManifest: true });
		const { manifest, orderedLessons } = data;
		if (!orderedLessons.length)
			throw new Error((locale === "fr" ? cliFr : cliEn).sessionRefusals.lessons);
		const identity = await resolveLessonSources(root);
		const input = await buildAdmittedCoursePreviewInput(
			{
				projectDir: root,
				scope: "course",
				loadAssets: false,
				allowMissingLessons: true,
				completionThreshold: 0,
				viewerVersionPath,
			},
			identity,
		);
		const [first, ...later] = orderedLessons;
		const firstRead = identity.lessons.get(first);
		const firstDesign = designOf(firstRead?.frontmatter);
		const files = [
			["course.yaml", designOf(manifest)],
			[first, savedDesign(firstRead && lessonSourceText(firstRead), firstDesign)],
		] as const;
		const authored = (key: string): AuthoredSetting[] =>
			files.flatMap(([file, design]) => {
				let value: unknown = design;
				for (const part of key.split(".")) {
					if (!value || typeof value !== "object" || !Object.hasOwn(value, part)) return [];
					value = (value as Record<string, unknown>)[part];
				}
				return [{ path: `design.${key}`, value, file }];
			});
		const saved = (
			key: string,
			generated: string,
			same = (value: unknown) => value === generated,
		) => authored(key).map((setting) => ({ ...setting, differs: !same(setting.value) }));
		const published = extractDesktopDesignFromFrontmatter(input.frontmatter);
		const colorMode = published.colorMode ?? "light";
		const generated = resolveCourseColorTokens(published);
		const modes: Mode[] = colorMode === "auto" ? ["light", "dark"] : [colorMode];
		const tokens = (mode: Mode) =>
			(mode === "dark" && generated.dark ? generated.dark : generated.root) as Record<
				string,
				string
			>;
		const palette = resolveCoursePresetId(published.theme?.palette);
		const pairing = published.typography?.pairing ?? "sans";
		const body = published.typography?.body.fontFamily[0] ?? "";
		const headings = published.typography?.headings.fontFamily[0] ?? "";
		const firstFont = (value: unknown) => (Array.isArray(value) ? value[0] : value);
		const customCss = published.customCss ? authored("customCss").at(-1) : undefined;
		return {
			schema: INSPECT_DESIGN_SCHEMA,
			studioVersion,
			course: {
				id: identity.identity.course.courseId,
				title: manifest.title || path.basename(root),
				locale: input.locale ?? "en",
			},
			sources: ["course.yaml", ...(Object.keys(firstDesign).length ? [first] : [])],
			palette: { generated: palette, saved: saved("palette", palette) },
			colorMode,
			colors: ROLES.flatMap((role) =>
				modes.map((mode) => {
					const value = tokens(mode)[`--praxity-color-${role}`];
					return {
						role,
						mode,
						generated: value,
						saved: roleKeys(role, mode).flatMap((key) =>
							saved(key, value, (raw) => typeof raw === "string" && colorToHex(raw) === value),
						),
					};
				}),
			),
			sharedAccent: modes.map((mode) => ({
				mode,
				...(Object.fromEntries(
					Object.entries(SHARED_ACCENT).map(([name, token]) => [
						name,
						tokens(mode)[`--praxity-color-${token}`],
					]),
				) as Record<keyof typeof SHARED_ACCENT, string>),
			})),
			noEffect: NO_EFFECT_KEYS.flatMap(authored),
			typography: {
				pairing,
				body,
				headings,
				saved: [
					...saved("typography.pairing", pairing),
					...saved("typography.body.fontFamily", body, (raw) => firstFont(raw) === body),
					...saved(
						"typography.headings.fontFamily",
						headings,
						(raw) => firstFont(raw) === headings,
					),
				],
			},
			motion: {
				motionEntrance: published.motionEntrance ?? "none",
				motionStagger: published.motionStagger ?? "none",
				slideTransition: published.slideTransition ?? "none",
			},
			customCss: customCss ? { path: customCss.path, file: customCss.file } : null,
			pageStyles: orderedLessons.filter((file) => {
				const frontmatter = identity.lessons.get(file)?.frontmatter as
					| Record<string, unknown>
					| undefined;
				const registry = frontmatter?.pageStyles ?? frontmatter?.styles;
				return !!registry && typeof registry === "object" && Object.keys(registry).length > 0;
			}),
			notPublished: later.flatMap((file) =>
				Object.keys(designOf(identity.lessons.get(file)?.frontmatter))
					.filter((key) => PUBLISHED_KEYS.has(key))
					.map((key) => ({ file, path: `design.${key}` })),
			),
			warnings: [
				...(await missingLessonWarnings(root, data, locale)),
				...resolveDesignSettings(
					null,
					manifest,
					(firstRead?.frontmatter ?? {}) as Record<string, unknown>,
				).designWarnings.map(({ source, ...warning }) => ({
					...warning,
					file: source === "course" ? "course.yaml" : first,
					message: designWarningMessage(warning, locale),
				})),
			],
		};
	});
}
