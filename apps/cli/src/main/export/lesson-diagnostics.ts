import { stat } from "node:fs/promises";
import { join } from "node:path";
import {
	assertCoursePublication,
	MissingAssetError,
	PassMarkQuestionError,
	PracticeAdmissionError,
} from "@praxity/export-pipeline";
import {
	CoursePracticeAdmissionError,
	lessonBlockAtLine,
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
import { resolveExistingPathWithin } from "../path-security";
import { passMarkQuestionMessage, resolveCompletionSettings } from "../project-config";
import type { AuthorWarning } from "./accessibility-enforcement";
import {
	buildAdmittedCoursePreviewInput,
	type ProjectExportInput,
} from "./build-export-input-from-project";
import { requiredAssetWarnings } from "./export-warnings";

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
					[`${file}:${line}:${column}`, ...(message.endsWith(`.${code}`) ? [] : [code]), message]
						.filter(Boolean)
						.join(": "),
				)
				.join("\n"),
			{ cause },
		);
		this.name = "LessonDiagnosticsError";
	}
}

const refusedSource = (error: IdentitySourceError, read: ReadLessonResult): LessonDiagnostic => {
	const code = error.diagnostic ?? "invalid-course-metadata";
	return {
		code,
		message: `grammar.v4.${code}`,
		file: error.file,
		line: error.line,
		column: 1,
		block: lessonBlockAtLine(read, error.line),
	};
};

function sourceDiagnostics(
	identity: ResolvedCourseIdentity,
	practice: readonly PracticeSourceDiagnostic[],
): LessonDiagnostic[] {
	return [...identity.lessons].flatMap(([file, read]) => {
		const refusal = identitySourceError(identity, [file]);
		if (!refusal) return [];
		const errors = read.errors.filter(({ level }) => level === "error" || level === "critical");
		if (!errors.length) return [refusedSource(refusal, read)];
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
					message: error.message,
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
		...sourceDiagnostics(identity, practice),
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
	adviceLocale?: "en" | "fr",
): Promise<AuthorWarning[]> {
	const settings = await resolveCompletionSettings({
		projectDir,
		fallbackCompletionThreshold: 0.8,
		adviceLocale,
	});
	try {
		const input = await buildAdmittedCoursePreviewInput(
			{
				projectDir,
				scope: "course",
				...settings,
				loadAssets: false,
				allowMissingLessons: true,
				viewerVersionPath: "",
			},
			identity,
		);
		const warnings: AuthorWarning[] = [];
		for (;;) {
			const missing = await missingRequiredAssets(input);
			if (!missing) return warnings;
			const known = new Set(input.resolvedAssets.keys());
			const absent: string[] = [];
			for (const asset of missing.paths) {
				const name = normalizeDesktopAssetPath(asset.split(/[?#]/, 1)[0]);
				if (known.has(name)) throw missing;
				if (input.resolvedAssets.has(name)) continue;
				input.resolvedAssets.set(name, new Uint8Array());
				if (!(await isProjectFile(projectDir, name))) absent.push(name);
			}
			warnings.push(...requiredAssetWarnings(missing.kind, absent, identity.lessons, adviceLocale));
		}
	} catch (error) {
		if (!(error instanceof Error)) throw error;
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

async function missingRequiredAssets(input: ProjectExportInput) {
	try {
		await assertCoursePublication(input);
	} catch (error) {
		if (error instanceof MissingAssetError) return error;
		throw error;
	}
}

async function isProjectFile(projectDir: string, name: string): Promise<boolean> {
	const isFile = async (candidate: string) =>
		(await stat(await resolveExistingPathWithin(projectDir, join(projectDir, candidate)))).isFile();
	return isFile(name)
		.catch(() => isFile(decodeURIComponent(name)))
		.catch(() => false);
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
