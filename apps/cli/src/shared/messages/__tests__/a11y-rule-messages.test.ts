import { readFileSync } from "node:fs";
import { createTranslator } from "use-intl";
import { describe, expect, it } from "vitest";
import { RULE_METADATA } from "../../../main/accessibility/rule-metadata";
import en from "../en.json";
import fr from "../fr.json";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const unionCodes = (path: string, name: string) => {
	const body = source(path).match(new RegExp(`export type ${name} =([^;]+);`))?.[1] ?? "";
	return [...body.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
};
const messageAt = (messages: unknown, path: string[]) =>
	path.reduce<unknown>(
		(node, key) => (node as Record<string, unknown> | undefined)?.[key],
		messages,
	);

describe("messages looked up by code", () => {
	const lexer = unionCodes(
		"../../../../../../packages/grammar/src/v4/lex/types.ts",
		"DiagnosticCode",
	);
	const tree = unionCodes(
		"../../../../../../packages/grammar/src/v4/tree/types.ts",
		"TreeDiagnosticCode",
	);
	const analysis = unionCodes(
		"../../../../../../packages/grammar/src/v4/tree/types.ts",
		"AnalysisDiagnosticCode",
	);
	const rules = [
		...Object.keys(RULE_METADATA),
		"ignored-lesson-layout-setting",
		"block-setting-without-effect",
		"block-setting-pdf-only",
		"glossary-mention-unfilled",
	];

	it.each([
		["en", en],
		["fr", fr],
	] as const)("has %s text for every grammar code and accessibility rule", (_locale, messages) => {
		for (const [codes, known] of [
			[lexer, "duplicate-setting"],
			[tree, "unclosed-block"],
			[analysis, "unknown-type"],
		] as const)
			expect(codes).toContain(known);
		const missing = [
			...[...lexer, ...tree, ...analysis].map((code) => ["op", "diagnostic", code]),
			...rules.map((rule) => ["a11yAudit", "rules", rule, "title"]),
		].filter((path) => !messageAt(messages, path));
		expect(missing).toEqual([]);
	});
});

describe("accessibility rule messages", () => {
	it("keeps the English and French rule catalogs aligned", () => {
		expect(Object.keys(fr.a11yAudit.rules).sort()).toEqual(Object.keys(en.a11yAudit.rules).sort());
	});

	it.each([
		["en", en],
		["fr", fr],
	] as const)("gives every %s rule a specific action", (_locale, messages) => {
		const vaguePhrases = [
			"Update this item",
			"Add the missing content",
			"Reduce this to a manageable amount",
			"Mettez à jour cet élément",
			"Ajoutez le contenu manquant",
			"Réduisez ce montant",
		];

		for (const [rule, message] of Object.entries(messages.a11yAudit.rules)) {
			const description =
				"description" in message
					? message.description
					: messages.op.diagnostic[rule as keyof typeof messages.op.diagnostic];
			expect(description, rule).toBeTruthy();
			expect(description.trim(), rule).not.toBe("");
			for (const phrase of vaguePhrases) {
				expect(description, rule).not.toContain(phrase);
			}
		}
	});

	it.each(["card-both-sides", "theme-warning-on-background-contrast", "completion-gate-reason"])(
		"covers the checker rule %s in messages and metadata",
		(rule) => {
			expect(en.a11yAudit.rules).toHaveProperty(rule);
			expect(fr.a11yAudit.rules).toHaveProperty(rule);
			expect(RULE_METADATA).toHaveProperty(rule);
		},
	);

	it("names the undefined abbreviation in both locales", () => {
		for (const [locale, messages] of [
			["en", en],
			["fr", fr],
		] as const) {
			const t = createTranslator({
				locale,
				messages,
				namespace: "a11yAudit",
			});
			expect(t("rules.abbreviation-undefined.description", { abbreviation: "WCAG" })).toContain(
				"WCAG",
			);
		}
	});
});
