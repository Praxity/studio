import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, assert, beforeEach, expect, it, vi } from "vitest";
import { readBlockFixture } from "../../../grammar/__tests__/helpers/lesson-fixture.ts";
import { PreviewAssessmentBlock } from "../blocks/AssessmentBlock";
import type { LearnerStateValue } from "../learner-state";
import type { AssessmentBlockData } from "../types";
import { navigatePage } from "../viewer/navigate-page";
import { initDomLogicRuntime } from "./dom-logic-runtime";
import { flattenLogicBlocks } from "./flatten-blocks";

const fillBlank = "::: fill-blank Name the sky {name=sky attempts=9}\nIt is {blue}.\n:::\n";
const rating = "::: rating How sure are you? {name=sure}\n1. Low\n2. High\n:::\n";
const rule = (condition: string, ...actions: string[]) =>
	`::: rule\nif: ${condition}\n${actions.map((action) => `then: ${action}`).join("\n")}\n:::\n`;

let saved: string | null;
let answers: Map<string, LearnerStateValue>;
let runtime: ReturnType<typeof initDomLogicRuntime>;
let writes: number;

beforeEach(() => {
	saved = null;
	answers = new Map();
	writes = 0;
	vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
		queueMicrotask(() => callback(0));
		return 1;
	});
	window.__praxityRuntime = {
		getSuspendData: () => saved,
		setSuspendData: (value) => {
			saved = value;
			writes++;
		},
		commit() {},
	};
	window.__praxityBlockState = {
		get: (id) => answers.get(id),
		set: (id, value) => void answers.set(id, value),
	};
});

afterEach(() => {
	close();
	vi.restoreAllMocks();
	delete window.__praxityRuntime;
	delete window.__praxityBlockState;
	delete window.__praxityNavigatePageHref;
});

function close() {
	runtime?.destroy();
	runtime = null;
	cleanup();
	document.body.replaceChildren();
}

function lesson(...parts: string[]) {
	const read = readBlockFixture(
		`---\nvariables:\n  score: 0\n  path: start\n---\n# Page\n\n${parts.join("\n")}`,
	);
	expect(read.errors).toEqual([]);
	const blocks = flattenLogicBlocks(read.blocks);
	const find = (type: string) => blocks.find((block) => block.type === type);
	return {
		blocks: blocks.filter((block) => block.type !== "variable"),
		question: find("assessment"),
		rating: find("rating"),
		logic: {
			rules: blocks
				.filter((block) => block.type === "logic")
				.map((block) => ({ ...block.data, blockId: block.id })),
			variables: [
				{ name: "score", dataType: "number", defaultValue: 0 },
				{ name: "path", dataType: "text", defaultValue: "start" },
			],
		},
	};
}

async function open(page: ReturnType<typeof lesson>, savedRating?: string) {
	const mounts = [page.question, page.rating].map((block) => {
		const mount = document.createElement("div");
		if (block) {
			mount.dataset.blockId = block.id;
			mount.dataset.island = block.type;
			document.body.append(mount);
		}
		return mount;
	});
	runtime = initDomLogicRuntime({
		courseId: "counting",
		pageId: "page",
		pageIdMap: { page: "page", next: "next", target: "target" },
		blocks: page.blocks,
		logic: page.logic,
	});
	const { question } = page;
	if (question)
		render(
			<MantineProvider>
				<PreviewAssessmentBlock
					data={question.data as unknown as AssessmentBlockData}
					blockId={question.id}
				/>
			</MantineProvider>,
			{ container: mounts[0] },
		);
	if (page.rating && savedRating) mounts[1].dataset.ratingValue = savedRating;
	await act(async () => {
		for (const mount of mounts) mount.setAttribute("data-hydrated", "");
	});
	return {
		async submit(answer: string) {
			fireEvent.change(screen.getByRole("textbox"), { target: { value: answer } });
			await act(async () => {
				fireEvent.click(screen.getByRole("button", { name: "Check" }));
			});
		},
		async retry() {
			await act(async () => {
				fireEvent.click(screen.getByRole("button", { name: /try again/i }));
			});
		},
		async rate(value: string) {
			mounts[1].dataset.ratingValue = value;
			document.dispatchEvent(
				new CustomEvent("praxity:block-interaction", { detail: { blockId: page.rating?.id } }),
			);
			await Promise.resolve();
		},
	};
}

const score = () => JSON.parse(saved ?? "{}").v?.score ?? 0;

function next() {
	const visited = vi.fn(() => true);
	window.__praxityNavigatePageHref = visited;
	navigatePage({ targetSlug: "next", direction: "forward", currentSlug: "page" });
	return visited;
}

it("counts one correct answer once through later interactions and Next", async () => {
	const page = await open(
		lesson(fillBlank, rating, rule('block:sky.result is "correct"', "add score + 1")),
	);
	expect(score()).toBe(0);
	await page.submit("blue");
	expect(score()).toBe(1);
	await page.rate("2");
	await page.rate("4");
	expect(score()).toBe(1);
	next();
	expect(score()).toBe(1);
});

it("subtracts once per answer", async () => {
	const page = await open(
		lesson(fillBlank, rating, rule('block:sky.result is "incorrect"', "subtract score - 1")),
	);
	await page.submit("red");
	await page.rate("2");
	next();
	expect(score()).toBe(-1);
});

it("counts each wrong attempt at a fill-in-the-blank question", async () => {
	const page = await open(
		lesson(fillBlank, rule('block:sky.result is "incorrect"', "add score + 1")),
	);
	await page.submit("red");
	expect(score()).toBe(1);
	await page.retry();
	expect(score()).toBe(1);
	await page.submit("green");
	expect(score()).toBe(2);
});

it("does not count a saved answer again when the learner reopens the page", async () => {
	const course = lesson(fillBlank, rating, rule('block:sky.result is "correct"', "add score + 1"));
	const first = await open(course);
	await first.submit("blue");
	expect(score()).toBe(1);
	close();
	const again = await open(course);
	await again.rate("3");
	next();
	expect(score()).toBe(1);
});

it("keeps a score saved before counting was recorded and does not add to it on reopening", async () => {
	const course = lesson(fillBlank, rating, rule('block:sky.result is "correct"', "add score + 1"));
	const first = await open(course);
	await first.submit("blue");
	close();
	saved = JSON.stringify({ v: { score: 3 }, learnerTracking: { page: { visitCount: 1 } } });
	const again = await open(course);
	expect(score()).toBe(3);
	await again.rate("3");
	next();
	expect(score()).toBe(3);
});

it("counts a condition that is true before any answer once, however often the page opens", async () => {
	const course = lesson(
		fillBlank,
		rating,
		rule('block:sky.result isNot "correct"', "add score + 1"),
	);
	const first = await open(course);
	expect(score()).toBe(1);
	await first.rate("3");
	await first.submit("blue");
	expect(score()).toBe(1);
	close();
	await open(course);
	next();
	expect(score()).toBe(1);
});

it("counts a variable condition again only after it was false", async () => {
	const course = lesson(rating, rule('path is "expert"', "add score + 1"));
	saved = JSON.stringify({ v: { path: "expert" } });
	await open(course);
	expect(score()).toBe(1);
	close();
	await open(course);
	expect(score()).toBe(1);
	close();
	const variables = (path: string) => {
		const data = JSON.parse(saved ?? "{}");
		saved = JSON.stringify({ ...data, v: { ...data.v, path } });
	};
	variables("novice");
	await open(course);
	expect(score()).toBe(1);
	close();
	variables("expert");
	await open(course);
	expect(score()).toBe(2);
});

it("keeps a total that is reset and counted again on every pass", async () => {
	const page = await open(
		lesson(
			fillBlank,
			rating,
			rule("score >= 0", "set score = 0"),
			rule('block:sky.result is "correct"', "add score + 5"),
		),
	);
	await page.submit("blue");
	await page.rate("2");
	next();
	expect(score()).toBe(5);
});

it("runs a rule that depends on a later count when the learner selects Next", async () => {
	const page = await open(
		lesson(
			fillBlank,
			rule("score >= 1", 'set path = "expert"'),
			rule('block:sky.result is "correct"', "add score + 1"),
			rule('path isNot "expert"', "disableCompletion"),
		),
	);
	await page.submit("blue");
	expect(next()).toHaveBeenCalledWith("./next.html");
});

it("counts one answer once when the learner selects Next twice", async () => {
	const page = await open(
		lesson(fillBlank, rule('block:sky.result is "correct"', "add score + 1")),
	);
	await page.submit("blue");
	next();
	next();
	expect(score()).toBe(1);
});

it("counts once a condition that turns true only when the learner selects Next", async () => {
	const page = await open(
		lesson(
			fillBlank,
			rule('path is "expert"', "add score + 10"),
			rule('block:sky.result is "correct"', 'set path = "expert"'),
		),
	);
	await page.submit("blue");
	expect(score()).toBe(0);
	next();
	expect(score()).toBe(10);
	next();
	expect(score()).toBe(10);
});

it("jumps from a reopened page whose saved answer meets the condition", async () => {
	const course = lesson(fillBlank, rule('block:sky.result is "correct"', "jump @target"));
	const first = await open(course);
	await first.submit("blue");
	expect(next()).toHaveBeenCalledWith("./target.html");
	close();
	await open(course);
	expect(next()).toHaveBeenCalledWith("./target.html");
});

it("saves nothing extra for a page without add or subtract", async () => {
	const page = await open(
		lesson(rating, rule("block:sure.ratingScore >= 3", 'set path = "expert"')),
	);
	await page.rate("4");
	expect(JSON.parse(saved ?? "{}")).toEqual({
		v: { path: "expert" },
		learnerTracking: { page: { visitCount: 1 } },
	});
	assert(writes > 0);
});

it("saves one short entry for each counting rule", async () => {
	const page = await open(
		lesson(fillBlank, rule('block:sky.result is "correct"', "add score + 1")),
	);
	await page.submit("blue");
	const { r } = JSON.parse(saved ?? "{}");
	expect(Object.values(r)).toEqual([1]);
	expect(JSON.stringify(r)).toHaveLength(18);
});
