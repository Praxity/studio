import { MantineProvider } from "@mantine/core";
import { lessonDisplayBlocks } from "@praxity/grammar";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { readBlockFixture } from "../../../grammar/__tests__/helpers/lesson-fixture.ts";
import { adaptGrammarPreviewBlocks } from "../grammar-adapter";
import { prepareInlineBlocks } from "../inline-markdown";
import { sanitizeHtml } from "../sanitize";
import type { AssessmentBlockData } from "../types";
import { PreviewAssessmentBlock } from "./AssessmentBlock";

afterEach(cleanup);

const glossary = new Map([["PPE", "The <a> element uses *stars*"]]);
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

it.each([
	["choice", "(x) Use [PPE]{}\n( ) Use <em>all</em> [PPE]{}\n"],
	["match", "- Hat [PPE]{} -> Uses [PPE]{}\n- Tools -> Hands\n"],
	["order", "1. Wear [PPE]{}\n2. Start\n"],
	["categorize", ":: Safe [PPE]{}\n- Clean [PPE]{}\n:: Unsafe\n- Run\n"],
	["matrix", "1. Low [PPE]{}\n2. High\n- Check [PPE]{}\n"],
	["fill-blank", "Wear [PPE]{} in the {lab}.\n"],
])("defines the term in the stem of a %s question and only names it below", (type, body) => {
	const container = question(`::: ${type} Pick [PPE]{}\n${body}:::\n`);
	const terms = [...container.querySelectorAll("[data-tooltip-content]")];
	expect(terms.map((term) => term.getAttribute("data-tooltip-content"))).toEqual([
		"The <a> element uses *stars*",
	]);
	expect(terms[0].parentElement?.textContent).toMatch(/^Pick PPE \(The .*uses \*stars\*\)$/);
	terms[0].remove();
	expect(container.textContent).toContain("PPE");
	expect(container.innerHTML).not.toMatch(/\[PPE\]|stars/);
});

it.each([
	["choice", "(x) Use <em>all</em> [PPE]{}\n( ) Nothing\n", "Use all PPE"],
	["match", "- Hat [PPE]{} -> Uses [PPE]{}\n- Tools -> Hands\n", "Hat PPE: Uses PPE"],
	["order", "1. Wear [PPE]{}\n2. Start\n3. Stop\n", "Wear PPE"],
	["categorize", ":: Safe\n- Clean [PPE]{}\n:: Unsafe\n- Run\n", "Clean PPE: Safe"],
])("reveals a %s answer with only the term", (type, body, answer) => {
	const container = question(`::: ${type} Answer {scored}\n${body}:::\n`, {
		feedbackMode: "reveal",
	});
	if (type === "choice") fireEvent.click(screen.getByRole("radio", { name: "Nothing" }));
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
	if (type === "order")
		fireEvent.click(screen.getAllByRole("button", { name: /^Move .* down$/ })[0]);
	for (let move = 0; type === "order" && move < 2; move++) {
		const down = screen.queryByRole("button", { name: "Move Wear PPE down" });
		if (down) fireEvent.click(down);
	}
	fireEvent.click(screen.getByRole("button", { name: "Submit" }));
	const revealed = container.querySelector("[data-assessment-correct-answers]");
	expect(revealed?.textContent).toContain(answer);
	expect(revealed?.innerHTML).not.toMatch(/\[PPE\]|stars/);
});

it.each([
	["order", "1. Wear\n2. Start\n"],
	["match", "- Hat -> Head\n- Boot -> Foot\n"],
])("names a %s question without the definition", (type, body) => {
	const content = sanitizeHtml(
		'<p>Why wear (<span class="inline-tooltip-trigger" data-tooltip-content="Gear">PPE</span>)?</p>',
	);
	question(`::: ${type} Stem\n${body}:::\n`, {
		stem: [{ id: "stem", type: "text", data: { content } }],
	});
	expect(screen.getByRole("group", { name: "Why wear (PPE)?" })).toBeInTheDocument();
});
