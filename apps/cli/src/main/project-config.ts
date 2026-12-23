import { join } from "node:path";
import { DEFAULT_PROJECT_CONFIG, type ProjectConfig } from "@praxity/editor-core/types";
import { createTranslator } from "use-intl/core";
import { projectConfigSchema } from "../shared/ipc-schemas";
import cliEn from "./cli-messages/en.json" with { type: "json" };
import cliFr from "./cli-messages/fr.json" with { type: "json" };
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

async function readSavedConfig(projectDir: string, locale: "en" | "fr" = "en") {
	let source: string;
	try {
		source = (await readFileWithin(
			projectDir,
			join(projectDir, "praxity.json"),
			"utf-8",
		)) as string;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return projectConfigSchema.parse({});
		throw error;
	}
	const t = createTranslator({
		locale,
		messages: locale === "fr" ? cliFr : cliEn,
		namespace: "projectConfig",
	});
	let config: unknown;
	try {
		config = JSON.parse(source.startsWith("\uFEFF") ? source.slice(1) : source);
	} catch (error) {
		throw new Error(t("invalidJson", { reason: (error as SyntaxError).message }), { cause: error });
	}
	const parsed = projectConfigSchema.safeParse(config);
	if (parsed.success) return parsed.data;
	throw new Error(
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
