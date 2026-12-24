import { readLesson } from "@praxity/grammar";
import { describe, expect, it } from "vitest";
import { collectRequiredAssessmentIds } from "../html-gen";

const rating = "::: rating Sure? {name=sure}\n1. Low\n2. High\n:::\n";
const question = (name: string, settings = "scored") =>
	`::: choice ${name}? {name=${name} ${settings}}\n(x) Yes\n( ) No\n:::\n`;
const group = (...questions: string[]) =>
	`::: group Check {name=check}\n${questions.join("")}:::\n`;
const rule = (condition: string, action: string) =>
	`::: rule\nif: ${condition}\nthen: ${action}\n:::\n`;
const low = "block:sure.value is 1";

function lesson(source: string) {
	const read = readLesson(`# Page\n\n${source}`);
	expect(read.errors).toEqual([]);
	const id = (type: string, name?: string) =>
		read.pages[0].blocks.find(
			(block) => block.type === type && (!name || block.name === name || block.data.name === name),
		)?.id;
	return { pages: read.pages, id };
}

describe("a pass mark and a rule that hides scored questions", () => {
	it.each([
		["a question", rating + question("quiz") + rule(low, "hide @quiz")],
		["one of its targets", rating + question("quiz") + rule(low, "hide @sure, @quiz")],
		[
			"its section",
			`${rating}## Part {name=part}\n\n${question("quiz")}${rule(low, "hide @part")}`,
		],
		[
			"the accordion around it",
			`${rating}::: accordion {name=panels}\n:: Panel\n${question("quiz")}:::\n${rule(low, "hide @panels")}`,
		],
		[
			"the only scored question of a group",
			rating + group(question("first", ""), question("second")) + rule(low, "hide @second"),
		],
		[
			"every scored question of a group",
			rating + group(question("first"), question("second")) + rule(low, "hide @first, @second"),
		],
		[
			"every scored question of a group, in two rules on one condition",
			rating +
				group(question("first"), question("second")) +
				rule(low, "hide @first") +
				rule(low, "hide @second"),
		],
		[
			"a question after another question's answer",
			question("first", "") +
				question("second") +
				rule("block:first.isCorrect is true", "hide @second"),
		],
		[
			"a question until its own answer, which it never gets",
			question("quiz") + rule("block:quiz.isCompleted is false", "hide @quiz"),
		],
		[
			"a question on either of two conditions",
			rating +
				question("quiz") +
				`::: rule\nif: block:quiz.isCompleted is true\nor: ${low}\nthen: hide @quiz\n:::\n`,
		],
	])("refuses when it hides %s", (_name, source) => {
		const { pages } = lesson(source);
		const refused = () => collectRequiredAssessmentIds(pages, "passingScore");
		expect(refused).toThrow("so the course could end without a pass or fail");
		const rules = pages[0].blocks.filter((block) => block.type === "logic").map(({ id }) => id);
		expect(refused).toThrow(new RegExp(`rule "(${rules.join("|")})"`));
	});

	it.each([
		[
			"one scored question of a group stays",
			rating + group(question("first"), question("second")) + rule(low, "hide @second"),
		],
		[
			"opposite rules each leave one scored question in a group",
			rating +
				group(question("first"), question("second")) +
				rule(low, "hide @first") +
				rule("block:sure.value is 2", "hide @second"),
		],
		[
			"the question goes once it is answered",
			question("quiz") + rule("block:quiz.isCorrect is true", "hide @quiz"),
		],
		[
			"the question goes after a wrong answer",
			question("quiz") + rule('block:quiz.result is "incorrect"', "hide @quiz"),
		],
		[
			"the question waits for an activity",
			"::: checklist {name=list}\n- [ ] Read it\n:::\n" +
				question("quiz") +
				rule("block:list.isCompleted is false", "hide @quiz"),
		],
		[
			"the rule also needs the question answered",
			rating +
				question("quiz") +
				`::: rule\nif: block:quiz.isCompleted is true\nand: ${low}\nthen: hide @quiz\n:::\n`,
		],
		[
			"the group's questions stay on the page",
			rating + group(question("quiz")) + rule(low, "hide @check"),
		],
		[
			"the question is optional",
			rating +
				question("quiz") +
				question("extra", "scored required=false") +
				rule(low, "hide @extra"),
		],
		[
			"the question isn't scored",
			rating + question("quiz") + question("poll", "") + rule(low, "hide @poll"),
		],
		["the rule only shows", rating + question("quiz") + rule(low, "show @quiz")],
	])("accepts when %s", (_name, source) => {
		expect(collectRequiredAssessmentIds(lesson(source).pages, "passingScore")).toHaveLength(1);
	});

	it("leaves courses without a pass mark alone", () => {
		const { pages, id } = lesson(rating + question("quiz") + rule(low, "hide @quiz"));
		expect(collectRequiredAssessmentIds(pages)).toEqual([id("assessment", "quiz")]);
	});
});
