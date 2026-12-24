import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { readBlockFixture } from "../../../grammar/__tests__/helpers/lesson-fixture.ts";
import { adaptGrammarPreviewBlocks } from "../grammar-adapter";
import type { AssessmentBlockData } from "../types";
import { PreviewAssessmentBlock } from "./AssessmentBlock";

afterEach(cleanup);

function read(source: string, chosen: readonly string[]) {
	const lesson = readBlockFixture(source);
	expect(lesson.diagnostics).toEqual([]);
	const block = adaptGrammarPreviewBlocks(lesson.blocks)[0];
	const { container } = render(
		<MantineProvider>
			<PreviewAssessmentBlock
				data={block.data as unknown as AssessmentBlockData}
				blockId={block.id}
			/>
		</MantineProvider>,
	);
	const role = source.includes("[x]") ? "checkbox" : "radio";
	for (const name of chosen) fireEvent.click(screen.getByRole(role, { name }));
	fireEvent.click(screen.getByRole("button", { name: "Check" }));
	for (const described of container.querySelectorAll("[aria-describedby]"))
		for (const id of described.getAttribute("aria-describedby")?.split(" ") ?? [])
			expect(document.getElementById(id)?.textContent?.trim()).toBeTruthy();
	const shown = [
		...container.querySelectorAll(".praxity-choice-feedback, [data-feedback-explanation]"),
	].map((element) => element.textContent);
	expect(container.textContent?.includes("Feedback:")).toBe(
		container.querySelector("[data-feedback-explanation]") !== null,
	);
	cleanup();
	return shown;
}

const own = (text: string | false) => (text ? `feedback: ${text}\n` : "");
const single = (yes: boolean, no: boolean) =>
	`(x) Yes\n${own(yes && "Yes own.")}( ) No\n${own(no && "No own.")}( ) Maybe\n`;
const several = (red: boolean, green: boolean) =>
	`[x] Red\n${own(red && "Red own.")}[x] Blue\n[ ] Green\n${own(green && "Green own.")}[ ] Pink\n`;
const either = [true, false];

const G = "General.";
const R = "Result.";
const rows = [
	{
		name: "a right answer with its own feedback",
		chosen: ["Yes"],
		result: "correct",
		options: either.map((no) => single(true, no)),
		cells: [["Yes own."], ["Yes own."], ["Yes own.", R], ["Yes own."]],
	},
	{
		name: "a right answer without its own feedback",
		chosen: ["Yes"],
		result: "correct",
		options: either.map((no) => single(false, no)),
		cells: [[], [G], [R], []],
	},
	{
		name: "a wrong answer with its own feedback",
		chosen: ["No"],
		result: "incorrect",
		options: either.map((yes) => single(yes, true)),
		cells: [["No own."], ["No own."], ["No own.", R], ["No own."]],
	},
	{
		name: "a wrong answer without its own feedback",
		chosen: ["Maybe"],
		result: "incorrect",
		options: either.flatMap((yes) => either.map((no) => single(yes, no))),
		cells: [[], [G], [R], []],
	},
	{
		name: "I don't know",
		chosen: ["I don't know"],
		result: "incorrect",
		options: either.flatMap((yes) => either.map((no) => single(yes, no))),
		cells: [[], [G], [R], []],
	},
	{
		name: "every right answer of several, one with its own feedback",
		chosen: ["Red", "Blue"],
		result: "correct",
		options: either.map((green) => several(true, green)),
		cells: [["Red own."], ["Red own."], ["Red own.", R], ["Red own."]],
	},
	{
		name: "partly right, with feedback on a chosen right and a chosen wrong answer",
		chosen: ["Red", "Green"],
		result: "incorrect",
		options: [several(true, true)],
		cells: [
			["Red own.", "Green own."],
			["Red own.", "Green own."],
			["Red own.", "Green own.", R],
			["Red own.", "Green own."],
		],
	},
	{
		name: "partly right, with feedback only on a chosen right answer",
		chosen: ["Red", "Pink"],
		result: "incorrect",
		options: either.map((green) => several(true, green)),
		cells: [["Red own."], ["Red own.", G], ["Red own.", R], ["Red own."]],
	},
	{
		name: "some right answers only, with feedback on one",
		chosen: ["Red"],
		result: "incorrect",
		options: either.map((green) => several(true, green)),
		cells: [["Red own."], ["Red own.", G], ["Red own.", R], ["Red own."]],
	},
	{
		name: "partly right, without feedback on any chosen answer",
		chosen: ["Blue", "Pink"],
		result: "incorrect",
		options: either.flatMap((red) => either.map((green) => several(red, green))),
		cells: [[], [G], [R], []],
	},
] as const;

const columns = [
	{ name: "no whole-question feedback", parts: () => ["", "feedback:\n"] },
	{ name: "feedback: only", parts: () => [`feedback: ${G}\n`] },
	{
		name: "feedback for the result",
		parts: (result: string) => [`${result}: ${R}\n`, `feedback: ${G}\n${result}: ${R}\n`],
	},
	{
		name: "empty feedback for the result",
		parts: (result: string) => [`${result}:\n`, `feedback: ${G}\n${result}:\n`],
	},
];

describe.each(rows)("feedback for $name", ({ chosen, result, options, cells }) => {
	const other = result === "correct" ? "incorrect" : "correct";
	it.each(columns.map((column, index) => ({ ...column, cell: cells[index] })))(
		"with $name reads $cell",
		({ parts, cell }) => {
			for (const part of parts(result))
				for (const unrelated of ["", `${other}: Other result.\n`, `${other}:\n`])
					for (const option of options) {
						const settings = option.includes("[x]") ? "" : " {dontKnow=true}";
						const source = `::: choice Safe?${settings}\n${part}${unrelated}${option}:::\n`;
						expect(read(source, chosen), source).toEqual(cell);
					}
		},
	);
});

const poll = "( ) Tea\nfeedback: Tea own.\n( ) Coffee\nfeedback: Coffee own.\n( ) Water\n";
it.each([
	["", "Tea", ["Tea own."]],
	["", "Coffee", ["Coffee own."]],
	["", "Water", []],
	[`feedback: ${G}\n`, "Coffee", ["Coffee own."]],
	[`feedback: ${G}\n`, "Water", [G]],
	[`correct: ${R}\n`, "Coffee", ["Coffee own.", R]],
	[`incorrect: ${R}\n`, "Water", [R]],
	["incorrect:\n", "Coffee", ["Coffee own."]],
] as const)("in a question with no right answer, %j and %s reads %j", (parts, chosen, expected) => {
	expect(read(`::: choice Which drink?\n${parts}${poll}:::\n`, [chosen])).toEqual(expected);
});

it("shows whole-question text once when the chosen answer repeats it", () => {
	const source = `::: choice Safe?\nincorrect: No own.\n${single(true, true)}:::\n`;
	expect(read(source, ["No"])).toEqual(["No own."]);
	expect(read(source, ["Maybe"])).toEqual(["No own."]);
});
