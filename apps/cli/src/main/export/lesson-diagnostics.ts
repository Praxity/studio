import {
	assertCoursePublication,
	EmptyCourseError,
	MissingAssetError,
	PassMarkQuestionError,
	PracticeAdmissionError,
	UnsupportedOnSlidesError,
} from "@praxity/export-pipeline";
import {
	CoursePracticeAdmissionError,
	courseGlossaryDiagnostics,
	type DesignVariants,
	lessonBlockAtLine,
	lessonErrorMessage,
	type PracticeSourceDiagnostic,
	practiceAdmissionDiagnostics,
	type ReadLessonResult,
	readLessonsAt,
} from "@praxity/grammar";
import { normalizeDesktopAssetPath } from "@praxity/shared-blocks/desktop-asset-path";
import { HighlightNarrationError } from "@praxity/shared-blocks/narration";
import { createTranslator } from "use-intl/core";
import { CourseSettingError } from "../../shared/course-manifest";
import cliEn from "../cli-messages/en.json" with { type: "json" };
import cliFr from "../cli-messages/fr.json" with { type: "json" };
import {
	type IdentitySourceError,
	identitySourceError,
	type ResolvedCourseIdentity,
} from "../identity-store";
import { resolveLessonSources } from "../lesson-source";
import type { ListedLessons } from "../missing-lessons";
import { listProjectAssets } from "../project-assets";
import { passMarkQuestionMessage, resolveCompletionSettings } from "../project-config";
import type { AuthorWarning } from "./accessibility-enforcement";
import { buildAdmittedCoursePreviewInput } from "./build-export-input-from-project";
import {
	hiddenQuestionWarnings,
	requiredAssetWarnings,
	unreadableAssetsWarning,
} from "./export-warnings";

export interface LessonDiagnostic
	extends Partial<Pick<PracticeSourceDiagnostic, "messageRef" | "span">> {
	code: string;
	message: string;
	file: string;
	line: number;
	column: number;
	block: ReturnType<typeof lessonBlockAtLine>;
}

export class LessonDiagnosticsError extends Error {
	constructor(
		readonly code: string,
		readonly diagnostics: LessonDiagnostic[],
		cause: unknown,
	) {
		super(
			diagnostics
				.map(({ file, line, column, code, message }) =>
					[`${file}:${line}:${column}`, code, message].filter(Boolean).join(": "),
				)
				.join("\n"),
			{ cause },
		);
		this.name = "LessonDiagnosticsError";
	}
}

const refusedSource = (
	error: IdentitySourceError,
	read: ReadLessonResult,
	locale: string,
): LessonDiagnostic => {
	const code = error.diagnostic ?? "invalid-course-metadata";
	return {
		code,
		message: lessonErrorMessage(code, locale, error.args) ?? code,
		file: error.file,
		line: error.line,
		column: 1,
		block: lessonBlockAtLine(read, error.line),
	};
};

function sourceDiagnostics(
	identity: ResolvedCourseIdentity,
	practice: readonly PracticeSourceDiagnostic[],
	locale: string,
): LessonDiagnostic[] {
	return [...identity.lessons].flatMap(([file, read]) => {
		const refusal = identitySourceError(identity, [file]);
		if (!refusal) return [];
		const errors = read.errors.filter(({ level }) => level === "error" || level === "critical");
		if (!errors.length) return [refusedSource(refusal, read, locale)];
		return errors.flatMap((error) => {
			const code = error.messageRef.key.replace(/^grammar\.v4\./, "");
			const reported = practice.some(
				(other) =>
					other.file === file &&
					other.span.start === error.start &&
					(other.code === code ||
						(other.code === "choice-invalid-attempts" && code === "bad-setting-value")),
			);
			if (reported) return [];
			const line = error.line ?? 1;
			return [
				{
					code,
					message: lessonErrorMessage(code, locale, error.messageRef.args) ?? error.message,
					file,
					line,
					column: error.column,
					block: lessonBlockAtLine(read, line),
				},
			];
		});
	});
}

export function lessonDiagnostics(
	identity: ResolvedCourseIdentity,
	listedLessons: readonly string[],
	locale = "en",
	format: "runtime" | "native-pdf" = "runtime",
	publishedCourse?: readonly string[],
): { practice: PracticeSourceDiagnostic[]; diagnostics: LessonDiagnostic[] } {
	const files = [...identity.lessons.keys()];
	const practice = [
		...practiceAdmissionDiagnostics(
			readLessonsAt(listedLessons, identity.lessons),
			locale,
			format,
			publishedCourse,
		),
		...courseGlossaryDiagnostics(listedLessons, identity.lessons, locale),
	];
	const diagnostics = [
		...practice.map((diagnostic) => {
			const read = identity.lessons.get(diagnostic.file);
			return { ...diagnostic, block: read ? lessonBlockAtLine(read, diagnostic.line) : null };
		}),
		...sourceDiagnostics(identity, practice, locale),
	].sort((a, b) => files.indexOf(a.file) - files.indexOf(b.file) || a.line - b.line);
	return { practice, diagnostics };
}

function assertPublishableLessons(
	identity: ResolvedCourseIdentity,
	listedLessons: readonly string[],
	locale?: string,
	format?: "runtime" | "native-pdf",
	publishedCourse?: readonly string[],
): void {
	const { practice, diagnostics } = lessonDiagnostics(
		identity,
		listedLessons,
		locale,
		format,
		publishedCourse,
	);
	if (diagnostics.length)
		throw new LessonDiagnosticsError(
			practice[0]?.code ?? "project_invalid",
			diagnostics,
			practice.length ? new CoursePracticeAdmissionError(practice) : identitySourceError(identity),
		);
}

export function gateCheckedLessons({
	manifest,
	orderedLessons,
	missingLessons,
}: ListedLessons & { manifest: { moduleDeck?: boolean } }): readonly string[] {
	return manifest.moduleDeck || missingLessons.length ? [] : orderedLessons;
}

export async function resolvePublishableLessons(
	projectDir: string,
	listedLessons: readonly string[],
	locale?: string,
	format?: "runtime" | "native-pdf",
	publishedCourse?: readonly string[],
): Promise<ResolvedCourseIdentity> {
	const identity = await resolveLessonSources(projectDir);
	assertPublishableLessons(identity, listedLessons, locale, format, publishedCourse);
	return identity;
}

export function unlistedLessonWarnings(
	unlistedLessons: readonly string[],
	identity: ResolvedCourseIdentity,
	locale: "en" | "fr" = "en",
): AuthorWarning[] {
	const t = createTranslator({
		locale,
		messages: locale === "fr" ? cliFr : cliEn,
		namespace: "unlistedLesson",
	});
	return readLessonsAt(unlistedLessons, identity.lessons).flatMap((lesson) =>
		practiceAdmissionDiagnostics([lesson], locale, "runtime", []).map(
			({ code, file, line, message }) => ({
				code,
				severity: "warning" as const,
				file,
				line,
				message,
				hint: t("hint", { file }),
			}),
		),
	);
}

export async function preparationWarnings(
	projectDir: string,
	identity: ResolvedCourseIdentity,
	{ missingLessons, orderedLessons: [firstLesson] }: ListedLessons,
	adviceLocale?: "en" | "fr",
): Promise<AuthorWarning[]> {
	const settings = await resolveCompletionSettings({
		projectDir,
		fallbackCompletionThreshold: 0.8,
		adviceLocale,
	});
	try {
		let input = await buildAdmittedCoursePreviewInput(
			{
				projectDir,
				scope: "course",
				...settings,
				loadAssets: false,
				allowMissingLessons: true,
				inheritWorkspaceSettings: false,
				viewerVersionPath: "",
			},
			identity,
		);
		const assets = await listProjectAssets(projectDir).catch(() => undefined);
		for (const asset of assets ?? []) input.resolvedAssets.set(asset, new Uint8Array());
		const warnings = assets ? [] : [unreadableAssetsWarning(adviceLocale)];
		for (;;) {
			try {
				const hidden = await assertCoursePublication(input);
				return [...warnings, ...hiddenQuestionWarnings(hidden, identity.lessons, adviceLocale)];
			} catch (error) {
				if (
					missingLessons.length &&
					(error instanceof PassMarkQuestionError || error instanceof EmptyCourseError)
				)
					return warnings;
				if (!(error instanceof MissingAssetError)) throw error;
				const paths = error.assets.map(({ path }) => path);
				const isMissing = (value: unknown) =>
					typeof value === "string" && paths.includes(value.trim());
				const asksForLogo = (design: DesignVariants | undefined) =>
					Object.values(design?.brand ?? {}).some(isMissing);
				if (assets) {
					const lesson = [...identity.lessons].find(
						([file, read]) => file === firstLesson && asksForLogo(read.frontmatter.design),
					);
					warnings.push(
						...requiredAssetWarnings(
							error,
							identity.lessons,
							lesson?.[0] ?? "course.yaml",
							adviceLocale,
						),
					);
				}
				const { design } = input.frontmatter;
				if (error.kind === "local brand logo" && design && asksForLogo(design)) {
					const brand = Object.fromEntries(
						Object.entries(design.brand ?? {}).filter(([, value]) => !isMissing(value)),
					);
					input = {
						...input,
						frontmatter: { ...input.frontmatter, design: { ...design, brand } },
					};
					continue;
				}
				const names = paths.map((path) => normalizeDesktopAssetPath(path.split(/[?#]/, 1)[0]));
				if (names.every((name) => input.resolvedAssets.has(name))) throw error;
				for (const name of names) input.resolvedAssets.set(name, new Uint8Array());
			}
		}
	} catch (error) {
		if (!(error instanceof Error) || error instanceof CourseSettingError) throw error;
		const { code, message } = publicationRefusal(error, adviceLocale);
		const refusals =
			error instanceof UnsupportedOnSlidesError
				? error.refusals
				: [{ blockId: "blockId" in error ? String(error.blockId) : error.message, message }];
		const diagnostics = [...identity.lessons].flatMap(([file, read]) =>
			refusals.flatMap((refusal) =>
				refusedLines(read, refusal.blockId).map((line) => ({
					code,
					message: refusal.message,
					file,
					line,
					column: 1,
					block: lessonBlockAtLine(read, line),
				})),
			),
		);
		if (diagnostics.length) throw new LessonDiagnosticsError(code, diagnostics, error);
		throw new Error(message, { cause: error });
	}
}

function publicationRefusal(error: Error, adviceLocale?: "en" | "fr") {
	if (error instanceof HighlightNarrationError) return { code: error.code, message: error.reason };
	if (error instanceof PracticeAdmissionError) return error;
	return {
		code: "project_invalid",
		message:
			error instanceof PassMarkQuestionError
				? passMarkQuestionMessage(adviceLocale)
				: error.message,
	};
}

function refusedLines(read: ReadLessonResult, named: string): number[] {
	return [...read.spans].flatMap(([id, span]) => (named.includes(id) ? [span.startLine + 1] : []));
}
