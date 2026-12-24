import { describe, expect, it } from "vitest";
import { assessmentAnswerText } from "./assessment-response";
import { getStrings } from "./i18n/strings";
import type { AssessmentBlockData } from "./types";

type Response = NonNullable<AssessmentBlockData["response"]>;

const en = getStrings("en");
const fr = getStrings("fr");
const order = (labels: string[]): Response => ({
	type: "sequence",
	inputMethod: "drag",
	items: labels.map((label, index) => ({ id: `s${index}`, label, correctPosition: index })),
});
const ids = (count: number) => Array.from({ length: count }, (_, index) => `s${index}`);
const spots = (labels: string[]): Response => ({
	type: "hotspot",
	image: "/assets/room.png",
	mode: "select",
	selectionMode: "multiple",
	hotspots: labels.map((label, index) => ({
		id: `s${index}`,
		shape: "ellipse",
		coords: [10, 10, 6],
		label,
	})),
});

describe("the words an LMS receives for an answer", () => {
	it("pairs each prompt with its match in authored order, in English and French", () => {
		const response: Response = {
			type: "matching",
			inputMethod: "dropdown",
			pairs: [
				{ id: "a", prompt: "Ice", correctMatch: "Solid" },
				{ id: "b", prompt: "R&amp;D <strong>team</strong>", correctMatch: "A &lt; B" },
				{ id: "c", prompt: "Steam", correctMatch: "Gas" },
			],
			distractors: ["Plasma"],
		};
		const answer = { c: "Plasma", b: "A &lt; B", a: "Gas" };
		expect(assessmentAnswerText(response, answer, en)).toBe(
			"Ice: Gas | R&D team: A < B | Steam: Plasma",
		);
		expect(assessmentAnswerText(response, answer, fr)).toBe(
			"Ice : Gas | R&D team : A < B | Steam : Plasma",
		);
		expect(assessmentAnswerText(response, { b: "Solid" }, en)).toBe("R&D team: Solid");
	});

	it("names the category of each sorted item", () => {
		const response: Response = {
			type: "categorize",
			categories: [
				{ id: "fruit", name: "Fruit", items: ["Apple, red", "Pear (green)"] },
				{ id: "veg", name: "Vegetable", items: ["Leek"] },
			],
		};
		expect(
			assessmentAnswerText(
				response,
				{ '["Leek",0]': "fruit", '["Apple, red",0]': "veg", '["Pear (green)",0]': "fruit" },
				en,
			),
		).toBe("Apple, red: Vegetable | Pear (green): Fruit | Leek: Fruit");
	});

	it("names the points chosen for each rated statement", () => {
		const response: Response = {
			type: "matrix",
			statements: [
				{ id: "safe", text: "I feel safe" },
				{ id: "heard", text: "I feel heard" },
				{ id: "ready", text: "I feel ready" },
			],
			scalePoints: [
				{ value: 1, label: "Never" },
				{ value: 2, label: "Often" },
				{ value: 3, label: "Always" },
			],
		};
		expect(assessmentAnswerText(response, { ready: [3, 2], safe: [1], heard: [] }, en)).toBe(
			"I feel safe: Never | I feel ready: Often, Always",
		);
	});

	it("numbers steps by the learner's order and blanks by their place", () => {
		expect(assessmentAnswerText(order(["Wash", "Rinse", "Dry"]), ["s2", "s0", "s1"], en)).toBe(
			"1. Dry | 2. Wash | 3. Rinse",
		);
		expect(
			assessmentAnswerText(
				{
					type: "fillBlank",
					blanks: [
						{ id: "a", answer: "Paris" },
						{ id: "b", answer: "Rome" },
						{ id: "c", answer: "Oslo" },
					],
				},
				{ c: "<b>", a: " New   York ", b: "" },
				en,
			),
		).toBe("1. New York | 3. <b>");
	});

	it("lists the chosen spots and keeps A-B apart from A_B", () => {
		expect(assessmentAnswerText(spots(["A-B", "A_B", "C"]), ["s1", "s0"], en)).toBe("A-B | A_B");
	});

	it("keeps the position of a repeated label when it shortens the label", () => {
		const long = "Close the isolation valve and hang your tag on the handle";
		const labels = [long, "Test the pressure at the outlet of the main supply line", long];
		const text = assessmentAnswerText(order(labels), ids(3), en, 100);
		expect(text.length).toBeLessThanOrEqual(100);
		expect(text).toMatch(/^1\. Close[^|]*… \(1\) \| 2\. Test[^|]*… \| 3\. Close[^|]*… \(3\)$/);
	});

	it("names a match that has no text by its position", () => {
		const response: Response = {
			type: "matching",
			inputMethod: "dropdown",
			pairs: [
				{ id: "a", prompt: "Ice", correctMatch: "Solid" },
				{ id: "b", prompt: "Steam", correctMatch: "<svg></svg>" },
			],
		};
		expect(assessmentAnswerText(response, { a: "Solid", b: "<svg></svg>" }, en)).toBe(
			"Ice: Solid | Steam: 2",
		);
	});

	it("adds the authored position to a repeated label and replaces an empty one", () => {
		expect(
			assessmentAnswerText(spots(["Door", "Window", "Door", ""]), ["s0", "s2", "s3"], en),
		).toBe("Door (1) | Door (3) | Hotspot 4");
		expect(assessmentAnswerText(order(["", "Dry"]), ["s1", "s0"], fr)).toBe("1. Dry | 2. 1");
	});

	it.each([36, 37])("keeps all %i entries when there is no limit", (count) => {
		const text = assessmentAnswerText(
			order(ids(count).map((id) => `Step ${id}`)),
			ids(count),
			en,
			3900,
		);
		expect(text.split(" | ")).toHaveLength(count);
		expect(text.endsWith(`${count}. Step s${count - 1}`)).toBe(true);
	});

	it("shortens every label equally before it drops an entry", () => {
		const labels = Array.from({ length: 6 }, (_, index) => `${index} ${"long words ".repeat(9)}`);
		const text = assessmentAnswerText(order(labels), ids(6), en, 250);
		expect(text.length).toBeLessThanOrEqual(250);
		expect(text.length).toBeGreaterThan(200);
		const entries = text.split(" | ");
		expect(entries).toHaveLength(6);
		expect(entries.every((entry) => entry.endsWith("…"))).toBe(true);
	});

	it.each([36, 37])("cuts %i long entries at the end of a SCORM 1.2 answer", (count) => {
		const text = assessmentAnswerText(
			order(ids(count).map((id) => `Check the pressure valve ${id}`)),
			ids(count),
			en,
			250,
		);
		expect(text.length).toBeLessThanOrEqual(250);
		expect(text.startsWith("1. Check")).toBe(true);
		expect(text.endsWith("…")).toBe(true);
	});

	it.each([
		["an emoji", "😀"],
		["a combining accent", "e\u0301"],
		["a joined emoji", "👩\u200d🚒"],
		["a skin tone", "👍🏽"],
		["a flag", "🇨🇦"],
	])("never cuts through %s", (_, character) => {
		for (let limit = 20; limit < 40; limit++) {
			const text = assessmentAnswerText(spots([character.repeat(40)]), ["s0"], en, limit);
			expect(text.length).toBeLessThanOrEqual(limit);
			expect(text).toBe(`${character.repeat(Math.floor((text.length - 1) / character.length))}…`);
		}
	});
});
