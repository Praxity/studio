import { lessonErrorMessage } from "@praxity/grammar";
import { createTranslator } from "use-intl";
import { describe, expect, it } from "vitest";
import { RULE_METADATA } from "../../../main/accessibility/rule-metadata";
import cliFr from "../../../main/cli-messages/fr.json";
import en from "../en.json";
import fr from "../fr.json";

const messageAt = (messages: unknown, path: string[]) =>
	path.reduce<unknown>(
		(node, key) => (node as Record<string, unknown> | undefined)?.[key],
		messages,
	);

it("writes French apostrophes as ’ outside commands", () => {
	const text = JSON.stringify([fr, cliFr]).replace("title=L'urgence", "");
	expect(text.match(/.{0,30}\p{L}'\p{L}.{0,30}/gu)).toBeNull();
});

describe("messages looked up by rule", () => {
	const rules = [
		...Object.keys(RULE_METADATA),
		"ignored-font-setting",
		"ignored-radius-setting",
		"ignored-design-setting",
		"ignored-lesson-layout-setting",
		"block-setting-without-effect",
		"block-setting-pdf-only",
	];

	it.each([
		["en", en],
		["fr", fr],
	] as const)("has %s text for every accessibility rule", (_locale, messages) => {
		const missing = [...rules.map((rule) => ["a11yAudit", "rules", rule, "title"])].filter(
			(path) => !messageAt(messages, path),
		);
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
	] as const)("gives every %s rule a specific action", (locale, messages) => {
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
				"description" in message ? message.description : lessonErrorMessage(rule, locale);
			expect(description?.trim(), rule).toBeTruthy();
			for (const phrase of vaguePhrases) {
				expect(description, rule).not.toContain(phrase);
			}
		}
	});

	it.each(["card-both-sides", "completion-gate-reason"])(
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
