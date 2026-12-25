import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readBlockFixture } from "../../grammar/__tests__/helpers/lesson-fixture.ts";
import { PreviewAssessmentBlock } from "../src/blocks/AssessmentBlock";
import { adaptGrammarPreviewBlocks } from "../src/grammar-adapter";
import { getStrings } from "../src/i18n/strings";
import type { AssessmentBlockData, PraxityBlock } from "../src/types";
import { initAssessmentGroups } from "../src/viewer/assessment-group-runtime";

const KEEP_ORDER = 0.999;
const CHANGE_ORDER = 0;
const RIGHT_ORDER = ["Isolate", "Lock", "Test"];

const question = (settings = "scored") => `::: order Make it safe {${settings}}
1. Isolate
2. Lock
3. Test
:::
`;
const parse = (source: string) =>
	adaptGrammarPreviewBlocks(readBlockFixture(source).blocks) as PraxityBlock[];

let random: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	Element.prototype.scrollIntoView = vi.fn();
	random = vi.spyOn(Math, "random").mockReturnValue(CHANGE_ORDER);
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	delete window.__praxityBlockState;
});

function installState(initial: Record<string, unknown> = {}) {
	const values = new Map(Object.entries(initial));
	window.__praxityBlockState = {
		get: (id) => values.get(id) as never,
		set: (id, value) => values.set(id, value),
	};
	return values;
}

function Page({ blocks }: { blocks: PraxityBlock[] }) {
	const root = useRef<HTMLDivElement>(null);
	useEffect(
		() =>
			root.current
				? initAssessmentGroups({ blocks, root: root.current, labels: getStrings("en") })
				: undefined,
		[blocks],
	);
	return (
		<MantineProvider env="test">
			<div ref={root}>
				{blocks.map((block) => (
					<div
						className="praxity-block"
						data-block-id={block.id}
						data-block-type={block.type}
						key={block.id}
					>
						{block.type === "assessment" ? (
							<PreviewAssessmentBlock
								data={block.data as unknown as AssessmentBlockData}
								blockId={block.id}
							/>
						) : (
							<div data-assessment-group-header={block.id}>
								<p data-assessment-group-progress />
							</div>
						)}
					</div>
				))}
			</div>
		</MantineProvider>
	);
}

const rows = () => Array.from(document.querySelectorAll<HTMLElement>(".praxity-order-item"));
const order = () =>
	rows().map((row) => RIGHT_ORDER.find((label) => row.textContent?.includes(label)));
const card = () => document.querySelector<HTMLElement>("[data-assessment-display]") as HTMLElement;
const moves = () => screen.queryAllByRole("button", { name: /^Move / });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

function arrange(target: string[]) {
	target.forEach((label, position) => {
		while (order().indexOf(label) > position) press(`Move ${label} up`);
	});
}

function drag(from: number, to: number) {
	const dataTransfer = { setData: vi.fn(), effectAllowed: "", dropEffect: "" };
	fireEvent.dragStart(rows()[from], { dataTransfer });
	fireEvent.dragOver(rows()[to], { dataTransfer });
	fireEvent.drop(rows()[to], { dataTransfer });
}

describe("a checked ordering question", () => {
	it.each([
		["wrong", "Incorrect", ["Lock", "Isolate", "Test"], "Move Isolate up"],
		["right", "Correct", RIGHT_ORDER, "Move Lock up"],
	])("keeps a %s order and its result on the page", (_name, verdict, answer, move) => {
		const values = installState();
		const [block] = parse(question());
		const page = render(<Page blocks={[block]} />);
		arrange(answer);
		press("Submit");
		const saved = structuredClone(values.get(block.id));

		fireEvent.click(screen.getByRole("button", { name: move }));
		drag(2, 0);

		expect(order()).toEqual(answer);
		expect(values.get(block.id)).toEqual(saved);
		page.unmount();
		render(<Page blocks={[block]} />);
		expect(order()).toEqual(answer);
		expect(document.querySelector(".praxity-assessment-result")).toHaveTextContent(verdict);
	});

	it("keeps every step readable while its controls are off, then unlocks on Try again", () => {
		installState();
		const [block] = parse(question("scored attempts=2"));
		render(<Page blocks={[block]} />);
		arrange(["Lock", "Isolate", "Test"]);
		press("Submit");

		expect(moves()).toHaveLength(4);
		for (const control of moves()) expect(control).toBeDisabled();
		for (const [index, row] of rows().entries()) {
			expect(row).toHaveAttribute("draggable", "false");
			expect(row).toHaveTextContent(`Position ${index + 1} of 3`);
			expect(row.closest("[hidden], [inert], [aria-hidden='true']")).toBeNull();
		}

		press("Try again");
		for (const control of moves()) expect(control).toBeEnabled();
		arrange(RIGHT_ORDER);
		press("Submit");
		expect(card()).toHaveAttribute("data-result", "correct");
	});
});

describe("an ordering question the learner has not answered", () => {
	const saved = (block: PraxityBlock, labels: string[], state: Record<string, unknown> = {}) => {
		const { items } = block.data.response as {
			items: Array<{ id: string; label: string }>;
		};
		return {
			version: 1,
			kind: "assessment",
			assessmentType: "sequence",
			attemptCount: 1,
			checked: false,
			correct: false,
			completed: false,
			interacted: false,
			answer: labels.map((label) => items.find((item) => item.label === label)?.id),
			...state,
		};
	};
	const expectUnanswered = () => {
		expect(card()).toHaveAttribute("data-assessment-answered", "false");
		expect(card()).not.toHaveAttribute("data-result");
		expect(screen.queryByRole("button", { name: "Submit" })).toBeNull();
	};

	beforeEach(() => {
		random.mockReturnValue(KEEP_ORDER);
	});

	it("never starts in the right order", () => {
		const values = installState();
		render(<Page blocks={parse(question())} />);
		expect(order()).toEqual(["Lock", "Isolate", "Test"]);
		expectUnanswered();
		expect(values.size).toBe(0);
	});

	it("starts two steps reversed, so one move answers it", () => {
		installState();
		render(<Page blocks={parse("::: order Make it safe {scored}\n1. Isolate\n2. Lock\n:::\n")} />);
		expect(order()).toEqual(["Lock", "Isolate"]);
		press("Move Isolate up");
		press("Submit");
		expect(card()).toHaveAttribute("data-result", "correct");
	});

	it.each([1, 0])("renders %i steps", (count) => {
		installState();
		const [block] = parse(question());
		const response = block.data.response as { items: unknown[] };
		response.items = response.items.slice(0, count);
		render(<Page blocks={[block]} />);
		expect(rows()).toHaveLength(count);
	});

	it("does not start in the right order after Try again", () => {
		random.mockReturnValue(CHANGE_ORDER);
		installState();
		render(<Page blocks={parse(question("scored attempts=2"))} />);
		arrange(["Lock", "Isolate", "Test"]);
		press("Submit");
		random.mockReturnValue(KEEP_ORDER);
		press("Try again");
		expect(order()).toEqual(["Lock", "Isolate", "Test"]);
		expectUnanswered();
	});

	it("is not recorded when the learner skips it and submits the group", async () => {
		const values = installState();
		const blocks = parse(`::: group Check {mode=all}
${question()}
::: choice Pick {scored dontKnow=false}
(x) Yes
( ) No
:::
:::
`);
		render(<Page blocks={blocks} />);
		fireEvent.click(screen.getByRole("radio", { name: "Yes" }));
		fireEvent.click(await screen.findByRole("button", { name: "Submit all" }));
		await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
		expect(screen.getByRole("alert")).toHaveTextContent("Not answered: Question 1: Make it safe");
		expectUnanswered();
		expect(
			values.has(blocks.find(({ data }) => data.assessmentType === "sequence")?.id ?? ""),
		).toBe(false);
	});

	it("reopens out of order when the page saved the right order after Try again", () => {
		const [block] = parse(question("scored attempts=3"));
		const state = saved(block, RIGHT_ORDER);
		const values = installState({ [block.id]: state });
		render(<Page blocks={[block]} />);
		expect(order()).toEqual(["Lock", "Isolate", "Test"]);
		expectUnanswered();
		expect(card()).toHaveAttribute("data-attempted", "true");
		expect(values.get(block.id)).toEqual(state);
	});

	it.each([
		["moved the steps into the right order", RIGHT_ORDER, { interacted: true }, null],
		["moved the steps into a wrong order", ["Test", "Isolate", "Lock"], { interacted: true }, null],
		[
			"has a right result",
			RIGHT_ORDER,
			{ interacted: true, checked: true, correct: true, completed: true },
			"correct",
		],
		[
			"has a wrong result",
			["Test", "Isolate", "Lock"],
			{ interacted: true, checked: true },
			"incorrect",
		],
	])("reopens as the learner left it when they %s", (_name, answer, state, result) => {
		random.mockReturnValue(CHANGE_ORDER);
		const [block] = parse(question("scored attempts=3"));
		const values = installState({ [block.id]: saved(block, answer, state) });
		const before = structuredClone(values.get(block.id));
		render(<Page blocks={[block]} />);
		expect(order()).toEqual(answer);
		expect(card().getAttribute("data-result")).toBe(result);
		expect(screen.queryByRole("button", { name: "Submit" }) !== null).toBe(result === null);
		expect(values.get(block.id)).toEqual(before);
	});
});
