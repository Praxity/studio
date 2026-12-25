import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readBlockFixture } from "../../grammar/__tests__/helpers/lesson-fixture.ts";
import { compileVisibleExpression } from "../../grammar/src/logic-condition";
import { PreviewAssessmentBlock } from "../src/blocks/AssessmentBlock";
import { adaptGrammarPreviewBlocks } from "../src/grammar-adapter";
import { LocaleContext } from "../src/i18n/locale-context";
import { getStrings } from "../src/i18n/strings";
import { initDomLogicRuntime } from "../src/logic/dom-logic-runtime";
import type { AssessmentBlockData, PraxityBlock } from "../src/types";
import { initAssessmentGroups } from "../src/viewer/assessment-group-runtime";
import {
	checkRequiredBlocks,
	clearRequiredValidation,
	showRequiredValidation,
} from "../src/viewer/required-blocks";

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
							<div
								className="praxity-block"
								data-block-id={block.id}
								data-block-type="assessmentGroup"
								key={block.id}
							>
								<div data-assessment-group-header={block.id}>
									<p data-assessment-group-progress />
								</div>
							</div>
						))}
					{blocks
						.filter((block) => block.type === "assessment")
						.map((block) => (
							<div
								className="praxity-block"
								data-block-id={block.id}
								data-block-type="assessment"
								key={block.id}
							>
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

describe("a corrected answer after an early press of Next", () => {
	let rules: ReturnType<typeof initDomLogicRuntime> = null;
	afterEach(() => {
		clearRequiredValidation();
		rules?.destroy();
		rules = null;
	});
	const open = (blocks: PraxityBlock[]) => {
		installState();
		render(<Page blocks={blocks} />);
		rules = initDomLogicRuntime({
			courseId: "course",
			pageId: "page",
			blocks,
			logic: {
				rules: [
					{
						blockId: "require",
						conditions: {
							operator: "and",
							rules: [{ source: "variable:never", comparison: "isNot", value: true }],
						},
						actions: [{ type: "require", target: "check" }],
					},
				],
			},
		});
	};
	const messageGone = () =>
		waitFor(() => expect(document.querySelector(".praxity-required-message")).toBeNull());

	it("leaves a right blank unmarked", async () => {
		open(parse("::: fill-blank Sky {name=check scored attempts=3}\nThe sky is {blue}.\n:::\n"));
		fireEvent.change(screen.getByRole("textbox"), { target: { value: "red" } });
		fireEvent.click(screen.getByRole("button", { name: "Submit" }));
		await waitFor(() =>
			expect(screen.getByRole("textbox")).toHaveAttribute("aria-invalid", "true"),
		);
		expect(showRequiredValidation()).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		fireEvent.change(screen.getByRole("textbox"), { target: { value: "blue" } });
		fireEvent.click(screen.getByRole("button", { name: "Submit" }));
		await messageGone();
		expect(screen.getByRole("textbox")).not.toHaveAttribute("aria-invalid", "true");
	});

	it("leaves a group's question unmarked when it was submitted empty first", async () => {
		open(
			group(
				"mode=all requireAll",
				choice("First", "scored dontKnow=false"),
				choice("Second", "name=check scored dontKnow=false"),
			),
		);
		fireEvent.click(radio("First right"));
		await submitGroup("Submit all");
		expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(1);
		expect(showRequiredValidation()).toBe(true);
		fireEvent.click(radio("Second right"));
		await submitGroup("Submit all");
		await messageGone();
		expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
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

describe("a group with a question that a rule can hide", () => {
	let rules: ReturnType<typeof initDomLogicRuntime> = null;
	afterEach(() => {
		rules?.destroy();
		rules = null;
	});
	const open = (settings: string, ...members: string[]) => {
		installState();
		const blocks = group(settings, ...members);
		render(<Page blocks={blocks} />);
		rules = initDomLogicRuntime({
			courseId: "course",
			pageId: "page",
			blocks,
			logic: {
				visibility: blocks.flatMap(({ id, data }) =>
					typeof data.visible === "string"
						? [{ blockId: id, conditions: compileVisibleExpression(data.visible) }]
						: [],
				),
			},
		});
		const reported: Record<string, unknown>[] = [];
		const listen = (event: Event) => reported.push((event as CustomEvent).detail);
		document.addEventListener("praxity:assessment-group-complete", listen, { once: true });
		return { ids: memberIds(blocks), reported };
	};
	const results = () => document.querySelector("[data-assessment-group-results]") as HTMLElement;
	const never = 'visible="ready"';
	const afterFirst = 'visible="block:first.isCorrect is true"';

	it("needs an answer to the visible question when only a hidden one is required", async () => {
		open(
			"mode=all",
			choice("First"),
			choice("Second", `required ${never}`),
			choice("Third", never),
		);
		await submitGroup("Check all");
		expect(results()).toHaveTextContent("Not answered: Question 1: First");
		expect(results()).not.toHaveTextContent("Third");
		fireEvent.click(radio("First right"));
		await submitGroup("Check all");
		expect(results()).toHaveTextContent("1 of 1 correct · Passed");
	});

	it("reports no result when every question is hidden", async () => {
		const { reported } = open("mode=all", choice("First", `scored dontKnow=false ${never}`));
		await submitGroup("Submit all");
		expect(reported).toEqual([]);
		expect(results()).toBeEmptyDOMElement();
	});

	it("compares the pass mark with the share of right answers when the only scored question is hidden", async () => {
		const { reported } = open(
			"mode=all passingScore=50",
			choice("First", "required dontKnow=false"),
			choice("Second", `scored dontKnow=false ${never}`),
			choice("Third", "required dontKnow=false"),
		);
		fireEvent.click(radio("First right"));
		fireEvent.click(radio("Third wrong"));
		await submitGroup("Submit all");
		expect(results()).toHaveTextContent("1 of 2 correct · Passed");
		expect(results()).toHaveTextContent("Question 3: Third");
		expect(results()).not.toHaveTextContent("Second");
		expect(document.querySelector("[data-assessment-group-progress]")).toHaveTextContent(
			"Questions completed: 1 of 2",
		);
		expect(reported).toEqual([
			expect.objectContaining({ passed: true, correct: true, memberCount: 2 }),
		]);
	});

	it("asks for a revealed question when every question needs an answer", async () => {
		const { ids, reported } = open(
			"mode=all requireAll",
			choice("First", "name=first scored dontKnow=false"),
			choice("Second", `scored dontKnow=false ${afterFirst}`),
		);
		fireEvent.click(radio("First right"));
		await submitGroup("Submit all");
		expect(member(ids[0])).toHaveAttribute("data-result", "correct");
		expect(screen.getByRole("alert")).toHaveTextContent(missingMessage("Question 2: Second"));
		expect(member(ids[0]).contains(document.activeElement)).toBe(true);
		expect(reported).toEqual([]);
		fireEvent.click(radio("Second wrong"));
		await submitGroup("Submit all");
		expect(results()).toHaveTextContent("1 of 2 correct · Score: 50%");
	});

	it("reports the questions that show as finished when a hidden one was answered wrong", async () => {
		const { reported } = open(
			"mode=all",
			choice("First", "name=first required dontKnow=false"),
			choice("Second", 'required dontKnow=false visible="block:first.isCorrect is false"'),
		);
		fireEvent.click(radio("First right"));
		fireEvent.click(radio("Second wrong"));
		await submitGroup("Check all");
		expect(results()).toHaveTextContent("1 of 2 correct · Not passed");
		expect(reported).toEqual([
			expect.objectContaining({ passed: false, completed: false, shownCompleted: true }),
		]);
	});

	it("still counts a wrong answer when its tab closes before the group reports", async () => {
		const { reported } = open("mode=all", choice("First", "required dontKnow=false"));
		fireEvent.click(radio("First wrong"));
		fireEvent.click(await screen.findByRole("button", { name: "Check all" }));
		(document.querySelector("[data-block-type=assessment]") as HTMLElement).hidden = true;
		await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
		expect(reported).toEqual([expect.objectContaining({ shownCompleted: false })]);
	});

	it("reports a wrong answer that shows and has tries left as unfinished", async () => {
		const { reported } = open(
			"mode=all",
			choice("First", "required dontKnow=false"),
			choice("Second", `required dontKnow=false ${never}`),
		);
		fireEvent.click(radio("First wrong"));
		await submitGroup("Check all");
		expect(reported).toEqual([
			expect.objectContaining({ passed: false, completed: false, shownCompleted: false }),
		]);
	});

	it("leaves out the hidden question when the learner presses twice", async () => {
		open(
			"mode=all",
			choice("First", "scored dontKnow=false"),
			choice("Second", `scored dontKnow=false ${never}`),
		);
		fireEvent.click(radio("First right"));
		fireEvent.click(await screen.findByRole("button", { name: "Submit all" }));
		await submitGroup("Submit all");
		expect(results()).toHaveTextContent("1 of 1 correct · Score: 100% - Passed");
		expect(screen.queryByRole("alert")).toBeNull();
	});
});

describe("Next on a page with a rule that requires a group", () => {
	let rules: ReturnType<typeof initDomLogicRuntime> = null;
	const close = () => {
		clearRequiredValidation();
		rules?.destroy();
		rules = null;
		cleanup();
	};
	afterEach(close);
	const always = {
		operator: "and",
		rules: [{ source: "variable:never", comparison: "isNot", value: true }],
	};
	const show = (blocks: PraxityBlock[], hidden: string[], hideWhen: object = always) => {
		render(<Page blocks={blocks} />);
		rules = initDomLogicRuntime({
			courseId: "course",
			pageId: "page",
			blocks,
			logic: {
				rules: [
					{
						blockId: "require",
						conditions: always,
						actions: [{ type: "require", target: "check" }],
					},
					{ blockId: "hide", conditions: hideWhen, actions: [{ type: "hide", targets: hidden }] },
				],
			},
		});
	};
	const open = (settings: string, members: string[], hidden: string[] = []) => {
		installState();
		const blocks = group(`name=check ${settings}`, ...members);
		show(blocks, hidden);
		return blocks;
	};
	const held = () => !checkRequiredBlocks().valid;
	const twoTries = "scored attempts=2 dontKnow=false";
	const oneTry = "scored dontKnow=false";

	it("opens once a wrong answer has no tries left", async () => {
		open("mode=all", [choice("First", twoTries), choice("Second", twoTries)]);
		expect(showRequiredValidation()).toBe(true);
		fireEvent.click(radio("First wrong"));
		fireEvent.click(radio("Second right"));
		expect(held()).toBe(true);
		await submitGroup("Submit all");
		expect(held()).toBe(true);
		fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
		fireEvent.click(radio("First wrong"));
		await submitGroup("Submit all");
		expect(held()).toBe(false);
		await waitFor(() => expect(document.querySelector(".praxity-required-message")).toBeNull());
	});

	it("stays open when the learner reopens the page", async () => {
		const blocks = open("mode=all", ["::: fill-blank Sky {scored}\nThe sky is {blue}.\n:::\n"]);
		expect(held()).toBe(true);
		fireEvent.change(screen.getByRole("textbox"), { target: { value: "red" } });
		await submitGroup("Submit all");
		expect(held()).toBe(false);
		close();
		show(blocks, []);
		expect(held()).toBe(true);
		await waitFor(() => expect(held()).toBe(false));
	});

	it("waits for every question the group needs, but not for an optional one", async () => {
		open("mode=all", [
			choice("First", oneTry),
			choice("Second", oneTry),
			choice("Third", "scored required=false dontKnow=false"),
		]);
		fireEvent.click(radio("First wrong"));
		await submitGroup("Submit all");
		expect(held()).toBe(true);
		fireEvent.click(radio("Second right"));
		await submitGroup("Submit all");
		expect(held()).toBe(false);
	});

	it("waits for the chosen question of a oneOf group", async () => {
		open("mode=oneOf", [choice("First", oneTry), choice("Second", oneTry)]);
		expect(held()).toBe(true);
		fireEvent.click(radio("First right"));
		await submitGroup("Submit selected");
		expect(held()).toBe(false);
	});

	it("doesn't wait for a question that a rule hides", async () => {
		open(
			"mode=all",
			[choice("First", oneTry), choice("Second", `name=second ${oneTry}`)],
			["second"],
		);
		expect(held()).toBe(true);
		fireEvent.click(radio("First right"));
		await submitGroup("Submit all");
		expect(held()).toBe(false);
	});

	it.each([
		["all", "Submit all"],
		["oneOf", "Submit selected"],
	])(
		"opens when a rule hides a wrong answer that has tries left, mode=%s",
		async (mode, submit) => {
			installState();
			const blank = (name: string, settings: string) =>
				`::: fill-blank ${name} {name=${name} ${settings}}\n${name} is {blue}.\n:::\n`;
			const blocks = group(`name=check mode=${mode}`, blank("sky", twoTries), blank("sea", oneTry));
			const hideWhen = compileVisibleExpression('@sky.result is "incorrect"');
			const hidden = () => window.__praxityLogicEngine?.isHidden?.(memberIds(blocks)[0]);
			show(blocks, ["sky"], hideWhen);
			const [sky, sea] = screen.getAllByRole("textbox");
			fireEvent.change(sky, { target: { value: "red" } });
			fireEvent.change(sea, { target: { value: "blue" } });
			expect(held()).toBe(true);
			await submitGroup(submit);
			await waitFor(() => expect(hidden()).toBe(true));
			expect(held()).toBe(false);
			close();
			show(blocks, ["sky"], hideWhen);
			await waitFor(() => expect(hidden()).toBe(true));
			await waitFor(() => expect(held()).toBe(false));
		},
	);

	it("still waits for an unfinished question that shows beside a hidden one", async () => {
		installState();
		const blocks = group(
			"name=check mode=all",
			choice("First", `name=first ${twoTries}`),
			choice("Second", twoTries),
		);
		show(blocks, ["first"], compileVisibleExpression('@first.result is "incorrect"'));
		fireEvent.click(radio("First wrong"));
		fireEvent.click(radio("Second wrong"));
		await submitGroup("Submit all");
		await waitFor(() =>
			expect(window.__praxityLogicEngine?.isHidden?.(memberIds(blocks)[0])).toBe(true),
		);
		expect(held()).toBe(true);
	});

	it("doesn't wait for a group whose questions are all hidden by rules", async () => {
		open(
			"mode=all",
			[choice("First", `name=first ${oneTry}`), choice("Second", `name=second ${oneTry}`)],
			["first", "second"],
		);
		await waitFor(() => expect(held()).toBe(false));
	});
});
