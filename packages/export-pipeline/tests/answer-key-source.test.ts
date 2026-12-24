// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readLesson } from "@praxity/grammar";
import { afterEach, expect, it, vi } from "vitest";
import { initAssessmentGroups } from "../../shared-blocks/src/viewer/assessment-group-runtime";
import { type CourseConfig, renderPageContent } from "../src/html-gen";

const testDir = path.dirname(fileURLToPath(import.meta.url));

afterEach(() => {
	document.documentElement.classList.remove("prx-review-answers");
	document.head.replaceChildren();
	document.body.replaceChildren();
});

function render(body: string, reviewMode = true) {
	const read = readLesson(`# Practice {hideTitle}\n\n${body}`);
	expect(read.diagnostics).toEqual([]);
	const [page] = read.pages;
	if (!page) throw new Error("Expected a page");
	const config: CourseConfig = {
		id: "answer-key-source",
		title: "Answer key source",
		sourceLocale: "en",
		totalPages: 1,
		pages: [page],
		reviewMode,
	};
	const root = document.createElement("main");
	root.innerHTML = renderPageContent(config, page, new Set(["assessment"]));
	return { root, blocks: page.blocks };
}

const keyText = (root: HTMLElement) =>
	[...root.querySelectorAll("[data-praxity-answer-key]")].map((key) =>
		key.textContent?.replace(/\s+/g, " ").trim(),
	);

const choice = (stem: string) => `::: choice ${stem}\n(x) Yes\n( ) No\n:::\n`;

it.each([
	["accordion", `::: accordion\n:: First\n${choice("Nested question")}:: Second\nText\n:::\n`],
	["tabs", `::: tabs\n:: First\n${choice("Nested question")}:: Second\nText\n:::\n`],
	["sequence", `::: sequence\n:: First\n${choice("Nested question")}:: Second\nText\n:::\n`],
	["columns", `::: columns\n:: First\n${choice("Nested question")}:: Second\nText\n:::\n`],
	[
		"card front",
		`::: cards Terms\n:: Card\n${choice("Front question")}::: back\nBack text\n:::\n:::\n`,
	],
	[
		"card back",
		`::: cards Terms\n:: Card\nFront text\n::: back\n${choice("Back question")}:::\n:::\n`,
	],
])("puts one key right after a choice inside %s in review HTML only", (_container, body) => {
	const { root } = render(body);
	const questions = root.querySelectorAll('[data-block-type="assessment"]');
	const keys = root.querySelectorAll("[data-praxity-answer-key]");
	expect(questions).toHaveLength(1);
	expect(keys).toHaveLength(1);
	expect(keys[0]?.previousElementSibling).toBe(questions[0]);
	expect(render(body, false).root.querySelector("[data-praxity-answer-key]")).toBeNull();
});

it("shows only the key of the question the pick-one group has selected", async () => {
	const { root, blocks } = render(
		`::: group Pick one {mode=oneOf}\n${choice("First question")}${choice("Second question")}:::\n`,
	);
	const style = document.createElement("style");
	style.textContent = readFileSync(
		path.resolve(testDir, "../template/review-comments.css"),
		"utf8",
	);
	document.head.append(style);
	document.body.append(root);
	const keys = [...root.querySelectorAll("[data-praxity-answer-key]")];
	const shown = () => keys.map((key) => getComputedStyle(key).display !== "none");
	expect(shown()).toEqual([false, false]);
	document.documentElement.classList.add("prx-review-answers");
	expect(shown()).toEqual([true, false]);
	const dispose = initAssessmentGroups({ root, blocks });
	try {
		const picker = [...root.querySelectorAll<HTMLInputElement>(".praxity-ag-radio")];
		expect(picker).toHaveLength(2);
		await vi.waitFor(() => expect(picker[1]?.disabled).toBe(false));
		picker[1]?.click();
		expect(shown()).toEqual([false, true]);
		picker[0]?.click();
		expect(shown()).toEqual([true, false]);
	} finally {
		dispose();
	}
});

it.each([
	{
		name: "explicit incorrect feedback that one wrong option repeats",
		source:
			"::: choice Which city is the capital? {dontKnow=false}\nincorrect: Read the explanation.\n(x) Paris\n( ) Lyon\nfeedback: Read the explanation.\n( ) Marseille\n:::\n",
		key: "Answer key Paris: Best answer Lyon: Not the best answer Read the explanation. Marseille: Not the best answer Not the best answer: Read the explanation.",
	},
	{
		name: "incorrect feedback promoted from one wrong option",
		source:
			"::: choice Which city is the capital? {dontKnow=false}\n(x) Paris\n( ) Lyon\nfeedback: Read the explanation.\n( ) Marseille\n:::\n",
		key: "Answer key Paris: Best answer Lyon: Not the best answer Read the explanation. Marseille: Not the best answer",
	},
	{
		name: "result feedback promoted from the options",
		source:
			"::: choice Pick one\n(x) Yes\nfeedback: Yes because.\n( ) No\nfeedback: No because.\n( ) Maybe\n:::\n",
		key: "Answer key Yes: Best answer Yes because. No: Not the best answer No because. Maybe: Not the best answer",
	},
	{
		name: "whole-question feedback for the wrong option without its own",
		source:
			"::: choice Pick one\nfeedback: See the guide.\n(x) Yes\nfeedback: Yes because.\n( ) No\nfeedback: No because.\n( ) Maybe\n:::\n",
		key: "Answer key Yes: Best answer Yes because. No: Not the best answer No because. Maybe: Not the best answer Not the best answer: See the guide.",
	},
	{
		name: "multiple-answer correct feedback that one correct option repeats",
		source:
			"::: choice Which colours are primary?\ncorrect: Red is primary.\n[x] Red\nfeedback: Red is primary.\n[x] Blue\n[ ] Green\n:::\n",
		key: "Answer key Red: Best answer Red is primary. Blue: Best answer Green: Not the best answer",
	},
])("shows result feedback in the key when some answer gets it: $name", ({ source, key }) => {
	expect(keyText(render(source).root)).toEqual([key]);
});
