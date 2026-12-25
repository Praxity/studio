import { randomBytes } from "node:crypto";
import { lstat, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { ViewerAssetsError } from "@praxity/export-pipeline/bundle-viewer";
import { CoursePracticeAdmissionError } from "@praxity/grammar";
import { createTranslator } from "use-intl/core";
import { CourseSettingError } from "../shared/course-manifest";
import { type ExportFormat, studioPortSchema } from "../shared/ipc-schemas";
import en from "../shared/messages/en.json" with { type: "json" };
import fr from "../shared/messages/fr.json" with { type: "json" };
import type { SelfCheckNarrationWarning } from "../shared/narration-sidecar";
import { OldFormatError } from "../shared/old-format-error";
import { previewMessages } from "../shared/preview-messages";
import {
	ProjectPermissionError,
	projectIdentityRecoveryAdvice,
	projectIdentityRecoveryMessage,
	projectPermissionMessage,
	projectPlainStoreMessage,
	projectPlainStorePath,
} from "../shared/project-write-errors";
import cliEn from "./cli-messages/en.json" with { type: "json" };
import cliFr from "./cli-messages/fr.json" with { type: "json" };
import { type CommentsExitCode, commentsHelp, runCommentsCli } from "./comments-cli";
import { COURSE_MANIFEST_FILENAME } from "./course-manifest-io";
import { DEFAULT_PROJECT_CONFIG } from "./default-project-config";
import {
	type EditExitCode,
	editHelp,
	runEditCli,
	runInspectBlocksCli,
	runInspectReportingCli,
} from "./edit-cli";
import { type AuthorWarning, ExportAccessibilityError } from "./export/accessibility-enforcement";
import { saveExport } from "./export/save-export";
import {
	formatIdentityAdvice,
	formatIdentityBlockLocation,
	runIdentityInitCli,
} from "./identity-init-cli";
import { identityMergeHelp, runIdentityMergeCli } from "./identity-merge-cli";
import { IdentitySourceError, IdentityStoreError } from "./identity-store";
import { InitSettingsError, InitTargetError, initCourse } from "./init-course";
import { narrationHelp, runNarrationCli } from "./narration-cli";
import { LocalEditorStore } from "./operations/local-editor-store";
import {
	assertProjectWritesAllowed,
	extractProjectRecovery,
	listProjectRecovery,
	ProjectRecoveryRestoreError,
	ProjectRecoveryRestoreHeldError,
	resolveProjectRecovery,
	restoreProjectRecovery,
	withProjectFileTransaction,
} from "./project-file-transactions";
import { sourceErrorRepair } from "./studio/identity-review";
import { ReviewAssetsError } from "./studio/read-only-server";
import { isLinkedReviewWorktree, openReviewStore, ReviewStoreError } from "./studio/review-store";
import type { StudioServer } from "./studio/server";

const CLI_FORMATS = new Set<ExportFormat>(["html", "scorm-1.2", "scorm-2004", "runtime", "pdf"]);
const draftExportCommand = "praxity recovery export-drafts <project-dir> <new-directory>";

const help = (args: string[]) => {
	const locale = args[args.indexOf("--lang") + 1] === "fr" ? "fr" : "en";
	const messages = locale === "fr" ? cliFr : cliEn;
	const t = createTranslator({ locale, messages });
	return t
		.raw("help")
		.replace("{draftExportCommand}", () => draftExportCommand)
		.replace("{initHelp}", () => messages.init.help)
		.replace("{identityHelp}", () => messages.identityInit.help)
		.replace("{mergeHelp}", () => identityMergeHelp)
		.replace("{narrationHelp}", () => narrationHelp)
		.replace("{editHelp}", () => editHelp(args))
		.replace("{commentsHelp}", () => commentsHelp(args))
		.replace("{reviewHelp}", () => messages.studio.reviewHelp);
};

interface CliRuntime {
	writeIdentityNotice?: (text: string) => Promise<void>;
	writeNotice?: (text: string) => void;
	openReviewStore?: typeof openReviewStore;
	typstExecutablePath?: string;
	pdfAssetsDir?: string;
	appVersion: string;
	sourceRevision?: string;
	exportAssetsDir: string;
	expectedAppVersion?: string;
	expectedViewerSourceHash?: string;
}

export interface CliExecution {
	exitCode: EditExitCode | CommentsExitCode;
	stdout: string;
	stderr: string;
	studioServer?: StudioServer;
	openBrowser?: boolean;
}

interface ParsedExportArgs {
	pageSize?: "a4" | "letter";
	includeAnswerSheet: boolean;
	projectDir: string;
	format: Exclude<ExportFormat, "xapi">;
	outputPath: string;
	allowCriticalA11yIssues: boolean;
}

class CliError extends Error {
	readonly code: string;
	readonly exitCode: 1 | 2;
	readonly details?: unknown;

	constructor(code: string, message: string, exitCode: 1 | 2, details?: unknown, cause?: unknown) {
		super(message, { cause });
		this.name = "CliError";
		this.code = code;
		this.exitCode = exitCode;
		this.details = details;
	}
}

function parseExportArgs(args: string[], t: ReturnType<typeof createTranslator>): ParsedExportArgs {
	let projectDir: string | undefined;
	let format: ParsedExportArgs["format"] | undefined;
	let outputPath: string | undefined;
	let allowCriticalA11yIssues = false;
	let pageSize: "a4" | "letter" | undefined;
	let includeAnswerSheet = false;

	for (let index = 1; index < args.length; index++) {
		const argument = args[index];
		if (argument === "--include-answer-sheet") {
			if (includeAnswerSheet)
				throw new CliError("invalid_arguments", t("refusals.once", { argument }), 2);
			includeAnswerSheet = true;
			continue;
		}
		if (argument === "--paper-size") {
			const value = args[++index];
			if (pageSize || (value !== "a4" && value !== "letter"))
				throw new CliError("invalid_arguments", t("refusals.paperSize"), 2);
			pageSize = value;
			continue;
		}
		if (argument === "--allow-critical-a11y-issues") {
			if (allowCriticalA11yIssues) {
				throw new CliError("invalid_arguments", t("refusals.once", { argument }), 2);
			}
			allowCriticalA11yIssues = true;
			continue;
		}
		if (argument === "--format" || argument === "--output") {
			const value = args[++index];
			if (!value || value.startsWith("--")) {
				throw new CliError("invalid_arguments", t("refusals.value", { argument }), 2);
			}
			if (argument === "--format") {
				if (format) throw new CliError("invalid_arguments", t("refusals.formatOnce"), 2);
				if (!CLI_FORMATS.has(value as ExportFormat)) {
					throw new CliError("invalid_arguments", t("refusals.format", { value }), 2);
				}
				format = value as ParsedExportArgs["format"];
			} else {
				if (outputPath) {
					throw new CliError("invalid_arguments", t("refusals.outputOnce"), 2);
				}
				outputPath = value;
			}
			continue;
		}
		if (argument.startsWith("-")) {
			throw new CliError("invalid_arguments", t("refusals.unknown", { argument }), 2);
		}
		if (projectDir) {
			throw new CliError("invalid_arguments", t("refusals.unexpected", { argument }), 2);
		}
		projectDir = argument;
	}

	if (!projectDir) throw new CliError("invalid_arguments", t("refusals.missingProject"), 2);
	if (!format) throw new CliError("invalid_arguments", t("refusals.missingFormat"), 2);
	if (!outputPath) throw new CliError("invalid_arguments", t("refusals.missingOutput"), 2);
	const extension = format === "pdf" ? ".pdf" : ".zip";
	if (path.extname(outputPath).toLowerCase() !== extension) {
		throw new CliError("invalid_arguments", t("refusals.extension", { extension }), 2);
	}
	if (format !== "pdf" && (pageSize || includeAnswerSheet))
		throw new CliError("invalid_arguments", t("refusals.pdfOptions"), 2);

	return { projectDir, format, outputPath, allowCriticalA11yIssues, pageSize, includeAnswerSheet };
}

async function resolveProjectDir(
	projectDir: string,
	t: ReturnType<typeof createTranslator>,
): Promise<string> {
	try {
		const resolved = await realpath(path.resolve(projectDir));
		if (!(await stat(resolved)).isDirectory()) throw new Error(t("refusals.notDirectory"));
		return resolved;
	} catch (error) {
		throw new CliError("project_not_found", t("refusals.project", { projectDir }), 1, {
			cause: error instanceof Error ? error.message : String(error),
		});
	}
}

async function resolvePaths(
	parsed: ParsedExportArgs,
	t: ReturnType<typeof createTranslator>,
): Promise<{
	projectDir: string;
	outputPath: string;
}> {
	const projectDir = await resolveProjectDir(parsed.projectDir, t);
	const outputPath = path.resolve(parsed.outputPath);
	try {
		if (!(await stat(path.dirname(outputPath))).isDirectory())
			throw new Error(t("refusals.notDirectory"));
		try {
			if ((await stat(outputPath)).isDirectory()) throw new Error(t("refusals.outputDirectory"));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		}
	} catch (error) {
		throw new CliError("output_invalid", t("refusals.output", { outputPath }), 1, {
			cause: error instanceof Error ? error.message : String(error),
		});
	}
	return { projectDir, outputPath };
}

async function replaceOutput(
	outputPath: string,
	bytes: Buffer,
	t: ReturnType<typeof createTranslator>,
): Promise<void> {
	try {
		await saveExport(path.dirname(outputPath), outputPath, bytes);
	} catch (error) {
		throw new CliError("output_write_failed", t("refusals.write", { outputPath }), 1, {
			cause: error instanceof Error ? error.message : String(error),
		});
	}
}

function jsonExecution(exitCode: 0 | 1 | 2, value: unknown, stderr = ""): CliExecution {
	return {
		exitCode,
		stdout: `${JSON.stringify(value)}\n`,
		stderr: stderr ? `${stderr}\n` : "",
	};
}

async function errorExecution(
	error: unknown,
	command = "export",
	locale: "en" | "fr" = "en",
	course?: string,
): Promise<CliExecution> {
	if (error instanceof ProjectPermissionError)
		return errorExecution(
			new CliError(error.code, projectPermissionMessage(locale), 1),
			command,
			locale,
		);
	const refusedSetting = CourseSettingError.in(locale, error) ?? OldFormatError.in(locale, error);
	if (refusedSetting) {
		return errorExecution(
			new CliError("project_invalid", refusedSetting.message, 1),
			command,
			locale,
		);
	}
	const messages = (locale === "fr" ? cliFr : cliEn).identityInit;
	const seen = new Set<unknown>();
	let cause = error;
	while (!(error instanceof CliError) && cause instanceof Error && !seen.has(cause)) {
		seen.add(cause);
		if ((cause as { code?: string }).code === "ERECOVERYREQUIRED")
			return errorExecution(
				new CliError("ERECOVERYREQUIRED", messages.recoveryRequired, 1),
				command,
				locale,
			);
		cause = cause.cause;
	}
	const identityAdvice = projectIdentityRecoveryAdvice(error, locale);
	if (identityAdvice)
		return errorExecution(new CliError("EIDENTITY", identityAdvice, 1), command, locale);
	const identityError =
		error instanceof Error &&
		(error.cause instanceof IdentityStoreError || error.cause instanceof IdentitySourceError)
			? error.cause
			: error;
	if (
		command === "export" &&
		identityError instanceof IdentitySourceError &&
		!(error instanceof (await import("./export/lesson-diagnostics")).LessonDiagnosticsError)
	) {
		const message = [
			formatIdentityAdvice(messages.exportSourceError, course, identityError),
			sourceErrorRepair(locale, identityError),
		]
			.filter(Boolean)
			.join(" ");
		return errorExecution(
			new CliError(error === identityError ? "EIDENTITY" : "project_invalid", message, 1),
			command,
			locale,
		);
	}
	if (
		command === "export" &&
		identityError instanceof IdentityStoreError &&
		identityError.messageRef.key === "desktop.identity.exportRefused"
	) {
		const initialization = identityError.initialization;
		const contested = initialization?.contested;
		const pending = initialization?.pending;
		const advice = contested
			? messages.exportContested
			: pending?.sameTitlePages
				? messages.exportSameTitlePages
				: pending && initialization?.rederive
					? messages.exportMixedRederiveAdvice
					: pending
						? pending.copyCountDropped
							? messages.exportCopyCountDropped
							: messages.exportPendingAdvice
						: initialization?.rederive
							? initialization.retired.length && !initialization.added.length
								? messages.exportDeletionAdvice
								: messages.exportRederiveAdvice
							: messages.exportAdvice;
		const locations =
			contested || pending
				? []
				: (initialization?.added.map((block) =>
						formatIdentityBlockLocation(block, messages.blockLocation),
					) ?? []);
		const message = [
			...(contested || pending ? [] : [messages.exportRefused]),
			formatIdentityAdvice(advice, course, contested ?? pending, messages),
			...locations,
			...(initialization?.rederive && !contested && !pending
				? [formatIdentityAdvice(messages.keepIds, course, undefined, messages)]
				: []),
		].join("\n");
		return errorExecution(
			new CliError(error === identityError ? "EIDENTITY" : "project_invalid", message, 1),
			command,
			locale,
		);
	}
	if (error instanceof CliError) {
		return jsonExecution(
			error.exitCode,
			{
				ok: false,
				error: {
					code: error.code,
					message: error.message,
					...(error.details === undefined ? {} : { details: error.details }),
				},
			},
			(locale === "fr" ? cliFr : cliEn).commandFailed
				.replace("{command}", command)
				.replace("{reason}", () => error.message),
		);
	}
	if (error instanceof ExportAccessibilityError) {
		return jsonExecution(
			1,
			{
				ok: false,
				error: {
					code: "accessibility_blocked",
					message: previewMessages[locale === "fr" ? "fr" : "en"].exportAccessibilityBlocked,
					details: { criticalIssueCount: error.issues.length, issues: error.issues },
				},
			},
			(locale === "fr" ? cliFr : cliEn).commandFailed
				.replace("{command}", command)
				.replace("{reason}", () =>
					[
						previewMessages[locale === "fr" ? "fr" : "en"].exportAccessibilityBlocked,
						...error.issues.map(({ file, line, message }) =>
							file ? `${file}:${line}: ${message}` : message,
						),
					].join("\n"),
				),
		);
	}
	if (error instanceof ViewerAssetsError) {
		return jsonExecution(
			1,
			{ ok: false, error: { code: "export_assets_missing", message: error.message } },
			(locale === "fr" ? cliFr : cliEn).commandFailed
				.replace("{command}", command)
				.replace("{reason}", () => error.message),
		);
	}
	const { LessonDiagnosticsError } = await import("./export/lesson-diagnostics");
	if (error instanceof LessonDiagnosticsError || error instanceof CoursePracticeAdmissionError) {
		const ownCode =
			command === "inspect" ||
			[
				"project_invalid",
				"unsupported-runtime",
				"choice-invalid-attempts",
				"require-not-completable",
				"item-visibility",
				"unknown-block-field",
				"unknown-logic-name",
				"logic-block-other-page",
				"undefined-glossary-term",
				"conflicting-glossary-definitions",
			].includes(error.code) ||
			error.code.startsWith("highlight-");
		return jsonExecution(
			1,
			{
				ok: false,
				error: {
					code: ownCode ? error.code : "export_failed",
					message: error.message,
					diagnostics: error.diagnostics,
				},
			},
			(locale === "fr" ? cliFr : cliEn).commandFailed
				.replace("{command}", command)
				.replace("{reason}", () => error.message),
		);
	}
	const { ProjectExportError } = await import("./export/export-project");
	const { EmptyCourseError } = await import("@praxity/export-pipeline");
	if (error instanceof ProjectExportError || error instanceof EmptyCourseError) {
		return jsonExecution(
			1,
			{ ok: false, error: { code: error.code, message: error.message } },
			(locale === "fr" ? cliFr : cliEn).commandFailed
				.replace("{command}", command)
				.replace("{reason}", () => error.message),
		);
	}
	const message = error instanceof Error ? error.message : String(error);
	return jsonExecution(
		1,
		{ ok: false, error: { code: "export_failed", message } },
		(locale === "fr" ? cliFr : cliEn).commandFailed
			.replace("{command}", command)
			.replace("{reason}", () => message),
	);
}

export async function runPraxityCli(args: string[], runtime: CliRuntime): Promise<CliExecution> {
	if (args[0] === "--help" || args[0] === "-h" || args.includes("--help") || args.includes("-h")) {
		if (args[0] === "init") {
			const messages = (args.includes("fr") ? cliFr : cliEn).init;
			return { exitCode: 0, stdout: `${messages.usage}\n${messages.help}\n`, stderr: "" };
		}
		if (args[0] === "comments")
			return { exitCode: 0, stdout: `${commentsHelp(args)}\n`, stderr: "" };
		return { exitCode: 0, stdout: `${help(args)}\n`, stderr: "" };
	}
	if (args[0] === "--version" || args[0] === "-v") {
		const revision = runtime.sourceRevision ? ` (${runtime.sourceRevision})` : "";
		return { exitCode: 0, stdout: `${runtime.appVersion}${revision}\n`, stderr: "" };
	}
	const writes =
		["init", "studio"].includes(args[0]) ||
		(args[0] === "identity" && ["init", "merge"].includes(args[1])) ||
		(args[0] === "edit" && !args.includes("--dry-run")) ||
		(args[0] === "comments" && ["reply", "resolve", "reopen"].includes(args[1])) ||
		(args[0] === "narration" && ["accept", "attach"].includes(args[1])) ||
		(args[0] === "recovery" && !["list", "export-drafts"].includes(args[1]));
	try {
		if (writes) assertProjectWritesAllowed();
	} catch (error) {
		return errorExecution(error, args[0], args[args.indexOf("--lang") + 1] === "fr" ? "fr" : "en");
	}
	if (args[0] === "narration") return runNarrationCli(args);
	if (args[0] === "edit") return runEditCli(args);
	if (args[0] === "comments") return runCommentsCli(args, runtime.openReviewStore);
	if (args[0] === "inspect" && args[2] === "--reporting") return runInspectReportingCli(args);
	if (args[0] === "inspect" && (args.includes("--blocks") || args.includes("--text-fields")))
		return runInspectBlocksCli(args);
	if (args[0] === "identity")
		return args[1] === "init"
			? runIdentityInitCli(args, runtime.writeIdentityNotice).catch((error) =>
					errorExecution(
						error,
						"identity",
						args[args.indexOf("--lang") + 1] === "fr" ? "fr" : "en",
					),
				)
			: runIdentityMergeCli(args);
	let adviceLocale: "en" | "fr" = "en";
	if (
		["init", "inspect", "export", "studio", "recovery"].includes(args[0]) &&
		args.includes("--lang")
	) {
		const index = args.indexOf("--lang");
		const language = args[index + 1];
		if (!["en", "fr"].includes(language) || args.lastIndexOf("--lang") !== index)
			return errorExecution(
				new CliError(
					"invalid_arguments",
					(language === "fr" ? cliFr : cliEn).adviceLanguageOption,
					2,
				),
				args[0] === "init" || args[0] === "inspect" ? args[0] : "export",
				language === "fr" ? "fr" : "en",
			);
		adviceLocale = language as "en" | "fr";
		args = [...args.slice(0, index), ...args.slice(index + 2)];
	}
	const t = createTranslator({
		locale: adviceLocale,
		messages: adviceLocale === "fr" ? cliFr : cliEn,
	});
	const advice = createTranslator({
		locale: adviceLocale,
		messages: adviceLocale === "fr" ? fr : en,
		namespace: "narrationAdvice",
	});
	const narrationAdvice = (warning: SelfCheckNarrationWarning & { file?: string }) =>
		`${warning.file}: ${advice("selfCheckSpoiler", { line: warning.line })}`;
	const authorAdvice = ({ file, message, hint }: AuthorWarning) => `${file}: ${message}. ${hint}`;

	if (args[0] === "init") {
		const messages = (adviceLocale === "fr" ? cliFr : cliEn).init;
		if (args.length > 2 || args[1]?.startsWith("-"))
			return errorExecution(
				new CliError("invalid_arguments", messages.usage, 2),
				"init",
				adviceLocale,
			);
		let root: string;
		try {
			root = await resolveProjectDir(args[1] ?? process.cwd(), t);
		} catch {
			return errorExecution(
				new CliError("project_not_found", messages.missingCourse, 1),
				"init",
				adviceLocale,
			);
		}
		try {
			const result = await initCourse(root);
			return {
				exitCode: 0,
				stderr: "",
				stdout: `${[
					result.settings === "updated" ? messages.updatedSettings : messages.unchangedSettings,
					result.git === "not-git"
						? messages.noGit
						: result.git === "updated"
							? messages.updatedGit
							: messages.unchangedGit,
					...result.retained.map((entry) => messages.retained.replace("{entry}", entry)),
					...result.names.map(({ name, status }) =>
						messages[status === "retained" ? "authorChoice" : status].replace("{name}", name),
					),
					messages.preserved,
					messages.workspace,
					messages.userSettings,
					messages.unhide,
				].join("\n")}\n`,
			};
		} catch (error) {
			const failure = await errorExecution(
				new CliError(
					error instanceof InitSettingsError
						? "init_settings_invalid"
						: error instanceof InitTargetError && error.notWritable
							? "init_not_writable"
							: "init_failed",
					error instanceof InitSettingsError
						? messages.invalidSettings
						: error instanceof InitTargetError
							? messages[error.notWritable ? "notWritable" : "targetFailed"].replace(
									"{target}",
									error.target === "settings" ? ".vscode/settings.json" : messages.gitTarget,
								)
							: messages.failed,
					1,
				),
				"init",
				adviceLocale,
			);
			if (error instanceof InitTargetError && error.settings)
				failure.stderr = `${error.settings === "updated" ? messages.updatedSettings : messages.unchangedSettings}\n${failure.stderr}`;
			return failure;
		}
	}
	if (args[0] === "recovery") {
		try {
			const action = args[1];
			if (
				!args[2] ||
				!["run", "list", "extract", "restore", "resolve", "export-drafts"].includes(action) ||
				args.length !==
					{ run: 3, list: 3, extract: 5, restore: 6, resolve: 4, "export-drafts": 4 }[action]
			)
				throw new CliError(
					"invalid_arguments",
					(adviceLocale === "fr" ? cliFr : cliEn).recovery.usage,
					2,
				);
			const root = await resolveProjectDir(args[2], t);
			if (action === "list") {
				const archives = await listProjectRecovery(root);
				try {
					return jsonExecution(0, {
						ok: true,
						archives,
						...(await new LocalEditorStore(root).draftInventory()),
					});
				} catch (error) {
					return jsonExecution(0, {
						ok: true,
						archives,
						drafts: [],
						draftsError: error instanceof Error ? error.message : String(error),
					});
				}
			}
			if (action === "export-drafts")
				return jsonExecution(0, {
					ok: true,
					...(await new LocalEditorStore(root).draftExport(args[3])),
				});
			if (action === "run") await withProjectFileTransaction(root, async () => {}, "write", false);
			else if (action === "extract") await extractProjectRecovery(root, args[3], args[4]);
			else if (action === "restore") {
				await restoreProjectRecovery(root, args[3], args[4], args[5]);
				return jsonExecution(0, {
					ok: true,
					message: (adviceLocale === "fr" ? cliFr : cliEn).recovery.restoreHeld,
				});
			} else await resolveProjectRecovery(root, args[3]);
			return jsonExecution(0, { ok: true });
		} catch (error) {
			const message =
				projectIdentityRecoveryAdvice(error, adviceLocale) ??
				(error instanceof ProjectRecoveryRestoreError
					? (adviceLocale === "fr" ? cliFr : cliEn).recovery[error.reason]
					: error instanceof Error
						? error.message
						: String(error));
			return errorExecution(
				error instanceof CliError
					? error
					: new CliError(
							"recovery_failed",
							error instanceof ProjectRecoveryRestoreHeldError
								? `${message} ${(adviceLocale === "fr" ? cliFr : cliEn).recovery.restoreHeld}`
								: message,
							1,
						),
				"recovery",
				adviceLocale,
			);
		}
	}
	if (args[0] === "studio") {
		try {
			let projectDir: string | undefined;
			let noOpen = false;
			let reviewEnabled = false;
			let port: number | undefined;
			for (let index = 1; index < args.length; index++) {
				const argument = args[index];
				if (argument === "--port") {
					const value = args[++index];
					const parsed = studioPortSchema.safeParse(Number(value));
					if (port !== undefined || !/^\d+$/.test(value ?? "") || !parsed.success)
						throw new CliError("invalid_arguments", t("refusals.port"), 2);
					port = parsed.data;
					continue;
				}
				if (argument === "--no-open" && !noOpen) noOpen = true;
				else if (argument === "--review" && !reviewEnabled) reviewEnabled = true;
				else if (!argument.startsWith("-") && !projectDir) projectDir = argument;
				else throw new CliError("invalid_arguments", t.raw("refusals.studioUsage"), 2);
			}
			if (!projectDir) throw new CliError("invalid_arguments", t("refusals.missingProject"), 2);
			const root = await resolveProjectDir(projectDir, t);
			if (reviewEnabled) {
				const manifest = await lstat(path.join(root, COURSE_MANIFEST_FILENAME)).catch(
					(error: unknown) => {
						if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
						throw error;
					},
				);
				if (!manifest?.isFile()) {
					const messages = createTranslator({
						locale: adviceLocale,
						messages: adviceLocale === "fr" ? cliFr : cliEn,
					});
					return errorExecution(
						new CliError(
							"course_manifest_required",
							messages("studio.reviewCourseRequired", { filename: COURSE_MANIFEST_FILENAME }),
							1,
						),
						"studio",
						adviceLocale,
					);
				}
			}
			const { startStudioServer } = await import("./studio/server");
			let portFallback = false;
			let reviewPortFallback = false;
			const review = reviewEnabled
				? {
						store: await openReviewStore(root),
						capability: randomBytes(32).toString("base64url"),
						assetsDir: runtime.exportAssetsDir,
						onPortFallback: () => {
							reviewPortFallback = true;
						},
					}
				: undefined;
			const server = await startStudioServer({
				projectDir: root,
				locale: adviceLocale,
				port,
				onPortFallback: () => {
					portFallback = true;
				},
				exportAssetsDir: runtime.exportAssetsDir,
				review,
				writeNotice: runtime.writeNotice,
			});
			let draftCount = 0;
			let draftsUnavailable = false;
			try {
				const inventory = await new LocalEditorStore(root).draftInventory();
				draftCount = inventory.drafts.length;
				draftsUnavailable = inventory.skippedDraftFiles.length > 0;
			} catch {
				draftsUnavailable = true;
			}
			const messages = createTranslator({
				locale: adviceLocale,
				messages: adviceLocale === "fr" ? cliFr : cliEn,
			});
			const notices = [
				...(portFallback ? [messages("studio.portFallback")] : []),
				...(reviewEnabled && (await isLinkedReviewWorktree(root))
					? [messages("reviewWorktreeWarning")]
					: []),
				...(reviewPortFallback ? [messages("studio.reviewPortFallback")] : []),
				...(draftCount
					? [messages("recovery.draftsNotice", { count: draftCount, command: draftExportCommand })]
					: []),
				...(draftsUnavailable ? [messages("recovery.draftsSkippedNotice")] : []),
			];
			return {
				exitCode: 0,
				stdout: `${server.readyUrl}\n`,
				stderr: notices.length ? `${notices.join(" ")}\n` : "",
				studioServer: server,
				openBrowser: !noOpen,
			};
		} catch (error) {
			if (error instanceof ReviewStoreError || error instanceof ReviewAssetsError) {
				const messages = createTranslator({
					locale: adviceLocale,
					messages: adviceLocale === "fr" ? cliFr : cliEn,
				});
				return errorExecution(
					new CliError(
						error instanceof ReviewStoreError ? error.code : "review_assets_missing",
						error instanceof ReviewStoreError
							? messages("studio.reviewRefused", { code: error.code, path: error.path })
							: messages("studio.reviewAssetsMissing", { filename: error.filename }),
						1,
					),
					"studio",
					adviceLocale,
				);
			}
			const plainStorePath = projectPlainStorePath(error);
			if (plainStorePath !== undefined) {
				const message = projectPlainStoreMessage(plainStorePath, adviceLocale);
				return jsonExecution(
					1,
					{
						ok: false,
						error: {
							code: "EIDENTITY",
							message,
							messageRef: {
								key: "desktop.identity.plainStoreRequired",
								args: { path: plainStorePath },
							},
						},
					},
					message,
				);
			}
			if (
				error instanceof IdentityStoreError &&
				error.messageRef.key === "desktop.identity.missingEstablished"
			)
				return errorExecution(
					new CliError("EIDENTITY", projectIdentityRecoveryMessage(adviceLocale), 1),
					"studio",
					adviceLocale,
				);
			return errorExecution(
				error instanceof CliError
					? error
					: new CliError(
							"studio_failed",
							error instanceof Error ? error.message : t("refusals.startup"),
							1,
							undefined,
							error,
						),
				"studio",
				adviceLocale,
			);
		}
	}
	if (args[0] === "inspect" && args.includes("--design")) {
		try {
			const json = args[3] === "--json";
			if (args[2] !== "--design" || args[1].startsWith("-") || args.length !== (json ? 4 : 3))
				throw new CliError("invalid_arguments", t.raw("refusals.inspectDesignUsage"), 2);
			const projectDir = await resolveProjectDir(args[1], t);
			if (
				!(await stat(path.join(projectDir, COURSE_MANIFEST_FILENAME)).catch(() => null))?.isFile()
			)
				throw new CliError("project_invalid", t("comments.course-manifest-missing"), 1);
			const report = await (await import("./export/inspect-design")).inspectDesign(
				projectDir,
				runtime.appVersion,
				path.join(runtime.exportAssetsDir, "viewer.version.json"),
				adviceLocale,
			);
			if (json) return jsonExecution(0, { ok: true, ...report });
			const { designInspectionText } = await import("./inspect-design-text");
			return { exitCode: 0, stdout: designInspectionText(report, adviceLocale), stderr: "" };
		} catch (error) {
			return errorExecution(
				error instanceof CliError
					? error
					: new CliError(
							"project_invalid",
							projectIdentityRecoveryAdvice(error, adviceLocale) ??
								(error instanceof Error ? error.message : String(error)),
							1,
							undefined,
							error,
						),
				"inspect",
				adviceLocale,
			);
		}
	}
	if (args[0] === "inspect") {
		try {
			if (
				(args.length !== 2 &&
					!(args.length === 4 && args[2] === "--schema" && ["0", "1"].includes(args[3]))) ||
				!args[1] ||
				args[1].startsWith("-")
			) {
				throw new CliError("invalid_arguments", t.raw("refusals.inspectUsage"), 2);
			}
			const projectDir = await resolveProjectDir(args[1], t);

			const inspected = await (args[3] === "1"
				? (await import("./export/inspect-project-v1")).inspectProjectV1
				: (await import("./export/inspect-project")).inspectProject)(
				projectDir,
				runtime.appVersion,
				adviceLocale,
			);
			const { stopsExport } = await import("./export/publication-warnings");
			return jsonExecution(
				0,
				{ ok: true, ...inspected },
				[
					...inspected.warnings
						.filter(
							(warning): warning is AuthorWarning => "hint" in warning && stopsExport(warning.code),
						)
						.map(authorAdvice),
					...inspected.warnings
						.filter(
							(warning): warning is SelfCheckNarrationWarning & { file: string } =>
								warning.code === "ENARRATIONSELFCHECKSPOILER",
						)
						.map(narrationAdvice),
				].join("\n"),
			);
		} catch (error) {
			const { LessonDiagnosticsError } = await import("./export/lesson-diagnostics");
			return errorExecution(
				error instanceof CliError || error instanceof LessonDiagnosticsError
					? error
					: new CliError(
							"project_invalid",
							projectIdentityRecoveryAdvice(error, adviceLocale) ??
								(error instanceof Error ? error.message : String(error)),
							1,
							undefined,
							error,
						),
				"inspect",
				adviceLocale,
			);
		}
	}
	if (args[0] !== "export") {
		return errorExecution(
			new CliError("invalid_arguments", `${cliEn.expectedCommand}\n${cliFr.expectedCommand}`, 2),
		);
	}

	let exportCourse: string | undefined;
	try {
		const parsed = parseExportArgs(args, t);
		const resolved = await resolvePaths(parsed, t);
		exportCourse = resolved.projectDir;
		const { exportProject } = await import("./export/export-project");
		const result = await exportProject({
			adviceLocale,
			projectDir: resolved.projectDir,
			manifestPolicy: "read-only",
			format: parsed.format,
			...(parsed.format === "pdf"
				? {
						pageSize: parsed.pageSize ?? "a4",
						includeAnswerSheet: parsed.includeAnswerSheet,
						typstExecutablePath: runtime.typstExecutablePath,
						pdfAssetsDir: runtime.pdfAssetsDir,
					}
				: {}),
			exportAssetsDir: runtime.exportAssetsDir,
			scope: "course",
			fallbackCompletionThreshold: DEFAULT_PROJECT_CONFIG.export.completionThreshold,
			enforceAccessibility: !parsed.allowCriticalA11yIssues,
			expectedAppVersion: runtime.expectedAppVersion,
			expectedViewerSourceHash: runtime.expectedViewerSourceHash,
		});
		await replaceOutput(resolved.outputPath, "pdf" in result ? result.pdf : result.zip, t);
		const overridden = result.criticalAccessibilityIssues.length > 0;
		return jsonExecution(
			0,
			{
				ok: true,
				outputPath: resolved.outputPath,
				format: parsed.format,
				pageCount: result.pageCount,
				...(result.designWarnings?.length ||
				result.narrationWarnings?.length ||
				result.authorWarnings?.length
					? {
							warnings: [
								...(result.designWarnings ?? []),
								...(result.narrationWarnings ?? []),
								...(result.authorWarnings ?? []),
							],
						}
					: {}),
				...("pdf" in result ? { diagnostics: result.diagnostics } : {}),
				...("scorm12Storage" in result ? { scorm12Storage: result.scorm12Storage } : {}),
				accessibility: overridden
					? {
							status: "overridden",
							criticalIssueCount: result.criticalAccessibilityIssues.length,
							issues: result.criticalAccessibilityIssues,
						}
					: { status: "passed" },
			},
			[
				...(result.designWarnings ?? []).map((warning) => `${warning.file}: ${warning.message}`),
				...(result.narrationWarnings ?? []).map(narrationAdvice),
				...(result.authorWarnings ?? []).map(authorAdvice),
				...(overridden
					? [
							t("refusals.accessibilityWarning", {
								count: result.criticalAccessibilityIssues.length,
							}),
						]
					: []),
				...("scorm12Storage" in result && result.scorm12Storage?.largest
					? [
							t("refusals.storageWarning", {
								length: result.scorm12Storage.estimatedLength,
								limit: result.scorm12Storage.limit,
								advice: t(`refusals.storage.${result.scorm12Storage.largest.kind}`, {
									count: result.scorm12Storage.largest.count,
								}),
							}),
						]
					: []),
				...("pdf" in result
					? result.diagnostics.map(
							(diagnostic) =>
								`${diagnostic.lessonId}${diagnostic.blockId ? ` / ${diagnostic.blockId}` : ""}: ${diagnostic.message}`,
						)
					: []),
			].join("\n"),
		);
	} catch (error) {
		return errorExecution(error, "export", adviceLocale, exportCourse);
	}
}
