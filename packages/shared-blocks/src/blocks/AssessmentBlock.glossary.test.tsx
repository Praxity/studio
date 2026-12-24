import { MantineProvider } from "@mantine/core";
import { lessonDisplayBlocks } from "@praxity/grammar";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { readBlockFixture } from "../../../grammar/__tests__/helpers/lesson-fixture.ts";
import { adaptGrammarPreviewBlocks } from "../grammar-adapter";
import { prepareInlineBlocks } from "../inline-markdown";
import type { AssessmentBlockData } from "../types";
import { PreviewAssessmentBlock } from "./AssessmentBlock";

afterEach(cleanup);

const glossary = new Map([["PPE", "Protective gear"]]);
function question(source: string, patch: Partial<AssessmentBlockData> = {}) {
	const read = readBlockFixture(`# Page {hideTitle}\n\n${source}`);
	const block = prepareInlineBlocks(
		adaptGrammarPreviewBlocks(lessonDisplayBlocks(read, glossary)),
	).find(({ type }) => type === "assessment");
	if (!block) throw new Error("Expected a question");
	return render(
		<MantineProvider>
			<PreviewAssessmentBlock
				blockId="q"
				data={{ ...(block.data as unknown as AssessmentBlockData), ...patch }}
			/>
		</MantineProvider>,
	).container;
}
const definitions = (container: Element) =>
	[...container.querySelectorAll("[data-tooltip-content]")].map((term) => [
		term.textContent,
		term.getAttribute("data-tooltip-content"),
	]);

it.each([
	["matrix", "1. Low\n2. High\n- Check [PPE]{}\n", "Check PPE: Low"],
	["categorize", ":: Safe\n- Check [PPE]{}\n:: Unsafe\n- Run\n", "Check PPE"],
	["matrix", "1. Low\n2. High\n- Check [PPE]{Protective gear}\n", "Check PPE: Low"],
	["categorize", ":: Safe\n- Check [PPE]{Protective gear}\n:: Unsafe\n- Run\n", "Check PPE"],
])("shows a definition as a term in a %s row", (type, body, name) => {
	const container = question(`::: ${type} Rate\n${body}:::\n`);
	expect(definitions(container)).toEqual([["PPE (Protective gear)", "Protective gear"]]);
	expect(container.textContent).not.toContain("<span");
	const radio = screen.getAllByRole("radio", { name: new RegExp(name) })[0];
	expect(radio.getAttribute("aria-label")).not.toMatch(/[<[]/);
});

it("writes the definition into a match answer and keeps its saved value", () => {
	const container = question("::: match Pair\n- [PPE]{} -> Uses [PPE]{}\n- Tools -> Hands\n:::\n");
	expect(definitions(container)).toEqual([["PPE (Protective gear)", "Protective gear"]]);
	const select = screen.getAllByRole("combobox")[0];
	fireEvent.click(select);
	fireEvent.click(screen.getAllByRole("option", { name: "Uses PPE (Protective gear)" })[0]);
	expect(container.querySelector(".praxity-matching-value")?.textContent).toBe(
		"Uses PPE (Protective gear)",
	);
});

it("reveals a correct option with its definition", () => {
	const container = question(
		"::: choice Which one? {scored}\n(x) Use [PPE]{}\n( ) Nothing\n:::\n",
		{
			feedbackMode: "reveal",
		},
	);
	fireEvent.click(screen.getByRole("radio", { name: "Nothing" }));
	fireEvent.click(screen.getByRole("button", { name: "Submit" }));
	expect(container.querySelector("[data-assessment-correct-answers] li")?.textContent).toBe(
		"Use PPE (Protective gear)",
	);
	expect(container.textContent).not.toContain("[PPE]");
});

it.each([
	[
		"match",
		"- Hat [PPE]{} -> Uses [PPE]{}\n- Tools -> Hands\n",
		"Hat PPE (Protective gear): Uses PPE (Protective gear)",
	],
	["order", "1. Wear [PPE]{}\n2. Start\n3. Stop\n", "Wear PPE (Protective gear)"],
	[
		"categorize",
		":: Safe\n- Clean [PPE]{}\n:: Unsafe\n- Run\n",
		"Clean PPE (Protective gear): Safe",
	],
])("reveals a %s answer with its definition", (type, body, answer) => {
	const container = question(`::: ${type} Answer {scored}\n${body}:::\n`, {
		feedbackMode: "reveal",
	});
	if (type === "match")
		for (const [index, select] of screen.getAllByRole("combobox").entries()) {
			fireEvent.click(select);
			fireEvent.click(
				screen.getAllByRole("option", { name: index ? /^Uses/ : "Hands" }).at(-1) as HTMLElement,
			);
		}
	if (type === "categorize")
		for (const radio of screen.getAllByRole("radio", { name: /Unsafe|Run: Safe/ }))
			fireEvent.click(radio);
	for (let move = 0; type === "order" && move < 2; move++)
		fireEvent.click(screen.getAllByRole("button", { name: /^Move .* down$/ })[0]);
	fireEvent.click(screen.getByRole("button", { name: "Submit" }));
	const revealed = container.querySelector("[data-assessment-correct-answers]");
	expect(revealed?.textContent).toContain(answer);
	expect(revealed?.querySelector("button, [role=button], [tabindex]")).toBeNull();
});
