import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readBlockFixture } from "../../../grammar/__tests__/helpers/lesson-fixture.ts";
import { adaptGrammarPreviewBlocks } from "../grammar-adapter";
import type { AssessmentBlockData } from "../types";
import { PreviewAssessmentBlock } from "./AssessmentBlock";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function check(source: string, chosen: readonly string[], followed = false) {
	const lesson = readBlockFixture(source);
	expect(lesson.diagnostics).toEqual([]);
	const block = adaptGrammarPreviewBlocks(lesson.blocks)[0];
	render(
		<MantineProvider>
			<main id="main-content">
				<PreviewAssessmentBlock
					data={block.data as unknown as AssessmentBlockData}
					blockId={block.id}
				/>
				{followed && <section data-block-type="text">Next</section>}
			</main>
		</MantineProvider>,
	);
	const role = source.includes("[ ]") ? "checkbox" : "radio";
	for (const name of chosen) fireEvent.click(screen.getByRole(role, { name }));
	fireEvent.click(screen.getByRole("button", { name: "Check" }));
}

const several = (first: "[x]" | "[ ]", own = true) =>
	`${first} Red\n${own ? "feedback: Red own.\n" : ""}${first} Blue\n[ ] Green\nfeedback: Green own.\n[ ] Pink\nfeedback: Pink own.\n`;
const question = (options: string, parts = "", settings = "") =>
	`::: choice Pick${settings}\n${parts}${options}:::\n`;

describe("the button after Check in a question with several answers", () => {
	it.each([
		{
			name: "names each ticked option in page order with its mark and text",
			source: question(several("[x]")),
			chosen: ["Green", "Red"],
			button: "Try again",
			description: "Red Correct Red own. Green Incorrect Green own.",
		},
		{
			name: "keeps the texts of later options when the first has none",
			source: question(several("[x]", false)),
			chosen: ["Red", "Green"],
			button: "Try again",
			description: "Red Correct Green Incorrect Green own.",
		},
		{
			name: "ends with whole-question text",
			source: question(several("[x]"), "incorrect: Whole question.\n"),
			chosen: ["Red", "Green"],
			button: "Try again",
			description: "Red Correct Red own. Green Incorrect Green own. Whole question.",
		},
		{
			name: "names the only ticked option",
			source: question(several("[x]")),
			chosen: ["Red"],
			button: "Try again",
			description: "Red Correct Red own.",
		},
		{
			name: "describes Continue after a right answer",
			source: question(several("[x]")),
			chosen: ["Red", "Blue"],
			button: "Continue",
			description: "Red Correct Red own. Blue Correct",
		},
		{
			name: "describes Continue when no answer is right",
			source: question(several("[ ]", false)),
			chosen: ["Red", "Green", "Pink"],
			button: "Continue",
			description: "Green Green own. Pink Pink own.",
		},
		{
			name: "gives only whole-question text when no ticked option has a mark or text",
			source: question(several("[ ]", false), "feedback: General.\n"),
			chosen: ["Red", "Blue"],
			button: "Continue",
			description: "General.",
		},
		{
			name: "has no description when there is nothing to say",
			source: question(several("[ ]", false)),
			chosen: ["Red", "Blue"],
			button: "Continue",
			description: "",
		},
	])("$name", ({ source, chosen, button, description }) => {
		check(source, chosen, true);
		const action = screen.getByRole("button", { name: button });
		expect(action).toHaveFocus();
		expect(action).toHaveAccessibleDescription(description);
	});
});

it.each([
	["Try again", "( ) Red\nfeedback: Red own.\n(x) Blue\n", "Incorrect Red own."],
	["Continue", "(x) Red\nfeedback: Red own.\n( ) Blue\n", "Correct Red own."],
	["Continue", "( ) Red\nfeedback: Red own.\n( ) Blue\n", "Red own."],
])(
	"describes %s without the option's name when only one answer is allowed",
	(button, options, description) => {
		check(question(options), ["Red"], true);
		expect(screen.getByRole("button", { name: button })).toHaveFocus();
		expect(screen.getByRole("button", { name: button })).toHaveAccessibleDescription(description);
	},
);

const one = "( ) Red\nfeedback: Red own.\n( ) Blue\n";
it.each([
	["", several("[ ]", false), ["Red", "Green"], "Green own."],
	["", several("[x]"), ["Red", "Green"], "Red own."],
	["feedback: General.\n", several("[ ]", false), ["Red", "Blue"], "General."],
	["incorrect: Whole.\n", several("[x]"), ["Red", "Green"], "Whole."],
	["", several("[ ]", false), ["Red", "Blue"], "1 of 1 attempts used"],
	["", one, ["Red"], "Red own."],
	["", one.replace("( )", "(x)"), ["Red"], "Red own."],
	["feedback: General.\n", one, ["Blue"], "General."],
	["", one, ["Blue"], "1 of 1 attempts used"],
])("without a button, focus lands on text: %j %j %j", (parts, options, chosen, text) => {
	check(question(options, parts, /x[\])]/.test(options) ? " {attempts=1}" : ""), chosen);
	const focused = document.activeElement as HTMLElement;
	expect(focused.textContent?.trim()).toBe(text);
	expect(focused).toHaveAttribute("tabindex", "-1");
	const attempts = screen.queryByText("1 of 1 attempts used");
	if (attempts && attempts !== focused) {
		expect(attempts).toBeVisible();
		expect(focused.compareDocumentPosition(attempts)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
	}
	expect(attempts !== null).toBe(parts === "");
});

it.each([
	["one answer", one, ["Red"], "Red own."],
	["several answers", several("[ ]", false), ["Red", "Green"], "Green own."],
])(
	"keeps focus on the feedback when the LMS then ends the session: %s",
	(_name, options, chosen, text) => {
		let saveResult: object = { status: "saved", destination: "lms" };
		vi.stubGlobal("__praxityBlockState", {
			get: () => undefined,
			set: () => {},
			getSaveResult: () => ({ ...saveResult }),
		});
		check(question(options), chosen);
		expect(document.activeElement?.textContent?.trim()).toBe(text);
		saveResult = { status: "not-saved", code: "commit-refused" };
		act(() => {
			window.dispatchEvent(new Event("praxity:scorm-session-ended"));
		});
		expect(screen.getByText(/could not be saved/)).toBeVisible();
		expect(document.activeElement?.textContent?.trim()).toBe(text);
	},
);
