import { narrationScriptText } from "@praxity/shared-blocks/narration";
import { describe, expect, it } from "vitest";
import {
	buildNarrationVtt,
	expandPronunciation,
	NARRATION_METADATA_VERSION,
	SONIOX_MODEL,
} from "../narration";

const spoken = (script: string, lexemes: Parameters<typeof expandPronunciation>[1] = []) =>
	expandPronunciation(script, lexemes, "en").synthesisText;

describe("full stops in the text sent to the voice", () => {
	it.each([
		["a heading on its own", "Before you start", "Before you start."],
		[
			"a heading before its text",
			"Assertive [pause]\n\nYou say it.",
			"Assertive. [pause]\n\nYou say it.",
		],
		["a Markdown heading", "## Assertive\n\nYou say it.", "Assertive.\n\nYou say it."],
		["a closing quotation mark", "The word “no”", "The word “no”."],
		["a percentage", "Save 50%", "Save 50%."],
	])("adds one after %s", (_name, script, expected) => {
		expect(spoken(script)).toBe(expected);
	});

	it("applies a pronunciation whose language is written in another case", () => {
		const lexemes = [{ grapheme: "SST", alias: "santé", lang: "fr-ca" }];
		expect(expandPronunciation("SST", lexemes, "fr-CA").synthesisText).toBe("santé.");
		expect(expandPronunciation("SST", lexemes, "en").synthesisText).toBe("SST.");
	});

	it.each([
		"Ready?",
		"Stop!",
		"Wait…",
		"Three steps:",
		"She said “Go.”",
		"(See page 2.)",
		"準備はいいですか？",
		"はじめに。",
		"Ready? [pause]\n\nGo.",
	])("leaves %s as written", (script) => {
		expect(spoken(script)).toBe(script);
	});

	it("leaves list items and paragraphs before the end as written", () => {
		expect(spoken("Bring\n\n- a pen\n- paper")).toBe("Bring\n\na pen\n\npaper.");
	});

	it("follows a pronunciation that ends the heading", () => {
		expect(spoken("Use DESC", [{ grapheme: "DESC", alias: "D, E, S, C", lang: "en" }])).toBe(
			"Use D, E, S, C.",
		);
	});

	it("keeps the script and captions without the added full stop", () => {
		const script = "## Assertive\n\nYou say it";
		expect(narrationScriptText(script)).toBe("Assertive\n\nYou say it");
		const expanded = expandPronunciation(script, [], "en");
		const characters = [...expanded.synthesisText];
		const { vtt } = buildNarrationVtt(
			expanded,
			characters,
			characters.map((_, index) => index),
			characters.map((_, index) => index + 1),
			{
				provider: "soniox",
				model: SONIOX_MODEL,
				language: "en",
				voice: "Maya",
				speed: 1,
				scriptHash: "a".repeat(64),
				lexiconHash: "b".repeat(64),
				recipeHash: "c".repeat(64),
				version: NARRATION_METADATA_VERSION,
			},
		);
		expect(vtt).toContain("1\n00:00:00.000 --> 00:00:10.000\nAssertive\n\n");
		expect(vtt).toContain("2\n00:00:12.000 --> 00:00:23.000\nYou say it\n");
	});
});
