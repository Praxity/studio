import { validateContent } from "learning-patterns/patterns/self-check/logic.js";
import { expect, it, vi } from "vitest";
import {
	lessonErrorMessage,
	readLesson,
	readSelfCheckContent,
	SelfCheckContentError,
} from "../src/index";

vi.mock("learning-patterns/patterns/self-check/logic.js", async (importOriginal) => {
	const library =
		await importOriginal<typeof import("learning-patterns/patterns/self-check/logic.js")>();
	return { ...library, validateContent: vi.fn(library.validateContent) };
});

const errors = (text: string, lang: "en" | "fr" = "en") =>
	readLesson(text, {
		formatMessage: ({ key, args }) =>
			lessonErrorMessage(key.replace("grammar.v4.", ""), lang, args) ?? key,
	}).errors.map((error) => ({ message: error.message, line: error.line }));
const source = (evidence: string) =>
	`# P\n::: self-check Task\nmodel: Model\n:: Criterion\nmissed: Hint\nevidence: ${evidence}\n:::\n`;

it("reports a library refusal no other diagnostic covers", () => {
	vi.mocked(validateContent).mockImplementationOnce(() => {
		throw new Error("Invalid parts[0].label: a rule this host doesn't know");
	});
	expect(errors(source("Model"))).toEqual([
		{
			message:
				"Studio can’t use the content of this self-check. Check the task, the model answer and the criteria.",
			line: 2,
		},
	]);
});

it("names the evidence and model parts in French", () => {
	expect(errors(source("Missing"), "fr")).toEqual([
		{
			message:
				"Le texte «\u00a0evidence:\u00a0» doit apparaître une seule fois dans le texte «\u00a0model:\u00a0». Copiez-le mot pour mot.",
			line: 6,
		},
	]);
});

it("does not forward a library error or its cause from author content access", () => {
	const lesson = readLesson(source("Model"));
	const block = lesson.pages[0].blocks.find((block) => block.type === "selfCheck");
	if (!block) throw new Error("Missing self-check fixture");
	vi.mocked(validateContent).mockImplementationOnce(() => {
		throw new Error("Library failure with MODELMARK, HINTMARK and LABELMARK", {
			cause: "EVIDMARK",
		});
	});
	try {
		readSelfCheckContent(lesson, block.id);
		throw new Error("Expected accessor refusal");
	} catch (error) {
		expect(error).toBeInstanceOf(SelfCheckContentError);
		expect(error).toMatchObject({
			code: "self-check-content-invalid",
			message: "self-check-content-invalid",
		});
		expect(error).not.toHaveProperty("cause");
		expect(JSON.stringify(error)).not.toMatch(/MODELMARK|HINTMARK|LABELMARK|EVIDMARK/);
	}
});
