import { describe, expect, it } from "vitest";
import { readLesson } from "../src/read-lesson";

describe("question and option feedback placement", () => {
	it("keeps named question parts separate from adjacent option feedback", () => {
		const lesson = readLesson(
			"# Page\n::: choice Q\nfeedback: Generic\ncorrect: Right\nincorrect: Wrong\n(x) Yes\nfeedback: Option right\n( ) No\nfeedback: Option wrong\n:::\n",
		);
		expect(lesson.errors).toEqual([]);
		const choice = lesson.tree.root.children[0].children.find((n) => n.type === "choice");
		expect(choice?.children.filter((n) => n.kind === "part").map((n) => n.name)).toEqual([
			"feedback",
			"correct",
			"incorrect",
		]);
		expect(
			choice?.children.filter((n) => n.kind === "option").map((n) => n.children[0].value?.value),
		).toEqual(["Option right", "Option wrong"]);
		expect(lesson.blocks.find((b) => b.type === "assessment")?.data.feedback).toMatchObject({
			correct: [{ data: { content: "<p>Right</p>" } }],
			incorrect: [{ data: { content: "<p>Wrong</p>" } }],
		});
	});
	it("uses generic feedback for both results with distinct child IDs", () => {
		const lesson = readLesson("# Page\n::: choice Q\nfeedback: Generic\n(x) Yes\n( ) No\n:::\n");
		expect(lesson.errors).toEqual([]);
		const feedback = lesson.blocks.find((b) => b.type === "assessment")?.data.feedback as {
			correct: { id: string; data: { content: string } }[];
			incorrect: { id: string; data: { content: string } }[];
		};
		expect(feedback.correct[0].data.content).toBe("<p>Generic</p>");
		expect(feedback.incorrect[0].data.content).toBe("<p>Generic</p>");
		expect(feedback.correct[0].id).not.toBe(feedback.incorrect[0].id);
	});
	it("adds whole-question feedback beside option copies without changing any node ID", () => {
		let next = 0;
		const lesson = readLesson(
			"# Page\n::: choice Q\nfeedback: Generic\n(x) Yes\nfeedback: Option right\n( ) No\nfeedback: Option wrong\n( ) Maybe\n:::\n",
			{ ids: () => `id-${next++}` },
		);
		expect(
			[...lesson.nodes.values()].map(({ id, node, role }) => [
				id,
				node.kind,
				role ?? null,
				node.span.start,
			]),
		).toEqual([
			["id-0", "page", null, 0],
			["id-1", "page", "title", 0],
			["id-2", "block", "stem", 7],
			["id-3", "part", "correct", 46],
			["id-4", "part", "incorrect", 76],
			["id-5", "option", null, 38],
			["id-6", "option", null, 69],
			["id-7", "option", null, 99],
			["id-8", "block", null, 7],
			["id-9", "part", "option-feedback", 46],
			["id-10", "part", "option-feedback", 76],
			["id-11", "part", "option-feedback", 20],
		]);
		expect(lesson.blocks.find((b) => b.type === "assessment")?.data).toMatchObject({
			_genericFeedback: "fallback",
			feedback: { fallback: [{ id: "id-4:fallback", data: { content: "<p>Generic</p>" } }] },
		});
	});
	it.each([
		["(x) Yes\nfeedback: Option right\n( ) No\n", "incorrect"],
		["( ) Tea\nfeedback: Own\n( ) Water\n", "correct"],
	])("leaves out whole-question feedback that no answer can show (%j)", (options, result) => {
		const lesson = readLesson(
			`# Page\n::: choice Q\nfeedback: Generic\n${result}: Written\n${options}:::\n`,
		);
		const data = lesson.blocks.find((b) => b.type === "assessment")?.data;
		expect(JSON.stringify(data)).toContain("Written");
		expect(JSON.stringify(data)).not.toContain("Generic");
	});
	it("stores whole-question feedback once when one result already holds it", () => {
		const lesson = readLesson(
			"# Page\n::: choice Q\nfeedback: Generic\n(x) Yes\n( ) No\nfeedback: Option wrong\n:::\n",
		);
		const data = lesson.blocks.find((b) => b.type === "assessment")?.data;
		expect(data?._genericFeedback).toBe("correct");
		expect(JSON.stringify(data).match(/Generic/g)).toHaveLength(1);
	});
	it.each(["immediate", "after-submit", "after-all", "never", "deferred"])(
		"does not publish legacy timing %s as feedback",
		(timing) => {
			const lesson = readLesson(
				`# Page\n::: choice Q\nfeedback: ${timing}\n(x) Yes\n( ) No\n:::\n`,
			);
			expect(lesson.errors).toEqual([]);
			const data = lesson.blocks.find((b) => b.type === "assessment")?.data;
			expect(data?.feedback).toEqual({});
			expect(data?.feedbackEnabled).toBe(timing === "never" ? false : undefined);
			const withOption = readLesson(
				`# Page\n::: choice Q\nfeedback: ${timing}\n(x) Yes\n( ) No\nfeedback: Own\n( ) Maybe\n:::\n`,
			);
			expect(
				withOption.blocks.find((b) => b.type === "assessment")?.data.feedback,
			).not.toHaveProperty("fallback");
		},
	);
	it.each(["feedback", "correct", "incorrect"])("refuses detached or late question %s", (name) => {
		const lesson = readLesson(`# Page\n::: choice Q\n(x) Yes\n\n${name}: Late\n( ) No\n:::\n`);
		expect(lesson.hasErrors).toBe(true);
		expect(lesson.errors.some((e) => e.line === 5)).toBe(true);
	});
	it.each([2, 3, 4])("accepts stats columns %s", (columns) => {
		expect(
			readLesson(`# Page\n::: stats {columns=${columns}}\n| 3 | Examples |\n:::\n`).errors,
		).toEqual([]);
	});
	it.each([0, 1, 5, 2.5])("rejects stats columns %s", (columns) => {
		expect(
			readLesson(`# Page\n::: stats {columns=${columns}}\n| 3 | Examples |\n:::\n`).hasErrors,
		).toBe(true);
	});
});
