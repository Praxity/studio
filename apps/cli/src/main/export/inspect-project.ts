import { createHash } from "node:crypto";
import path from "node:path";
import {
	type DesignSettingWarning,
	formatDialogueWarning,
	type GrammarFrontmatter,
	type TypographyWarning,
} from "@praxity/grammar";
import { withoutInlineProjectionMetadata } from "@praxity/shared-blocks/inline-markdown";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import {
	resolveLessonNarration,
	type SelfCheckNarrationWarning,
} from "../../shared/narration-sidecar";
import { resolveDesignSettings } from "../../shared/settings-inheritance";
import { readCourseManifestData } from "../course-manifest-io";
import { parseLessonSource } from "../lesson-source";
import { missingLessonWarnings } from "../missing-lessons";
import { readFileWithin } from "../path-security";
import { withProjectFileTransaction } from "../project-file-transactions";
import {
	type AuthorWarning,
	lessonAuthorWarnings,
	logicWarnings,
} from "./accessibility-enforcement";
import { readNarrationSidecar } from "./build-export-input-from-project";
import {
	gateCheckedLessons,
	preparationWarnings,
	resolvePublishableLessons,
	unlistedLessonWarnings,
} from "./lesson-diagnostics";
import { publicationWarnings } from "./publication-warnings";

export const INSPECT_SCHEMA = "praxity-inspect/0";

export interface InspectedBlock {
	id: string;
	type: string;
	line: number | null;
	data: Record<string, unknown>;
}

export interface InspectedPage {
	id: string;
	number: number;
	title: string;
	data: Record<string, unknown>;
	blocks: InspectedBlock[];
}

export interface InspectedLesson {
	file: string;
	id: string | null;
	title: string;
	sha256: string;
	frontmatter: GrammarFrontmatter;
	pages: InspectedPage[];
}

export interface CourseInspection {
	schema: typeof INSPECT_SCHEMA;
	studioVersion: string;
	warnings: Array<
		| AuthorWarning
		| (SelfCheckNarrationWarning & { file: string })
		| ({
				blockId: string;
				message: string;
				file?: string;
				line?: number;
				severity?: "warning";
				code?: DesignSettingWarning["code"] | SelfCheckNarrationWarning["code"];
		  } & Partial<Omit<TypographyWarning, "code">>)
	>;
	course: { id: string | null; title: string; locale: string; description: string | null };
	lessons: InspectedLesson[];
}

export async function inspectProject(
	projectDir: string,
	studioVersion: string,
	adviceLocale?: "en" | "fr",
): Promise<CourseInspection> {
	return withProjectFileTransaction(projectDir, (root) =>
		inspectProjectSnapshot(root, studioVersion, adviceLocale),
	);
}

async function inspectProjectSnapshot(
	projectDir: string,
	studioVersion: string,
	adviceLocale?: "en" | "fr",
): Promise<CourseInspection> {
	const data = await readCourseManifestData(projectDir, { requireManifest: true });
	const { manifest, orderedLessons, missingLessons } = data;
	const identity = await resolvePublishableLessons(
		projectDir,
		[...orderedLessons, ...missingLessons],
		adviceLocale,
		"runtime",
		gateCheckedLessons(data),
	);
	const preparation = orderedLessons.length
		? await preparationWarnings(projectDir, identity, data, adviceLocale)
		: [];
	const sidecar = await readNarrationSidecar(projectDir, identity.identity.course.courseId);
	const lessons: InspectedLesson[] = [];
	const warnings: CourseInspection["warnings"] = [
		...(await missingLessonWarnings(projectDir, data, adviceLocale)),
		...unlistedLessonWarnings(data.unlistedLessons, identity, adviceLocale),
		...preparation,
		...(manifest.castWarnings ?? []).map((message) => ({ blockId: "course.yaml", message })),
	];

	for (const file of orderedLessons) {
		const source = (await readFileWithin(
			projectDir,
			path.join(projectDir, file),
			"utf-8",
		)) as string;
		const parsed = await parseLessonSource(projectDir, file, source, {
			cast: manifest.cast,
			identity,
		});
		const locale = resolveDesignSettings(
			null,
			manifest,
			parsed.frontmatter as Record<string, unknown>,
		).locale;
		warnings.push(...lessonAuthorWarnings(parsed, file, locale));
		for (const { source, ...warning } of resolveDesignSettings(null, manifest, parsed.frontmatter)
			.designWarnings) {
			const blockId = source === "course" ? "course.yaml" : file;
			if (
				!warnings.some(
					(existing) =>
						"blockId" in existing &&
						existing.blockId === blockId &&
						existing.code === warning.code &&
						existing.path === warning.path,
				)
			)
				warnings.push({ ...warning, blockId });
		}
		warnings.push(
			...parsed.dialogueWarnings.map((warning) => formatDialogueWarning(warning, locale)),
		);
		const lines = new Map([...parsed.spans].map(([id, span]) => [id, span.startLine + 1]));
		const narrated = resolveLessonNarration({
			read: parsed,
			courseId: parsed.courseId,
			lessonId: parsed.lessonId,
			sidecar,
			locale,
			enabled: manifest.narrationEnabled,
			digest: (text) => createHash("sha256").update(text).digest("hex"),
		});
		warnings.push(...narrated.warnings.map((warning) => ({ ...warning, file })));
		warnings.push(...(await publicationWarnings(projectDir, file, parsed, narrated, adviceLocale)));
		const title =
			typeof narrated.frontmatter.title === "string" && narrated.frontmatter.title.trim()
				? narrated.frontmatter.title.trim()
				: file.replace(/\.prax$/i, "");
		const pages = splitBlocksIntoPages(narrated.blocks, title);
		lessons.push({
			file,
			id: parsed.lessonId,
			title,
			sha256: createHash("sha256").update(source).digest("hex"),
			frontmatter: narrated.frontmatter,
			pages: withoutInlineProjectionMetadata(
				pages.map((page) => ({
					id: page.id,
					number: page.pageNumber,
					title: page.title,
					data: page.data,
					blocks: page.blocks.map((block) => ({
						id: block.id,
						type: block.type,
						line: lines.get(block.id) ?? null,
						data: block.data,
					})),
				})),
				{ keepDisplay: true },
			),
		});
	}

	warnings.push(
		...logicWarnings(
			orderedLessons,
			identity.lessons,
			manifest.locale ?? "en",
			manifest.moduleDeck,
		),
	);
	return {
		schema: INSPECT_SCHEMA,
		studioVersion,
		warnings,
		course: {
			id: identity.identity.course.courseId,
			title: manifest.title || path.basename(projectDir),
			locale: manifest.locale ?? "en",
			description: manifest.description ?? null,
		},
		lessons,
	};
}
