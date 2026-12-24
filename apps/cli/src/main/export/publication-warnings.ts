import path from "node:path";
import type { ReadLessonResult } from "@praxity/grammar";
import { createTranslator } from "use-intl/core";
import en from "../../shared/messages/en.json" with { type: "json" };
import fr from "../../shared/messages/fr.json" with { type: "json" };
import type { resolveLessonNarration } from "../../shared/narration-sidecar";
import { type A11yRule, RULE_METADATA } from "../accessibility/rule-metadata";
import cliEn from "../cli-messages/en.json" with { type: "json" };
import cliFr from "../cli-messages/fr.json" with { type: "json" };
import { readFileWithin } from "../path-security";
import { type AuthorWarning, findExportBlockingIssues } from "./accessibility-enforcement";

export const stopsExport = (code: string | undefined): boolean =>
	code === "lesson-missing" ||
	code === "required-asset-missing" ||
	code === "assets-unreadable" ||
	code === "ENARRATIONUNLINKED" ||
	(code !== undefined &&
		code in RULE_METADATA &&
		RULE_METADATA[code as A11yRule].exportPolicy === "block");

export async function publicationWarnings(
	projectDir: string,
	file: string,
	read: ReadLessonResult,
	narration: Pick<ReturnType<typeof resolveLessonNarration>, "blocks" | "frontmatter" | "unlinked">,
	locale: "en" | "fr" = "en",
): Promise<AuthorWarning[]> {
	const rules = createTranslator({
		locale,
		messages: locale === "fr" ? fr : en,
		namespace: "a11yAudit.rules",
	});
	const readAsset = async (asset: string) => {
		const open = (name: string) =>
			readFileWithin(projectDir, path.join(projectDir, name)) as Promise<Buffer>;
		return open(asset).catch(() => open(decodeURIComponent(asset)));
	};
	const { blocking } = await findExportBlockingIssues(
		{ id: file, title: file, blocks: narration.blocks },
		[read],
		readAsset,
	);
	const warnings = blocking.map((issue): AuthorWarning => {
		const rule = issue.rule as "empty-link";
		const span = issue.blockId ? read.spans.get(issue.blockId) : undefined;
		return {
			code: issue.rule,
			severity: "warning",
			file,
			...(span ? { line: span.startLine + 1 } : {}),
			message: rules(`${rule}.title`),
			hint: rules(`${rule}.description`),
		};
	});
	const count = narration.unlinked.length;
	if (count && narration.frontmatter.narrationEnabled) {
		const t = createTranslator({
			locale,
			messages: locale === "fr" ? cliFr : cliEn,
			namespace: "unlinkedNarration",
		});
		warnings.push({
			code: "ENARRATIONUNLINKED",
			severity: "warning",
			file,
			message: t("message", { count }),
			hint: t("hint"),
		});
	}
	return warnings;
}
