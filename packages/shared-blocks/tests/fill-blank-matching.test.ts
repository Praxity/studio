import { describe, expect, it } from "vitest";
import { isFillBlankAnswerCorrect } from "../src/blocks/AssessmentBlock";

describe("fill-blank answer matching", () => {
	it.each([
		[" COLOR ", "colour", ["color"], true],
		["colourful", "colour", [], false],
		["colour", "color", ["~col*r"], true],
		["colr", "color", ["~col*r"], true],
		["cold", "color", ["~col?r"], false],
		["color", "other", ["~col?r"], true],
		["xcolor", "other", ["~col?r"], false],
		["a.b", "other", ["~a.b"], true],
		["axb", "other", ["~a.b"], false],
		["a*b", "a*b", [], true],
		["axxb", "a*b", [], false],
		["", "other", ["~*"], false],
		["cafe\u0301", "café", [], true],
		["safety   permit", "safety permit", [], true],
		["l'employeur", "l\u2019employeur", [], true],
		["don\u2019t", "don't", [], true],
		["\u2018yes\u2019", "'yes'", [], true],
		['"yes"', "\u201cyes\u201d", [], true],
		["\u201cyes\u201d", "other", ['"yes"'], true],
		["l\u2019employeur", "other", ["~l'*"], true],
		["lemployeur", "l\u2019employeur", [], false],
	])("matches %s against %s and %j", (value, answer, alternatives, correct) => {
		expect(isFillBlankAnswerCorrect(value, { id: "blank", answer, alternatives })).toBe(correct);
	});

	it.each(["dropdown", "word-bank"] as const)("compares %s choices exactly", (style) => {
		const blank = { id: "blank", answer: "l\u2019eau", alternatives: [] };
		expect(isFillBlankAnswerCorrect("l'eau", blank, style)).toBe(false);
		expect(isFillBlankAnswerCorrect("l\u2019eau", blank, style)).toBe(true);
	});
});
