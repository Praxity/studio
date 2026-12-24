import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readBlockFixture } from "../../grammar/__tests__/helpers/lesson-fixture.ts";
import { PreviewAssessmentBlock } from "../src/blocks/AssessmentBlock";
import { adaptGrammarPreviewBlocks } from "../src/grammar-adapter";
import { LocaleContext } from "../src/i18n/locale-context";
import { getStrings } from "../src/i18n/strings";
import type { AssessmentBlockData, PraxityBlock } from "../src/types";
import { initAssessmentGroups } from "../src/viewer/assessment-group-runtime";

const requiredMessage = "Answer all required questions before submitting.";
const missingMessage = (...names: string[]) =>
	`${requiredMessage} Not answered: ${names.join("; ")}`;

beforeEach(() => {
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
	cleanup();
	delete window.__praxityBlockState;
	document.documentElement.lang = "en";
});

function installState(initial: Record<string, unknown> = {}) {
	const values = new Map(Object.entries(initial));
	window.__praxityBlockState = {
		get: (id) => values.get(id) as never,
		set: (id, value) => values.set(id, value),
	};
	return values;
}

const parse = (source: string) =>
	adaptGrammarPreviewBlocks(readBlockFixture(source).blocks) as PraxityBlock[];

function Page({ blocks, locale = "en" }: { blocks: PraxityBlock[]; locale?: string }) {
	const root = useRef<HTMLDivElement>(null);
	useEffect(
		() =>
			root.current
				? initAssessmentGroups({ blocks, root: root.current, labels: getStrings(locale) })
				: undefined,
		[blocks, locale],
	);
	return (
		<MantineProvider env="test">
			<LocaleContext.Provider value={locale}>
				<div ref={root}>
					{blocks
						.filter((block) => block.type === "assessmentGroup")
						.map((block) => (
							<div data-assessment-group-header={block.id} key={block.id}>
								<p data-assessment-group-progress />
							</div>
						))}
					{blocks
						.filter((block) => block.type === "assessment")
						.map((block) => (
							<div className="praxity-block" data-block-id={block.id} key={block.id}>
								<PreviewAssessmentBlock
									data={block.data as unknown as AssessmentBlockData}
									blockId={block.id}
								/>
							</div>
						))}
				</div>
			</LocaleContext.Provider>
		</MantineProvider>
	);
}

const choice = (name: string, settings = "") => `::: choice ${name} {${settings}}
(x) ${name} right
( ) ${name} wrong
:::
`;
const group = (settings: string, ...members: string[]) =>
	parse(`::: group Check {${settings}}
${members.join("\n")}:::
`);
const member = (id: string) =>
	document.querySelector<HTMLElement>(
		`[data-block-id="${id}"][data-assessment-display]`,
	) as HTMLElement;
const memberIds = (blocks: PraxityBlock[]) =>
	blocks.filter(({ type }) => type === "assessment").map(({ id }) => id);
const submitHint = () =>
	document.querySelector<HTMLElement>(
		".praxity-assessment-actions [aria-live=polite]",
	) as HTMLElement;
const radio = (name: string) => screen.getByRole("radio", { name });
const submitGroup = async (name: string) => {
	fireEvent.click(await screen.findByRole("button", { name }));
	await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
};

describe("a question whose answer was cleared", () => {
	const clearable = [
		[
			"multiple choice",
			`::: choice Pick {scored multiple}
[x] Alpha
[x] Beta
[ ] Gamma
:::
`,
			() => fireEvent.click(screen.getByRole("checkbox", { name: "Alpha" })),
			() => fireEvent.click(screen.getByRole("checkbox", { name: "Alpha" })),
		],
		[
			"hotspot",
			`::: hotspot Pick {scored}
![Controls](/assets/controls.png)
- Valve {x=30 y=40 correct}
- Gauge {x=60 y=50}
:::
`,
			() => fireEvent.click(screen.getByRole("button", { name: "Valve" })),
			() => fireEvent.click(screen.getByRole("button", { name: "Valve" })),
		],
	] as const;

	it.each(clearable)("does not use an attempt for %s", (_name, source, answer, clear) => {
		const values = installState();
		const [block] = parse(source);
		render(<Page blocks={[block]} />);
		answer();
		expect(screen.getByRole("button", { name: "Submit" })).toBeEnabled();
		const hint = submitHint();
		expect(hint).toBeEmptyDOMElement();
		clear();
		expect(submitHint()).toBe(hint);
		const submit = screen.getByRole("button", { name: "Submit" });
		expect(submit).toBeDisabled();
		expect(submit).toHaveAccessibleDescription("Enter a response before submitting");
		expect(submitHint()).toHaveTextContent("Enter a response before submitting");
		expect(submitHint()).not.toHaveClass("praxity-sr-only");
		fireEvent.click(submit);
		expect(member(block.id)).not.toHaveAttribute("data-result");
		expect(values.get(block.id)).toMatchObject({ attemptCount: 0, checked: false });
		answer();
		expect(screen.getByRole("button", { name: "Submit" })).toBeEnabled();
		expect(submitHint()).toBeEmptyDOMElement();
	});

	it.each([
		[
			"matching",
			{ type: "matching", pairs: [{ id: "a", prompt: "Prompt", correctMatch: "Answer" }] },
			async () => {
				fireEvent.click(screen.getByRole("combobox"));
				fireEvent.click(await screen.findByRole("option", { name: "Answer" }));
			},
			async () => {
				fireEvent.click(screen.getByRole("combobox"));
				fireEvent.click(await screen.findByRole("option", { name: "Answer" }));
			},
		],
		[
			"fillBlank",
			{ type: "fillBlank", template: "Say {Answer}", blanks: [{ id: "a", answer: "Answer" }] },
			() => fireEvent.change(screen.getByRole("textbox"), { target: { value: "Answer" } }),
			() => fireEvent.change(screen.getByRole("textbox"), { target: { value: " " } }),
		],
		[
			"matrix",
			{
				type: "matrix",
				selectionMode: "multiple",
				statements: [{ id: "a", text: "Statement" }],
				scalePoints: [{ value: 1, label: "Answer" }],
			},
			() => fireEvent.click(screen.getByRole("checkbox")),
			() => fireEvent.click(screen.getByRole("checkbox")),
		],
	])("does not use an attempt for %s", async (assessmentType, response, answer, clear) => {
		const blocks = [
			{
				id: "q",
				type: "assessment",
				data: { assessmentType, response, stem: [], feedback: {}, gradingMode: "none" },
			},
		] as unknown as PraxityBlock[];
		render(<Page blocks={blocks} />);
		await answer();
		expect(screen.getByRole("button", { name: "Check" })).toBeEnabled();
		await clear();
		expect(screen.getByRole("button", { name: "Check" })).toBeDisabled();
	});

	it("still submits a partly answered fill-in-the-blank question", () => {
		const blocks = [
			{
				id: "q",
				type: "assessment",
				data: {
					assessmentType: "fillBlank",
					response: {
						type: "fillBlank",
						template: "{One} {Two}",
						blanks: [
							{ id: "a", answer: "One" },
							{ id: "b", answer: "Two" },
						],
					},
					stem: [],
					feedback: {},
					gradingMode: "none",
				},
			},
		] as unknown as PraxityBlock[];
		render(<Page blocks={blocks} />);
		fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "One" } });
		fireEvent.click(screen.getByRole("button", { name: "Check" }));
		expect(member("q")).toHaveAttribute("data-result", "incorrect");
	});

	it("shows no hint before the learner answers, or when they reopen a question they cleared", () => {
		const values = installState();
		const [block] = parse(clearable[1][1]);
		const first = render(<Page blocks={[block]} />);
		expect(submitHint()).toBeNull();
		clearable[1][2]();
		clearable[1][3]();
		expect(submitHint()).toHaveTextContent("Enter a response before submitting");
		const saved = values.get(block.id);
		first.unmount();
		render(<Page blocks={[block]} />);
		expect(submitHint()).toBeNull();
		expect(values.get(block.id)).toEqual(saved);
		clearable[1][2]();
		expect(screen.getByRole("button", { name: "Submit" })).toBeEnabled();
	});

	it("restores an empty answer submitted before empty answers were refused", () => {
		const [block] = parse(clearable[1][1]);
		const saved = {
			version: 1,
			kind: "assessment",
			assessmentType: "hotspot",
			attemptCount: 1,
			checked: true,
			correct: false,
			completed: true,
			interacted: true,
			answer: [],
		};
		const values = installState({ [block.id]: saved });
		render(<Page blocks={[block]} />);
		expect(member(block.id)).toHaveAttribute("data-result", "incorrect");
		expect(member(block.id)).toHaveAttribute("data-completed", "true");
		expect(values.get(block.id)).toEqual(saved);
	});
});

describe("a group submitted with an unanswered question", () => {
	it("explains a choose-one submission and keeps the other questions available", async () => {
		installState();
		const blocks = group(
			"mode=oneOf",
			choice("First", "scored dontKnow=false"),
			choice("Second", "scored dontKnow=false"),
		);
		render(<Page blocks={blocks} />);
		await submitGroup("Submit selected");
		expect(screen.getByRole("alert").textContent).toBe(missingMessage("First"));
		expect(radio("First right")).toHaveFocus();
		expect(radio("First right")).toHaveAccessibleDescription(requiredMessage);
		const second = within(screen.getByRole("group", { name: "Choose one" })).getByRole("radio", {
			name: /Second/,
		});
		expect(second).toBeEnabled();
		fireEvent.click(second);
		expect(screen.queryByRole("alert")).toBeNull();
		expect(document.querySelector("[aria-invalid]")).toBeNull();
		fireEvent.click(radio("Second right"));
		await submitGroup("Submit selected");
		expect(document.querySelector("[data-assessment-group-results]")).toHaveTextContent(
			"1 of 1 correct · Score: 100% - Passed",
		);
		expect(second).toBeDisabled();
	});

	it("moves focus to the first required question when none is answered", async () => {
		installState();
		render(
			<Page
				blocks={group(
					"mode=all",
					choice("First", "scored dontKnow=false"),
					choice("Second", "scored dontKnow=false"),
				)}
			/>,
		);
		await submitGroup("Submit all");
		expect(screen.getByRole("alert").textContent).toBe(
			missingMessage("Question 1: First", "Question 2: Second"),
		);
		expect(radio("First right")).toHaveFocus();
	});

	it("marks answered required questions and says one is missing without leaving their feedback", async () => {
		installState();
		const blocks = group(
			"mode=all",
			choice("First", "scored dontKnow=false"),
			choice("Second", "scored dontKnow=false"),
			choice("Third", "scored dontKnow=false"),
		);
		render(<Page blocks={blocks} />);
		const [first, second, third] = memberIds(blocks);
		fireEvent.click(radio("First right"));
		fireEvent.click(radio("Third right"));
		await submitGroup("Submit all");
		expect(member(first)).toHaveAttribute("data-result", "correct");
		expect(member(third)).toHaveAttribute("data-result", "correct");
		expect(member(second)).not.toHaveAttribute("data-result");
		expect(screen.getByRole("alert").textContent).toBe(missingMessage("Question 2: Second"));
		expect(member(third)).toContainElement(document.activeElement as HTMLElement);
		expect(radio("Second right")).toHaveAccessibleDescription(requiredMessage);
		expect(radio("Second right")).toHaveAttribute("aria-invalid", "true");
		fireEvent.click(radio("Second right"));
		await submitGroup("Submit all");
		expect(screen.queryByRole("alert")).toBeNull();
		expect(document.querySelector(".praxity-required-ring")).toBeNull();
		expect(document.querySelector("[data-assessment-group-results]")).toHaveTextContent(
			"3 of 3 correct · Score: 100% - Passed",
		);
	});

	const moveToNotesAfterSubmitting = async (name: string) => {
		const submit = await screen.findByRole("button", { name });
		submit.focus();
		fireEvent.click(submit);
		const notes = screen.getByRole("textbox", { name: "Notes" });
		notes.focus();
		await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
		return notes;
	};
	const notesField = <input aria-label="Notes" />;

	it.each([
		["oneOf", "Submit selected"],
		["all", "Submit all"],
	])(
		"leaves focus where the learner moved it after submitting a mode=%s group",
		async (mode, button) => {
			installState();
			render(
				<>
					<Page
						blocks={group(
							`mode=${mode}`,
							choice("First", "scored dontKnow=false"),
							choice("Second", "scored dontKnow=false"),
						)}
					/>
					{notesField}
				</>,
			);
			expect(await moveToNotesAfterSubmitting(button)).toHaveFocus();
			expect(screen.getByRole("alert")).toHaveTextContent(requiredMessage);
			expect(radio("First right")).toHaveAccessibleDescription(requiredMessage);
		},
	);

	it.each([
		["right", "1 of 1 correct · Score: 100% - Passed"],
		["wrong", "0 of 1 correct · Score: 0% - Not passed"],
	])(
		"announces the result of a %s answer without taking focus from where the learner moved it",
		async (answer, result) => {
			installState();
			render(
				<>
					<Page blocks={group("mode=all", choice("First", "scored attempts=2 dontKnow=false"))} />
					{notesField}
				</>,
			);
			fireEvent.click(radio(`First ${answer}`));
			expect(await moveToNotesAfterSubmitting("Submit all")).toHaveFocus();
			expect(document.querySelector(".praxity-ag-results-score")).toHaveTextContent(result);
			expect(document.querySelector("[data-assessment-group-status]")).toHaveTextContent(result);
		},
	);

	it("reports a question whose answer was cleared as missing", async () => {
		installState();
		const blocks = group(
			"mode=all",
			`::: choice First {scored multiple}
[x] Alpha
[x] Beta
[ ] Gamma
:::
`,
			choice("Second", "scored dontKnow=false"),
		);
		render(<Page blocks={blocks} />);
		const [first] = memberIds(blocks);
		fireEvent.click(screen.getByRole("checkbox", { name: "Alpha" }));
		fireEvent.click(screen.getByRole("checkbox", { name: "Alpha" }));
		fireEvent.click(radio("Second right"));
		await submitGroup("Submit all");
		expect(member(first)).not.toHaveAttribute("data-result");
		expect(screen.getByRole("alert").textContent).toBe(missingMessage("Question 1: First"));
		expect(screen.getByRole("checkbox", { name: "Alpha" })).toHaveAccessibleDescription(
			requiredMessage,
		);
	});

	it.each([
		["en", "wrong", "Check all", "Not answered: Question 2: Second"],
		["en", "right", "Check all", "Responses saved · Not answered: Question 2: Second"],
		["fr", "wrong", "Tout vérifier", "Sans réponse\u202f: Question 2\u00a0: Second"],
	])(
		"names a missing optional question in %s after a %s answer, without calling it required",
		async (locale, answer, button, message) => {
			document.documentElement.lang = locale;
			installState();
			const blocks = group("mode=all", choice("First"), choice("Second"));
			render(<Page blocks={blocks} locale={locale} />);
			fireEvent.click(radio(`First ${answer}`));
			await submitGroup(button);
			expect(document.querySelector("[data-assessment-group-results]")?.textContent).toBe(message);
			expect(document.querySelector("[data-assessment-group-status]")?.textContent).toBe(message);
			expect(screen.queryByRole("alert")).toBeNull();
			expect(document.querySelector("[aria-invalid]")).toBeNull();
		},
	);

	it("names an optional question whose answer was cleared", async () => {
		installState();
		const blocks = group(
			"mode=all",
			`::: choice First
[x] Alpha
[ ] Beta
:::
`,
			choice("Second"),
		);
		render(<Page blocks={blocks} />);
		fireEvent.click(screen.getByRole("checkbox", { name: "Alpha" }));
		fireEvent.click(screen.getByRole("checkbox", { name: "Alpha" }));
		fireEvent.click(radio("Second right"));
		await submitGroup("Check all");
		expect(document.querySelector("[data-assessment-group-status]")?.textContent).toBe(
			"Responses saved · Not answered: Question 1: First",
		);
	});

	it("names the missing questions in French", async () => {
		document.documentElement.lang = "fr";
		installState();
		render(
			<Page
				blocks={group(
					"mode=all requireAll",
					choice("First", "scored dontKnow=false"),
					choice("Second", "scored dontKnow=false"),
				)}
				locale="fr"
			/>,
		);
		await submitGroup("Tout soumettre");
		expect(screen.getByRole("alert").textContent).toBe(
			"Répondez à toutes les questions obligatoires avant de soumettre. Sans réponse\u202f: Question 1\u00a0: First; Question 2\u00a0: Second",
		);
	});

	it("does not call a partly answered required question unanswered", async () => {
		installState();
		render(
			<Page
				blocks={group(
					"mode=all requireAll",
					choice("First", "scored dontKnow=false"),
					`::: match Second {scored}
- One -> Uno
- Two -> Dos
:::
`,
				)}
			/>,
		);
		fireEvent.click(screen.getAllByRole("combobox")[0]);
		fireEvent.click(await screen.findByRole("option", { name: "Uno" }));
		await submitGroup("Submit all");
		expect(screen.getByRole("alert").textContent).toBe(missingMessage("Question 1: First"));
	});

	it("names an ordering question until the learner moves an item", async () => {
		installState();
		render(
			<Page
				blocks={group(
					"mode=all requireAll",
					`::: order First {scored}
1. One
2. Two
3. Three
:::
`,
					choice("Second", "scored dontKnow=false"),
				)}
			/>,
		);
		await submitGroup("Submit all");
		expect(screen.getByRole("alert").textContent).toBe(
			missingMessage("Question 1: First", "Question 2: Second"),
		);
		fireEvent.click(screen.getAllByRole("button", { name: /^Move .* down$/ })[0]);
		await submitGroup("Submit all");
		expect(screen.getByRole("alert").textContent).toBe(missingMessage("Question 2: Second"));
	});

	it("does not call a partly filled question unanswered after Try again", async () => {
		installState();
		render(
			<Page
				blocks={group(
					"mode=all",
					`::: fill-blank First {scored attempts=2}
Say {hello} and {goodbye}.
:::
`,
					choice("Second", "scored dontKnow=false"),
				)}
			/>,
		);
		fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "hi" } });
		await submitGroup("Submit all");
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		await submitGroup("Submit all");
		expect(screen.getAllByRole("textbox")[0]).toHaveValue("hi");
		expect(screen.getByRole("alert").textContent).toBe(missingMessage("Question 2: Second"));
	});

	it("names every missing optional question", async () => {
		installState();
		render(<Page blocks={group("mode=all", choice("First"), choice("Second"))} />);
		await submitGroup("Check all");
		expect(document.querySelector("[data-assessment-group-status]")?.textContent).toBe(
			"Not answered: Question 1: First; Question 2: Second",
		);
	});

	it.each([
		["wrong", "Questions completed: 0 of 2"],
		["right", "Responses saved"],
	])(
		"does not call a partly answered optional question unanswered after a %s answer",
		async (answer, message) => {
			installState();
			const blocks = group(
				"mode=all",
				choice("First"),
				`::: match Second
- One -> Uno
- Two -> Dos
:::
`,
			);
			render(<Page blocks={blocks} />);
			fireEvent.click(radio(`First ${answer}`));
			fireEvent.click(screen.getAllByRole("combobox")[0]);
			fireEvent.click(await screen.findByRole("option", { name: "Uno" }));
			await submitGroup("Check all");
			expect(document.querySelector("[data-assessment-group-status]")?.textContent).toBe(message);
		},
	);

	it("does not demand an answer to a hidden question in a choose-one group", async () => {
		installState();
		const blocks = group(
			"mode=oneOf",
			choice("First", "scored dontKnow=false"),
			choice("Second", "scored dontKnow=false"),
		);
		render(<Page blocks={blocks} />);
		const [first] = memberIds(blocks);
		await screen.findByRole("button", { name: "Submit selected" });
		(member(first).closest(".praxity-block") as HTMLElement).hidden = true;
		await submitGroup("Submit selected");
		expect(screen.queryByRole("alert")).toBeNull();
		expect(
			within(screen.getByRole("group", { name: "Choose one" })).getByRole("radio", {
				name: /Second/,
			}),
		).toBeEnabled();
	});

	it("leaves an optional question out when the required ones are answered", async () => {
		installState();
		const blocks = group(
			"mode=all",
			choice("First", "scored dontKnow=false"),
			choice("Second", "required=false"),
		);
		render(<Page blocks={blocks} />);
		fireEvent.click(radio("First right"));
		await submitGroup("Submit all");
		expect(screen.queryByRole("alert")).toBeNull();
		expect(document.querySelector("[data-assessment-group-results]")).toHaveTextContent(
			"1 of 1 correct",
		);
	});

	it.each(["", " requireAll"])("does not demand an answer to a hidden question%s", async (all) => {
		installState();
		const blocks = group(
			`mode=all${all}`,
			choice("First", "scored dontKnow=false"),
			choice("Second", "scored dontKnow=false"),
		);
		render(<Page blocks={blocks} />);
		const [first, second] = memberIds(blocks);
		(member(second).closest(".praxity-block") as HTMLElement).hidden = true;
		fireEvent.click(radio("First right"));
		await submitGroup("Submit all");
		expect(member(first)).toHaveAttribute("data-result", "correct");
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("does not ask again for a question with no attempts left", async () => {
		installState();
		const blocks = group(
			"mode=all requireAll",
			choice("First", "scored attempts=1 dontKnow=false"),
			choice("Second", "scored attempts=1 dontKnow=false"),
		);
		render(<Page blocks={blocks} />);
		fireEvent.click(radio("First wrong"));
		fireEvent.click(radio("Second wrong"));
		await submitGroup("Submit all");
		await waitFor(() =>
			expect(document.querySelector("[data-assessment-group-results]")).toHaveTextContent(
				"0 of 2 correct · Score: 0% - Not passed",
			),
		);
		expect(screen.queryByRole("alert")).toBeNull();
	});
});

describe("a group with a question that a rule keeps hidden", () => {
	const wrapper = (id: string) => member(id).closest(".praxity-block") as HTMLElement;
	const show = (id: string, visible: boolean) => {
		wrapper(id).hidden = !visible;
		document.dispatchEvent(new Event("praxity:visibility-change"));
	};
	const results = () => document.querySelector("[data-assessment-group-results]") as HTMLElement;
	const completions = () => {
		const details: Record<string, unknown>[] = [];
		const listen = (event: Event) => details.push((event as CustomEvent).detail);
		document.addEventListener("praxity:assessment-group-complete", listen);
		return {
			details,
			stop: () => document.removeEventListener("praxity:assessment-group-complete", listen),
		};
	};

	it("doesn't count a question that the submission itself reveals", async () => {
		installState();
		const blocks = group(
			"mode=all requireAll",
			choice("First", "scored dontKnow=false"),
			choice("Second", "scored dontKnow=false"),
		);
		render(<Page blocks={blocks} />);
		const [first, second] = memberIds(blocks);
		show(second, false);
		const reveal = () => show(second, true);
		document.addEventListener("praxity:assessment-response", reveal, { once: true });
		const reported = completions();
		fireEvent.click(radio("First right"));
		await submitGroup("Submit all");
		expect(member(first)).toHaveAttribute("data-result", "correct");
		expect(results()).toHaveTextContent("1 of 1 correct · Score: 100% - Passed");
		expect(results()).not.toHaveTextContent("Second");
		expect(document.querySelector("[data-assessment-group-progress]")).toHaveTextContent(
			"Questions completed: 1 of 1",
		);
		expect(screen.queryByRole("alert")).toBeNull();

		fireEvent.click(radio("Second wrong"));
		await submitGroup("Submit all");
		expect(member(second)).toHaveAttribute("data-result", "incorrect");
		expect(results()).toHaveTextContent("1 of 1 correct · Score: 100% - Passed");
		expect(reported.details.map(({ score, passed }) => [score, passed])).toEqual([
			[100, true],
			[100, true],
		]);
		reported.stop();
	});

	it("counts a question that appears before the group has a result", async () => {
		installState();
		const blocks = group(
			"mode=all",
			choice("First", "scored dontKnow=false"),
			choice("Second", "scored dontKnow=false"),
			choice("Third", "scored dontKnow=false"),
		);
		render(<Page blocks={blocks} />);
		const [, second] = memberIds(blocks);
		show(second, false);
		fireEvent.click(radio("First right"));
		await submitGroup("Submit all");
		expect(results()).toBeEmptyDOMElement();
		show(second, true);
		fireEvent.click(radio("Third right"));
		await submitGroup("Submit all");
		expect(screen.getByRole("alert")).toHaveTextContent(missingMessage("Question 2: Second"));
		fireEvent.click(radio("Second wrong"));
		await submitGroup("Submit all");
		expect(results()).toHaveTextContent("2 of 3 correct");
	});

	it("still leaves the question out after a reopen while another try remains", async () => {
		const values = installState();
		const blocks = group(
			"mode=all",
			choice("First", "scored attempts=2 dontKnow=false"),
			choice("Second", "scored dontKnow=false"),
		);
		const page = render(<Page blocks={blocks} />);
		const [, second] = memberIds(blocks);
		show(second, false);
		fireEvent.click(radio("First wrong"));
		await submitGroup("Submit all");
		expect(results()).toHaveTextContent("0 of 1 correct");
		page.unmount();
		expect(values.get(blocks[0].id)).toMatchObject({
			completed: false,
			skippedMemberIds: [second],
		});
		render(<Page blocks={blocks} />);
		fireEvent.click(radio("First right"));
		await submitGroup("Submit all");
		expect(results()).toHaveTextContent("1 of 1 correct · Score: 100% - Passed");
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("still needs an answer to the visible questions when only a hidden one is required", async () => {
		installState();
		const blocks = group(
			"mode=all",
			choice("First"),
			choice("Second", "required"),
			choice("Third"),
		);
		render(<Page blocks={blocks} />);
		const [, second, third] = memberIds(blocks);
		show(second, false);
		show(third, false);
		await submitGroup("Check all");
		expect(results()).toHaveTextContent("Not answered: Question 1: First");
		fireEvent.click(radio("First right"));
		await submitGroup("Check all");
		expect(results()).toHaveTextContent("1 of 1 correct · Passed");
	});

	it("reports no result when every question is hidden", async () => {
		installState();
		const blocks = group("mode=all", choice("First", "scored dontKnow=false"));
		render(<Page blocks={blocks} />);
		await screen.findByRole("button", { name: "Submit all" });
		show(memberIds(blocks)[0], false);
		const reported = completions();
		await submitGroup("Submit all");
		expect(reported.details).toEqual([]);
		reported.stop();
	});

	it("gives the result at once when the submission itself hides a required question", async () => {
		installState();
		const blocks = group(
			"mode=all",
			choice("First", "scored dontKnow=false"),
			choice("Second", "scored dontKnow=false"),
		);
		render(<Page blocks={blocks} />);
		const [, second] = memberIds(blocks);
		document.addEventListener("praxity:assessment-response", () => show(second, false), {
			once: true,
		});
		const reported = completions();
		fireEvent.click(radio("First right"));
		await submitGroup("Submit all");
		expect(results()).toHaveTextContent("1 of 1 correct · Score: 100% - Passed");
		expect(reported.details).toHaveLength(1);
		reported.stop();
	});

	it("compares the pass mark with the share of right answers when the only scored question is hidden", async () => {
		installState();
		const blocks = group(
			"mode=all passingScore=50",
			choice("First", "required dontKnow=false"),
			choice("Second", "required dontKnow=false"),
			choice("Third", "scored dontKnow=false"),
		);
		const page = render(<Page blocks={blocks} />);
		const third = memberIds(blocks)[2];
		show(third, false);
		fireEvent.click(radio("First right"));
		fireEvent.click(radio("Second wrong"));
		const reported = completions();
		await submitGroup("Submit all");
		expect(results()).toHaveTextContent("1 of 2 correct · Passed");
		expect(reported.details).toEqual([expect.objectContaining({ passed: true, correct: true })]);
		reported.stop();
		page.unmount();
	});

	it("keeps the result when the learner presses twice before the first press is marked", async () => {
		const values = installState();
		const blocks = group(
			"mode=all",
			choice("First", "required dontKnow=false"),
			choice("Second", "required dontKnow=false"),
		);
		render(<Page blocks={blocks} />);
		const second = memberIds(blocks)[1];
		show(second, false);
		document.addEventListener("praxity:assessment-response", () => show(second, true), {
			once: true,
		});
		const reported = completions();
		fireEvent.click(radio("First right"));
		fireEvent.click(await screen.findByRole("button", { name: "Check all" }));
		await submitGroup("Check all");
		expect(reported.details.map(({ passed, completed }) => [passed, completed])).toEqual([
			[true, true],
			[true, true],
		]);
		expect(results()).toHaveTextContent("1 of 1 correct · Passed");
		expect(screen.queryByRole("alert")).toBeNull();
		expect(values.get(blocks[0].id)).toMatchObject({ completed: true });
		reported.stop();
	});

	it("keeps focus on the button and says Completed when nothing else can take focus", async () => {
		installState();
		const blocks = group(
			"mode=all showResultsSummary=false",
			choice("First", "scored attempts=1 dontKnow=false"),
			choice("Second", "scored attempts=1 dontKnow=false"),
		);
		render(<Page blocks={blocks} />);
		const second = memberIds(blocks)[1];
		fireEvent.click(radio("First right"));
		await submitGroup("Submit all");
		show(second, false);
		const button = screen.getByRole("button", { name: "Submit all" });
		button.focus();
		await submitGroup("Submit all");
		expect(button).toBeVisible();
		expect(button).toHaveFocus();
		expect(document.querySelector("[data-assessment-group-status]")).toHaveTextContent("Completed");
	});

	it("starts over when the author removed every question that counted", async () => {
		const blocks = group("mode=all", choice("First", "scored dontKnow=false"));
		const [first] = memberIds(blocks);
		installState({
			[blocks[0].id]: {
				version: 1,
				kind: "assessmentGroup",
				mode: "all",
				selectedMemberId: null,
				completed: true,
				skippedMemberIds: [first],
			},
		});
		render(<Page blocks={blocks} />);
		await screen.findByRole("button", { name: "Submit all" });
		expect(results()).toBeEmptyDOMElement();
		fireEvent.click(radio("First wrong"));
		await submitGroup("Submit all");
		expect(results()).toHaveTextContent("0 of 1 correct");
	});
});
