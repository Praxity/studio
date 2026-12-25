import { createHash } from "node:crypto";
import { lstat, stat } from "node:fs/promises";
import path from "node:path";
import {
	createCourseContext,
	EmptyCourseError,
	PracticeAdmissionError,
} from "@praxity/export-pipeline";
import {
	assertCoursePracticeAdmission,
	CoursePracticeAdmissionError,
	lessonSourceText,
	lineColumn,
	readLesson as parseLesson,
	practiceAdmissionDiagnostics,
	readLessonsAt,
} from "@praxity/grammar";
import { DEFAULT_COMPLETION_THRESHOLD } from "@praxity/shared-blocks/constants";
import { watch } from "chokidar";
import { createTranslator } from "use-intl/core";
import { z } from "zod";
import { CourseSettingError } from "../../shared/course-manifest";
import { parseEditorInput } from "../../shared/editor-session";
import { lessonFilenameSchema, studioLessonFilenameSchema } from "../../shared/ipc-schemas";
import { OldFormatError } from "../../shared/old-format-error";
import { previewMessages } from "../../shared/preview-messages";
import {
	NarrationTargetUnresolvedError,
	narrationTargetUnresolvedMessage,
} from "../../shared/project-write-errors";
import cliEn from "../cli-messages/en.json" with { type: "json" };
import cliFr from "../cli-messages/fr.json" with { type: "json" };
import { readCourseManifestData } from "../course-manifest-io";
import { buildAdmittedCoursePreviewInput } from "../export/build-export-input-from-project";
import {
	LessonDiagnosticsError,
	lessonDiagnostics,
	preparationWarnings,
} from "../export/lesson-diagnostics";
import { ProjectAssetInventory } from "../export/project-asset-inventory";
import {
	CourseIdentitySession,
	IdentityRetirementError,
	IdentitySourceError,
	identitySourceError,
	identityWriteRetirements,
	persistCourseIdentity,
	type ResolvedCourseIdentity,
} from "../identity-store";
import {
	admitLessonSources,
	readLessonSource,
	resolveLessonSources,
	resolveLessonSourcesForWrite,
} from "../lesson-source";
import { assertListedLessons, MissingLessonError } from "../missing-lessons";
import { assertAllowedProjectRoot, resolveExistingPathWithin } from "../path-security";
import {
	ProjectConfigError,
	readProjectConfig,
	resolveCompletionSettings,
} from "../project-config";
import { withProjectFileTransaction } from "../project-file-transactions";
import { sourceErrorMessage } from "./identity-review";
import type { LessonErrorReport } from "./lesson-error-page";
import {
	type CanvasPracticeDiagnostic,
	canvasPracticeDiagnostics,
	canvasPracticeRefusalText,
} from "./preview-diagnostics";

const emptyArgs = z.object({}).strict();
const lessonErrorsArgs = z.object({ buildFailed: z.boolean() }).strict();
export class StudioSessionError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		readonly details?:
			| { file: string; count: number }
			| { retirements: IdentityRetirementError["retirements"] }
			| { source: string }
			| { diagnostics: CanvasPracticeDiagnostic[] },
	) {
		super(message);
	}
}

export async function createStudioProjectSession(
	projectDir: string,
	preview?: import("../course-preview-service").CoursePreviewService,
	messageLocale: "en" | "fr" = "en",
) {
	const t = createTranslator({
		locale: messageLocale,
		messages: messageLocale === "fr" ? cliFr : cliEn,
	});
	const root = await assertAllowedProjectRoot(path.resolve(projectDir));
	const identitySession = new CourseIdentitySession(root);
	const admittedSources = new Map<string, string>();
	let previewSequence = 0;
	const rememberSources = (identity: ResolvedCourseIdentity) => {
		admittedSources.clear();
		for (const [file, read] of identity.lessons)
			admittedSources.set(file, createHash("sha256").update(lessonSourceText(read)).digest("hex"));
	};
	if (!(await stat(root)).isDirectory()) throw new Error(t("sessionRefusals.root"));
	let closed = false;
	let pendingChanges = Promise.resolve();

	async function optionalInput(filename: string): Promise<boolean> {
		try {
			await lstat(path.join(root, filename));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
			throw error;
		}
		await resolveExistingPathWithin(root, path.join(root, filename));
		return true;
	}

	function validateFilename(filename: string) {
		lessonFilenameSchema.parse(filename);
		if (!studioLessonFilenameSchema.safeParse(filename).success) {
			throw new StudioSessionError(403, "path_forbidden", t("sessionRefusals.lessonPath"));
		}
	}

	async function manifestData() {
		return withProjectFileTransaction(
			root,
			async () => {
				const hasManifest = await optionalInput("course.yaml");
				const data = await readCourseManifestData(root);
				if (!hasManifest && data.lessonFilesOnDisk.length !== 1) {
					throw new Error(t("sessionRefusals.standalone"));
				}
				for (const filename of data.manifest.lessons) validateFilename(filename);
				await assertListedLessons(root, data, messageLocale);
				for (const filename of data.manifest.lessons)
					await resolveExistingPathWithin(root, path.join(root, filename));
				if (!data.orderedLessons.length) throw new Error(t("sessionRefusals.lessons"));
				return data;
			},
			"read",
		);
	}

	async function configRead() {
		return withProjectFileTransaction(
			root,
			async () => {
				await optionalInput("praxity.json");
				return readProjectConfig(root, messageLocale);
			},
			"read",
		);
	}

	let locale: "en" | "fr" = "en";
	async function previewInput(
		identity: ResolvedCourseIdentity,
		orderedLessons: readonly string[],
		fencedFiles?: ReadonlySet<string>,
	) {
		if (!fencedFiles)
			assertCoursePracticeAdmission(readLessonsAt(orderedLessons, identity.lessons));
		const lessons = new Map(identity.lessons);
		for (const [file, read] of lessons) {
			if (fencedFiles?.has(file)) {
				const empty = parseLesson("");
				empty.frontmatter = read.frontmatter;
				lessons.set(file, empty);
			} else if (read.hasErrors) lessons.set(file, { ...read, blocks: [], pages: [] });
		}
		return buildAdmittedCoursePreviewInput(
			{
				projectDir: root,
				scope: "course",
				adviceLocale: messageLocale,
				inheritWorkspaceSettings: false,
				assetInventory: new ProjectAssetInventory(root),
				viewerVersionPath: path.join(root, ".praxity", "local", "viewer.version.json"),
				...(await resolveCompletionSettings({
					projectDir: root,
					fallbackCompletionThreshold: DEFAULT_COMPLETION_THRESHOLD,
					adviceLocale: messageLocale,
				})),
			},
			{ ...identity, lessons },
		);
	}
	await withProjectFileTransaction(
		root,
		async () => {
			const data = await manifestData();
			await admitLessonSources(root, data.lessonFilesOnDisk);
			locale = data.manifest.locale?.startsWith("fr") ? "fr" : "en";
			const candidate = await resolveLessonSourcesForWrite(root, {}, { identitySession });
			const valid = identitySourceError(candidate) === undefined;
			const pending =
				!valid ||
				candidate.identity.unresolved.length > 0 ||
				identityWriteRetirements(candidate).length > 0;
			const identity = pending
				? await resolveLessonSources(root, {}, { identitySession })
				: await persistCourseIdentity(root, candidate);
			rememberSources(identity);
			await configRead();
			const practice = practiceAdmissionDiagnostics(
				readLessonsAt(data.orderedLessons, identity.lessons),
			);
			const allFiles = new Set(identity.lessons.keys());
			try {
				await createCourseContext(
					await previewInput(identity, data.orderedLessons, practice.length ? allFiles : undefined),
				);
			} catch (error) {
				if (
					!(
						error instanceof PracticeAdmissionError || error instanceof CoursePracticeAdmissionError
					)
				)
					throw error;
				await createCourseContext(await previewInput(identity, data.orderedLessons, allFiles));
			}
		},
		"write",
		false,
	);
	const methods = new Map<string, (args: unknown) => Promise<unknown>>();
	if (preview) {
		methods.set("canvasPreviewBuild", async (args) => {
			parseEditorInput(emptyArgs, args);
			const data = await manifestData();
			const refusalLocale = data.manifest.locale?.startsWith("fr") ? "fr" : "en";
			try {
				return await preview.buildCanvas(identitySession, previewSequence);
			} catch (error) {
				const diagnostics = canvasPracticeDiagnostics(error);
				if (!diagnostics) throw error;
				throw new StudioSessionError(
					422,
					"practice_refused",
					canvasPracticeRefusalText(diagnostics, refusalLocale),
					{ diagnostics },
				);
			}
		});
		methods.set("canvasLessonErrors", async (args): Promise<LessonErrorReport> => {
			const { buildFailed } = parseEditorInput(lessonErrorsArgs, args);
			return withProjectFileTransaction(
				root,
				async () => {
					const { manifest, orderedLessons } = await manifestData();
					const locale = manifest.locale?.startsWith("fr") ? "fr" : "en";
					const identity = await resolveLessonSources(root, {}, { identitySession });
					let { diagnostics } = lessonDiagnostics(identity, orderedLessons, locale);
					if (buildFailed && !diagnostics.length)
						try {
							await preparationWarnings(
								root,
								identity,
								{ missingLessons: [], orderedLessons },
								locale,
							);
						} catch (error) {
							if (!(error instanceof LessonDiagnosticsError)) throw error;
							diagnostics = error.diagnostics;
						}
					const inCourseOrder = [...new Set([...orderedLessons, ...identity.lessons.keys()])];
					return {
						locale,
						errors: inCourseOrder.flatMap((file) => diagnostics.filter((d) => d.file === file)),
					};
				},
				"read",
			);
		});
	}
	const watcher = watch(root, {
		ignoreInitial: true,
		followSymlinks: false,
		depth: 5,
		ignored: (file) =>
			path
				.relative(root, file)
				.split(path.sep)
				.some((part) => part.startsWith(".") || ["node_modules", "exports"].includes(part)),
		awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 50 },
	});
	const watcherFailure = () => {
		identitySession.invalidate();
		admittedSources.clear();
		preview?.invalidateAssets();
	};
	watcher.on("error", watcherFailure);
	try {
		await new Promise<void>((resolve, reject) => {
			watcher.once("ready", resolve);
			watcher.once("error", reject);
		});
	} catch (error) {
		await watcher.close();
		throw error;
	}
	watcher.on("all", (event, file) => {
		const filename = path.relative(root, file).replaceAll("\\", "/");
		if (
			filename === "course.yaml" ||
			filename.startsWith(".praxity/identity/") ||
			event.endsWith("Dir")
		)
			identitySession.invalidate();
		preview?.invalidateAssets(file);
		pendingChanges = pendingChanges
			.then(async () => {
				if (
					closed ||
					!(
						filename.endsWith(".prax") ||
						filename === "course.yaml" ||
						filename.startsWith("assets/") ||
						filename === "praxity.json"
					)
				)
					return;
				let unchanged = false;
				try {
					await withProjectFileTransaction(
						root,
						async () => {
							if (!event.endsWith("Dir") && filename.endsWith(".prax")) {
								if (await optionalInput(filename)) {
									const source = await readLessonSource(root, filename);
									const hash = createHash("sha256").update(source).digest("hex");
									unchanged = hash === admittedSources.get(filename);
									if (unchanged) return;
								} else identitySession.invalidate();
							}
							rememberSources(await resolveLessonSources(root, {}, { identitySession }));
						},
						"read",
					);
				} finally {
					if (!unchanged) previewSequence += 1;
				}
			})
			.catch(watcherFailure);
	});

	return {
		async invoke(method: string, args: unknown) {
			if (closed) throw new StudioSessionError(503, "session_closed", t("serverRefusals.closing"));
			const operation = methods.get(method);
			if (!operation)
				throw new StudioSessionError(404, "method_not_allowed", t("sessionRefusals.method"));
			try {
				return await operation(args);
			} catch (error) {
				if (error instanceof NarrationTargetUnresolvedError)
					throw new StudioSessionError(422, error.code, narrationTargetUnresolvedMessage(locale), {
						source: error.source,
					});
				if (error instanceof IdentityRetirementError)
					throw new StudioSessionError(
						409,
						"identity_retirement_pending",
						previewMessages[locale].identityReviewPending,
					);
				if (error instanceof IdentitySourceError)
					throw new StudioSessionError(422, error.code, sourceErrorMessage(locale, error));
				const refusedSetting =
					CourseSettingError.in(messageLocale, error) ?? OldFormatError.in(messageLocale, error);
				if (refusedSetting)
					throw new StudioSessionError(422, "project_invalid", refusedSetting.message);
				if (error instanceof EmptyCourseError)
					throw new StudioSessionError(422, error.code, error.message);
				if (error instanceof ProjectConfigError || error instanceof MissingLessonError)
					throw new StudioSessionError(422, "project_invalid", error.message);
				throw error;
			}
		},
		async close() {
			identitySession.invalidate();
			closed = true;
			const results = [
				...(await Promise.allSettled([watcher.close(), pendingChanges])),
				...(await Promise.allSettled([preview?.dispose()])),
			];
			const errors = results.flatMap((result) =>
				result.status === "rejected" ? [result.reason] : [],
			);
			if (errors.length) throw new AggregateError(errors, "Studio session cleanup failed");
		},
	};
}
