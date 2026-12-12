import path from "node:path";
import {
	extractDesktopDesignFromFrontmatter,
	resolveCourseColorTokens,
} from "@praxity/export-pipeline";
import { type DesignVariants, resolveCoursePresetId } from "@praxity/grammar";
import { colorToHex } from "@praxity/shared-blocks/color-math";
import {
	type DesignColorSeedRole,
	resolveDesignColorSeeds,
} from "@praxity/shared-blocks/themes/resolve-design-tokens";
import type { DesignWarning } from "../../shared/settings-inheritance";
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
	...MOTION_KEYS,
	...NO_EFFECT_KEYS,
	...ROLES.flatMap(({ keys }) => [...keys.light, ...keys.dark]),
]);

export interface AuthoredSetting {
	path: string;
	value: unknown;
	file: string;
}

export interface DesignInspection {
	schema: typeof INSPECT_DESIGN_SCHEMA;
	studioVersion: string;
	course: { id: string | null; title: string; locale: string };
	sources: string[];
	palette: string;
	colorMode: "light" | "dark" | "auto";
	colors: Array<{
		role: Role;
		modes: Array<{
			mode: Mode;
			authored: AuthoredSetting[];
			from: string | null;
			start: string;
			published: string;
			corrected: boolean;
		}>;
	}>;
	sharedAccent: Array<{ mode: Mode } & Record<keyof typeof SHARED_ACCENT, string>>;
	noEffect: AuthoredSetting[];
	typography: { pairing: string; body: string; headings: string };
	motion: Record<(typeof MOTION_KEYS)[number], string>;
	notPublished: Array<{ file: string; path: string }>;
	warnings: DesignWarning[];
}

function designOf(frontmatter: unknown): Record<string, unknown> {
	const design = (frontmatter as { design?: unknown } | undefined)?.design;
	return design && typeof design === "object" && !Array.isArray(design)
		? (design as Record<string, unknown>)
		: {};
}

export function inspectDesign(
	projectDir: string,
	studioVersion: string,
	viewerVersionPath: string,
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
		const firstDesign = designOf(identity.lessons.get(first)?.frontmatter);
		const design = designOf(input.frontmatter);
		const setting = (key: string): AuthoredSetting[] =>
			Object.hasOwn(design, key)
				? [
						{
							path: `design.${key}`,
							value: design[key],
							file: Object.hasOwn(firstDesign, key) ? first : "course.yaml",
						},
					]
				: [];
		const published = extractDesktopDesignFromFrontmatter(input.frontmatter);
		const tokens = resolveCourseColorTokens(published);
		const modes: Array<[Mode, Record<string, string>]> =
			published.colorMode === "auto" && tokens.dark
				? [
						["light", tokens.root],
						["dark", tokens.dark],
					]
				: [[published.colorMode === "dark" ? "dark" : "light", tokens.root]];
		const seeds = Object.fromEntries(
			modes.map(([mode]) => [
				mode,
				resolveDesignColorSeeds(design as unknown as DesignVariants, mode),
			]),
		);
		const typography = published.typography;
		return {
			schema: INSPECT_DESIGN_SCHEMA,
			studioVersion,
			course: {
				id: identity.identity.course.courseId,
				title: manifest.title || path.basename(root),
				locale: input.locale ?? "en",
			},
			sources: ["course.yaml", ...(Object.keys(firstDesign).length ? [first] : [])],
			palette: resolveCoursePresetId(published.theme?.palette),
			colorMode: published.colorMode ?? "light",
			colors: ROLES.map(({ role, seed, keys }) => ({
				role,
				modes: modes.map(([mode, values]) => {
					const authored = keys[mode].flatMap(setting);
					const start = seeds[mode][seed];
					const publishedValue = values[`--praxity-color-${role}`];
					return {
						mode,
						authored,
						from:
							authored.find(({ value }) => typeof value === "string" && colorToHex(value) === start)
								?.path ?? null,
						start,
						published: publishedValue,
						corrected: publishedValue !== start,
					};
				}),
			})),
			sharedAccent: modes.map(([mode, values]) => ({
				mode,
				...(Object.fromEntries(
					Object.entries(SHARED_ACCENT).map(([name, token]) => [
						name,
						values[`--praxity-color-${token}`],
					]),
				) as Record<keyof typeof SHARED_ACCENT, string>),
			})),
			noEffect: NO_EFFECT_KEYS.flatMap(setting),
			typography: {
				pairing: typography?.pairing ?? "sans",
				body: typography?.body.fontFamily[0] ?? "",
				headings: typography?.headings.fontFamily[0] ?? "",
			},
			motion: {
				motionEntrance: published.motionEntrance ?? "none",
				motionStagger: published.motionStagger ?? "none",
				slideTransition: published.slideTransition ?? "none",
			},
			notPublished: later.flatMap((file) =>
				Object.keys(designOf(identity.lessons.get(file)?.frontmatter))
					.filter((key) => PUBLISHED_KEYS.has(key))
					.map((key) => ({ file, path: `design.${key}` })),
			),
			warnings: input.designWarnings ?? [],
		};
	});
}
