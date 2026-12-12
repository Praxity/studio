import path from "node:path";
import {
	courseColorDesign,
	extractDesktopDesignFromFrontmatter,
	resolveCourseColorTokens,
} from "@praxity/export-pipeline";
import {
	COURSE_PRESET_ALIASES,
	type DesignVariants,
	findFrontmatterRange,
	lessonSourceText,
	migrateCoursePresetDesign,
	normalizeLineEndings,
	resolveCoursePresetId,
} from "@praxity/grammar";
import { colorToHex } from "@praxity/shared-blocks/color-math";
import {
	type DesignColorSeedRole,
	resolveDesignColorSeeds,
} from "@praxity/shared-blocks/themes/resolve-design-tokens";
import { parse as parseYaml } from "yaml";
import { type DesignWarning, designWarningMessage } from "../../shared/settings-inheritance";
import { readCourseManifestData } from "../course-manifest-io";
import { resolveLessonSources } from "../lesson-source";
import { withProjectFileTransaction } from "../project-file-transactions";
import { buildAdmittedCoursePreviewInput } from "./build-export-input-from-project";

export const INSPECT_DESIGN_SCHEMA = "praxity-inspect-design/0";

type Mode = "light" | "dark";
type Role = "background" | "text" | "accent" | "success" | "warning" | "error";

const ROLES: Array<{
	role: Role;
	seed: DesignColorSeedRole;
	keys: Record<Mode, string[]>;
}> = [
	{
		role: "background",
		seed: "colorBackground",
		keys: {
			light: ["colorBackgroundLight", "colorBackground"],
			dark: ["colorBackgroundDark", "colorBackground"],
		},
	},
	{ role: "text", seed: "colorText", keys: { light: ["colorText"], dark: ["colorText"] } },
	{ role: "accent", seed: "colorAccent", keys: { light: ["colorAccent"], dark: ["colorAccent"] } },
	...(["success", "warning", "error"] as const).map((role) => {
		const key = `color${role[0].toUpperCase()}${role.slice(1)}` as DesignColorSeedRole;
		return {
			role,
			seed: key,
			keys: { light: [`${key}OnLight`, key], dark: [`${key}OnDark`, key] },
		};
	}),
];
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
const PUBLISHED_KEYS = new Set([
	"palette",
	"colorMode",
	"typography",
	"customCss",
	...MOTION_KEYS,
	...NO_EFFECT_KEYS,
	...ROLES.flatMap(({ keys }) => [...keys.light, ...keys.dark]),
]);

export interface AuthoredSetting {
	path: string;
	value: unknown;
	file: string;
}

export interface ColorSetting extends AuthoredSetting {
	status: "used" | "invalid" | "overridden" | "paletteValue" | "notExported";
	migratedTo?: unknown;
	convertedTo?: string;
}

export interface DesignInspection {
	schema: typeof INSPECT_DESIGN_SCHEMA;
	studioVersion: string;
	course: { id: string | null; title: string; locale: string };
	sources: string[];
	palette: string;
	paletteSetting: (AuthoredSetting & { status: "used" | "renamed" | "invalid" }) | null;
	colorMode: "light" | "dark" | "auto";
	colors: Array<{
		role: Role;
		modes: Array<{
			mode: Mode;
			settings: ColorSetting[];
			from: string | null;
			start: string;
			published: string;
			contrastAdjusted: boolean;
		}>;
	}>;
	sharedAccent: Array<{ mode: Mode } & Record<keyof typeof SHARED_ACCENT, string>>;
	noEffect: AuthoredSetting[];
	typography: {
		pairing: string;
		setting: AuthoredSetting | null;
		body: string;
		headings: string;
	};
	motion: Record<(typeof MOTION_KEYS)[number], string>;
	customCss: Omit<AuthoredSetting, "value"> | null;
	pageStyles: string[];
	notPublished: Array<{ file: string; path: string }>;
	warnings: DesignWarning[];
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
		const { manifest, orderedLessons } = await readCourseManifestData(root, {
			requireManifest: true,
		});
		const identity = await resolveLessonSources(root);
		const input = await buildAdmittedCoursePreviewInput(
			{
				projectDir: root,
				scope: "course",
				loadAssets: false,
				completionThreshold: 0,
				viewerVersionPath,
			},
			identity,
		);
		const [first, ...later] = orderedLessons;
		const firstRead = identity.lessons.get(first);
		const firstDesign = designOf(firstRead?.frontmatter);
		const lessonSaved = savedDesign(firstRead && lessonSourceText(firstRead), firstDesign);
		const courseSaved = designOf(manifest);
		const setting = (key: string): AuthoredSetting[] => {
			const file = Object.hasOwn(lessonSaved, key)
				? first
				: Object.hasOwn(courseSaved, key)
					? "course.yaml"
					: undefined;
			if (!file) return [];
			const value = (file === first ? lessonSaved : courseSaved)[key];
			return [{ path: `design.${key}`, value, file }];
		};
		const design = designOf(input.frontmatter);
		const effective = migrateCoursePresetDesign(design);
		const published = extractDesktopDesignFromFrontmatter(input.frontmatter);
		const generated = resolveCourseColorTokens(published);
		const modes: Mode[] =
			published.colorMode === "auto"
				? ["light", "dark"]
				: [published.colorMode === "dark" ? "dark" : "light"];
		const tokens = (mode: Mode) => ({
			first: (mode === "dark" && published.colorMode === "auto"
				? published.darkCssVars
				: published.cssVars) as Record<string, string>,
			final: (mode === "dark" && published.colorMode === "auto"
				? generated.dark
				: generated.root) as Record<string, string>,
		});
		const typography = published.typography;
		const pairingSetting = (["course.yaml", first] as const)
			.map((file) => [file, (file === first ? lessonSaved : courseSaved).typography] as const)
			.filter(
				([, value]) =>
					value && typeof value === "object" && Object.hasOwn(value as object, "pairing"),
			)
			.map(([file, value]) => ({
				path: "design.typography.pairing",
				value: (value as { pairing: unknown }).pairing,
				file,
			}))
			.pop();
		const customCss = published.customCss ? setting("customCss")[0] : undefined;
		const palette = resolveCoursePresetId(published.theme?.palette);
		const paletteSetting = setting("palette")[0];
		return {
			schema: INSPECT_DESIGN_SCHEMA,
			studioVersion,
			course: {
				id: identity.identity.course.courseId,
				title: manifest.title || path.basename(root),
				locale: input.locale ?? "en",
			},
			sources: ["course.yaml", ...(Object.keys(firstDesign).length ? [first] : [])],
			palette,
			paletteSetting: paletteSetting
				? {
						...paletteSetting,
						status:
							paletteSetting.value === palette
								? "used"
								: typeof paletteSetting.value === "string" &&
										Object.hasOwn(COURSE_PRESET_ALIASES, paletteSetting.value)
									? "renamed"
									: "invalid",
					}
				: null,
			colorMode: published.colorMode ?? "light",
			colors: ROLES.map(({ role, seed, keys }) => ({
				role,
				modes: modes.map((mode) => {
					const { first: stage1, final } = tokens(mode);
					const before = resolveDesignColorSeeds(design as unknown as DesignVariants, mode);
					const after = resolveDesignColorSeeds(courseColorDesign(published, mode), mode);
					const chosen = before.sources[seed];
					const used = seed === "colorBackground" && chosen === "colorBackground" ? null : chosen;
					const publishedValue = final[`--praxity-color-${role}`];
					return {
						mode,
						settings: keys[mode].flatMap(setting).map((entry): ColorSetting => {
							const key = entry.path.slice("design.".length);
							const value = effective[key];
							const hex = typeof value === "string" ? colorToHex(value) : null;
							return {
								...entry,
								status:
									key === used
										? "used"
										: !hex
											? "invalid"
											: key === "colorBackground"
												? "notExported"
												: used
													? "overridden"
													: "paletteValue",
								...(value === entry.value ? {} : { migratedTo: value }),
								...(hex && hex !== String(value).toLowerCase() ? { convertedTo: hex } : {}),
							};
						}),
						from: used && `design.${used}`,
						start: used === chosen ? before.seeds[seed] : after.seeds[seed],
						published: publishedValue,
						contrastAdjusted:
							before.seeds[seed] !== stage1[`--praxity-color-${role}`] ||
							after.seeds[seed] !== publishedValue,
					};
				}),
			})),
			sharedAccent: modes.map((mode) => {
				const values = tokens(mode).final;
				return {
					mode,
					...(Object.fromEntries(
						Object.entries(SHARED_ACCENT).map(([name, token]) => [
							name,
							values[`--praxity-color-${token}`],
						]),
					) as Record<keyof typeof SHARED_ACCENT, string>),
				};
			}),
			noEffect: NO_EFFECT_KEYS.flatMap(setting),
			typography: {
				pairing: typography?.pairing ?? "sans",
				setting: pairingSetting ?? null,
				body: typography?.body.fontFamily[0] ?? "",
				headings: typography?.headings.fontFamily[0] ?? "",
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
			warnings: (input.designWarnings ?? []).map((warning) => ({
				...warning,
				message: designWarningMessage(warning, locale),
			})),
		};
	});
}
