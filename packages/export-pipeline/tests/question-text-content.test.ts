import { readLesson } from "@praxity/grammar";
import {
	choiceContentSignature,
	choiceStateQuestion,
} from "@praxity/shared-blocks/assessment-choice";
import {
	prepareAssessmentContent,
	prepareAssessmentDescriptionHtml,
} from "@praxity/shared-blocks/assessment-content";
import { restoreChoiceAssessmentState } from "@praxity/shared-blocks/choice-learner-state";
import { adaptGrammarPreviewBlocks } from "@praxity/shared-blocks/grammar-adapter";
import type { AssessmentBlockData } from "@praxity/shared-blocks/types";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { renderBlockHtml } from "../src/render-block-html.ts";

const ANSWERS = {
	choice: "(x) One\n( ) Two",
	match: "- One -> A\n- Two -> B",
	order: "1. One\n2. Two",
	categorize: ":: First\n- One\n:: Second\n- Two",
	matrix: "1. Low\n2. High\n- Statement",
	hotspot: "![Dial](/assets/dial.png)\n- One {x=5 y=5 correct}",
	rating: "1. Low\n2. High",
};
const QUESTIONS = Object.entries(ANSWERS);
const CODE = "if (a < b && ok) {\n\trun(`x`);\n}";

function question(type: string, text: string, answers: string) {
	const lesson = readLesson(
		`---\ntitle: T\n---\n\n# Page\n\n::: ${type} What happens?\n${text}\n${answers}\n:::\n`,
	);
	expect(lesson.diagnostics).toEqual([]);
	const block = adaptGrammarPreviewBlocks(lesson.blocks).find((candidate) =>
		["assessment", "rating"].includes(candidate.type),
	);
	if (!block) throw new Error("expected a question");
	const page = new JSDOM(renderBlockHtml(block)).window.document;
	const views = [page.querySelector(".praxity-assessment-description")];
	if (block.type === "assessment") {
		const { descriptionHtml } = prepareAssessmentContent(
			block.data as unknown as AssessmentBlockData,
			"Question",
		);
		views.push(
			new JSDOM(prepareAssessmentDescriptionHtml(descriptionHtml, "Equation")).window.document.body,
		);
	}
	return { page, views };
}

it("restores a choice answer saved before its code, math and image were shown", () => {
	const data = {
		assessmentType: "choice",
		gradingMode: "none",
		stem: [{ id: "stem", type: "text", data: { content: "<p>What does it print?</p>" } }],
		description: [
			{ id: "lead", type: "text", data: { content: "<p>Read the code.</p>" } },
			{ id: "code", type: "code", data: { code: "print(1 < 2)", language: "python" } },
			{ id: "math", type: "equation", data: { latex: "x^2" } },
			{ id: "image", type: "image", data: { src: "/assets/valve.png", alt: "Valve" } },
		],
		response: {
			type: "choice",
			selectionMode: "single",
			options: [
				{ id: "a", label: "True", isCorrect: true },
				{ id: "b", label: "False" },
			],
		},
	} as unknown as AssessmentBlockData;
	const saved = {
		version: 1,
		kind: "assessment",
		assessmentType: "choice",
		answer: ["a"],
		attemptCount: 1,
		checked: true,
		correct: true,
		completed: true,
		interacted: true,
		contentSignature: "s96:eYLsK_DUQDv_lKlw",
	};
	const facts = {
		question: choiceStateQuestion(data, false),
		signature: choiceContentSignature(data, false),
	};
	expect(restoreChoiceAssessmentState(saved, facts)).toEqual({
		status: "current",
		current: saved,
		history: [],
	});
});

describe("content in a question's text", () => {
	it.each(QUESTIONS)("shows a code fence in a %s question", (type, answers) => {
		const { views } = question(type, `Read the code.\n\`\`\`js\n${CODE}\n\`\`\``, answers);
		for (const view of views) {
			expect(view?.textContent).toContain("Read the code.");
			expect(view?.querySelector("pre > code")?.textContent).toBe(CODE);
		}
	});

	it.each(QUESTIONS)("shows display math in a %s question", (type, answers) => {
		const { views } = question(
			type,
			"Read the formula.\n$$\n\\begin{align}\na &< \\frac{1}{2}\n\\end{align}\n$$",
			answers,
		);
		for (const view of views) {
			const region = view?.querySelector('.praxity-block-equation > [role="group"][tabindex="0"]');
			expect(region?.getAttribute("aria-label")).toBe("Equation");
			expect(region?.querySelectorAll('math[display="block"] mfrac')).toHaveLength(1);
			expect(view?.querySelector("span div")).toBeNull();
			expect(view?.querySelector(".katex-error")).toBeNull();
		}
	});

	it.each(QUESTIONS.filter(([type]) => ["choice", "match", "order", "categorize"].includes(type)))(
		"shows an image in a %s question",
		(type, answers) => {
			const { views } = question(
				type,
				'Look.\n\n![The "main" valve](/assets/valve.png)\n',
				answers,
			);
			for (const view of views) {
				const image = view?.querySelector("img");
				expect(image?.getAttribute("src")).toBe("/assets/valve.png");
				expect(image?.getAttribute("alt")).toBe('The "main" valve');
			}
		},
	);

	it.each([
		["order", ANSWERS.order],
		["rating", ANSWERS.rating],
	])("shows a bulleted list in a %s question", (type, answers) => {
		const { views } = question(type, "Think of:\n\n- cost\n- time\n", answers);
		for (const view of views)
			expect(Array.from(view?.querySelectorAll("li") ?? [], (item) => item.textContent)).toEqual([
				"cost",
				"time",
			]);
	});

	it("shows a rating's text and names it as the scale's description", () => {
		const { page } = question("rating", "Think about **last week**.", ANSWERS.rating);
		const scale = page.querySelector("fieldset");
		const description = page.getElementById(scale?.getAttribute("aria-describedby") ?? "");
		expect(description?.textContent).toBe("Think about last week.");
		expect(description?.querySelector("strong")?.textContent).toBe("last week");
		expect(scale?.querySelector("legend")?.textContent).toBe("What happens?");
	});
});
