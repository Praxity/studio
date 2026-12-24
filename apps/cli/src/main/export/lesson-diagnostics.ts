import {
	assertCoursePublication,
	EmptyCourseError,
	HiddenPassMarkQuestionError,
	MissingAssetError,
	PassMarkQuestionError,
	PracticeAdmissionError,
} from "@praxity/export-pipeline";
import {
	CoursePracticeAdmissionError,
	type DesignVariants,
	lessonBlockAtLine,
	lessonErrorMessage,
	type PracticeSourceDiagnostic,
	practiceAdmissionDiagnostics,
	type ReadLessonResult,
} from "@praxity/grammar";
import { normalizeDesktopAssetPath } from "@praxity/shared-blocks/desktop-asset-path";
import { HighlightNarrationError } from "@praxity/shared-blocks/narration";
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
import { requiredAssetWarnings, unreadableAssetsWarning } from "./export-warnings";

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

export function hiddenQuestionRefusal(
	error: HiddenPassMarkQuestionError,
	lessons: ReadonlyMap<string, ReadLessonResult>,
	locale = "en",
): Error {
	const { ruleId, countedId, isGroup } = error.hidden;
	const places = [ruleId, countedId].flatMap((id) =>
		[...lessons].flatMap(([file, read]) => {
			const span = read.spans.get(id);
			return span ? [{ file, line: span.startLine + 1, read }] : [];
		}),
	);
	if (places.length !== 2) return error;
	const [{ file, line, read }, counted] = places;
	const code = "hidden-scored-question";
	const message = lessonErrorMessage(code, locale, {
		targetPath: counted.file,
		targetLine: counted.line,
		isGroup,
	});
	return new LessonDiagnosticsError(
		"project_invalid",
		[{ code, message, file, line, column: 1, block: lessonBlockAtLine(read, line) }],
		error,
	);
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

function assertPublishableLessons(
	identity: ResolvedCourseIdentity,
	locale = "en",
	format: "runtime" | "native-pdf" = "runtime",
): void {
	const files = [...identity.lessons.keys()];
	const practice = practiceAdmissionDiagnostics(
		[...identity.lessons].map(([path, read]) => ({ path, read })),
		locale,
		format,
	);
	const diagnostics = [
		...practice.map((diagnostic) => {
			const read = identity.lessons.get(diagnostic.file);
			return { ...diagnostic, block: read ? lessonBlockAtLine(read, diagnostic.line) : null };
		}),
		...sourceDiagnostics(identity, practice, locale),
	].sort((a, b) => files.indexOf(a.file) - files.indexOf(b.file) || a.line - b.line);
	if (diagnostics.length)
		throw new LessonDiagnosticsError(
			practice[0]?.code ?? "project_invalid",
			diagnostics,
			practice.length ? new CoursePracticeAdmissionError(practice) : identitySourceError(identity),
		);
}

export async function resolvePublishableLessons(
	projectDir: string,
	locale?: string,
	format?: "runtime" | "native-pdf",
): Promise<ResolvedCourseIdentity> {
	const identity = await resolveLessonSources(projectDir);
	assertPublishableLessons(identity, locale, format);
	return identity;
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
				await assertCoursePublication(input);
				return warnings;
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
		if (!(error instanceof Error)) throw error;
		if (error instanceof HiddenPassMarkQuestionError)
			throw hiddenQuestionRefusal(error, identity.lessons, adviceLocale);
		const { code, message } = publicationRefusal(error, adviceLocale);
		const diagnostics = [...identity.lessons].flatMap(([file, read]) =>
			refusedLines(read, error).map((line) => ({
				code,
				message,
				file,
				line,
				column: 1,
				block: lessonBlockAtLine(read, line),
			})),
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

function refusedLines(read: ReadLessonResult, error: Error): number[] {
	const named = "blockId" in error ? String(error.blockId) : error.message;
	return [...read.spans].flatMap(([id, span]) => (named.includes(id) ? [span.startLine + 1] : []));
}
