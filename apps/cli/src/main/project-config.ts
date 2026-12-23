import { join } from "node:path";
import { DEFAULT_PROJECT_CONFIG, type ProjectConfig } from "@praxity/editor-core/types";
import { createTranslator } from "use-intl/core";
import { projectConfigSchema } from "../shared/ipc-schemas";
import cliEn from "./cli-messages/en.json" with { type: "json" };
import cliFr from "./cli-messages/fr.json" with { type: "json" };
import type { AuthorWarning } from "./export/accessibility-enforcement";
import { readFileWithin } from "./path-security";
import { withProjectFileTransaction } from "./project-file-transactions";

export async function readProjectConfig(
	projectDir: string,
	adviceLocale?: "en" | "fr",
): Promise<ProjectConfig> {
	const saved = await withProjectFileTransaction(
		projectDir,
		() => readSavedConfig(projectDir, adviceLocale),
		"read",
	);
	return {
		...DEFAULT_PROJECT_CONFIG,
		...saved,
		export: { ...DEFAULT_PROJECT_CONFIG.export, ...saved.export },
	};
}

type CompletionSettings = Partial<
	Pick<ProjectConfig["export"], "completionThreshold" | "requireKnowledgeChecks" | "passingScore">
>;

export async function resolveCompletionSettings(
	options: CompletionSettings & {
		projectDir: string;
		fallbackCompletionThreshold: number;
		adviceLocale?: "en" | "fr";
	},
) {
	const { export: saved } = await withProjectFileTransaction(
		options.projectDir,
		() => readSavedConfig(options.projectDir, options.adviceLocale),
		"read",
	);
	return {
		completionThreshold:
			options.completionThreshold ??
			saved?.completionThreshold ??
			options.fallbackCompletionThreshold,
		requireKnowledgeChecks:
			options.requireKnowledgeChecks ?? saved?.requireKnowledgeChecks ?? false,
		passingScore: options.passingScore ?? saved?.passingScore,
	};
}

const RETIRED_FIELDS = ["badge", "cloud"];

export async function projectConfigWarnings(
	projectDir: string,
	adviceLocale?: "en" | "fr",
): Promise<AuthorWarning[]> {
	const config = await withProjectFileTransaction(
		projectDir,
		() => readConfigFile(projectDir, adviceLocale),
		"read",
	);
	const t = configTranslator(adviceLocale);
	const fields = Object.keys(projectConfigSchema.shape);
	const settings = Object.keys(projectConfigSchema.shape.export.unwrap().shape);
	const unknown = [
		...Object.keys(config).filter((name) => ![...fields, ...RETIRED_FIELDS].includes(name)),
		...Object.keys((config as { export?: object }).export ?? {})
			.filter((name) => !settings.includes(name))
			.map((name) => `export.${name}`),
	];
	return unknown.map((name) => {
		const intended = (field: string) =>
			field.toLowerCase() === name.split(".").at(-1)?.toLowerCase();
		const setting = settings.find(intended);
		const field = fields.find(intended);
		return {
			code: "praxity-json-unknown-field",
			severity: "warning",
			file: "praxity.json",
			message: t("unknownField", { field: JSON.stringify(name) }),
			hint: setting
				? t("useSetting", { field: setting })
				: field
					? t("useField", { field })
					: t("checkField"),
		};
	});
}

export class ProjectConfigError extends Error {}

export function passMarkQuestionMessage(adviceLocale?: "en" | "fr") {
	return configTranslator(adviceLocale)("passMarkQuestion");
}

function configTranslator(locale: "en" | "fr" = "en") {
	return createTranslator({
		locale,
		messages: locale === "fr" ? cliFr : cliEn,
		namespace: "projectConfig",
	});
}

async function readSavedConfig(projectDir: string, adviceLocale?: "en" | "fr") {
	return projectConfigSchema.parse(await readConfigFile(projectDir, adviceLocale));
}

async function readConfigFile(projectDir: string, adviceLocale?: "en" | "fr"): Promise<object> {
	let bytes: Buffer;
	try {
		bytes = (await readFileWithin(projectDir, join(projectDir, "praxity.json"))) as Buffer;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
		throw error;
	}
	const t = configTranslator(adviceLocale);
	let config: unknown;
	try {
		config = JSON.parse(new TextDecoder().decode(bytes));
	} catch (error) {
		throw new ProjectConfigError(t("invalidJson", { reason: (error as SyntaxError).message }), {
			cause: error,
		});
	}
	const parsed = projectConfigSchema.safeParse(config);
	if (parsed.success) return config as object;
	throw new ProjectConfigError(
		parsed.error.issues
			.map(({ path }) =>
				path.length
					? t("invalidField", {
							field: path.join("."),
							expected: t(`expected.${String(path.at(-1))}` as "expected.version"),
						})
					: t("notObject", { example: '{ "export": { "passingScore": 0.8 } }' }),
			)
			.join("\n"),
		{ cause: parsed.error },
	);
}
