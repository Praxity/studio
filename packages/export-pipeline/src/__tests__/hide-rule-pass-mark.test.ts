import { readLesson, readSelfCheckContent } from "@praxity/grammar";
import { flattenLogicBlocks } from "@praxity/shared-blocks/logic/flatten-blocks";
import { describe, expect, it } from "vitest";
import {
	assertCoursePublication,
	type CourseExportInput,
	HiddenPassMarkQuestionError,
	preparePublicationContext,
	selfCheckContentInput,
} from "../build";

const rating = "::: rating Sure? {name=sure}\n1. Low\n2. High\n:::\n";
const list = "::: checklist {name=list}\n- [ ] Read it\n- [ ] Sign it\n:::\n";
const selfCheck =
	"::: self-check Explain why. {name=why}\nmodel: It is safer.\n:: Reason\nmissed: Give the reason.\n:::\n";
const cards =
	"::: cards {name=deck layout=grid}\n:: One\nFront.\n::: back\nBack.\n:::\n:: Two\nFront.\n::: back\nBack.\n:::\n:::\n";
const question = (name: string, settings = "scored") =>
	`::: choice ${name}? {name=${name} ${settings}}\n(x) Yes\n( ) No\n:::\n`;
const group = (...questions: string[]) =>
	`::: group Check {name=check}\n${questions.join("")}:::\n`;
const rule = (condition: string, action = "hide @quiz") =>
	`::: rule\nif: ${condition}\nthen: ${action}\n:::\n`;
const low = "@sure.value is 1";

function course(source: string): CourseExportInput {
	const read = readLesson(
		`---\nvariables:\n  ready: false\n---\n${source.startsWith("# ") ? "" : "# Page\n\n"}${source}`,
	);
	expect(read.errors).toEqual([]);
	return {
		id: "course",
		title: "Course",
		sourceLocale: "en",
		passingScore: 0.8,
		content: read.pages,
		selfCheckContents: flattenLogicBlocks(read.blocks)
			.filter((block) => block.type === "selfCheck")
			.map((block) => selfCheckContentInput(block.id, readSelfCheckContent(read, block.id))),
	};
}

describe("a pass mark and a rule that hides scored questions", () => {
	it.each([
		["a question", rating + question("quiz") + rule(low)],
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
			"a question after a right answer to another",
			question("first", "") + question("quiz") + rule("@first.isCorrect is true"),
		],
		[
			"a question after a wrong answer to another that allows one try",
			question("first") + question("quiz") + rule('@first.result isNot "correct"'),
		],
		[
			"a question until its own answer, which it never gets",
			question("quiz") + rule("@quiz.isCompleted is false"),
		],
		[
			"a question on either of two conditions",
			`${rating}${question("quiz")}::: rule\nif: @quiz.isCompleted is true\nor: ${low}\nthen: hide @quiz\n:::\n`,
		],
		[
			"a question until something on another page, which rules can't read",
			`# One\n\n${question("first")}\n# Two\n\n${question("quiz")}${rule("@first.isCompleted isNot true")}`,
		],
	])("refuses to publish when it hides %s", async (_name, source) => {
		const input = course(source);
		await expect(assertCoursePublication(input)).rejects.toThrow(HiddenPassMarkQuestionError);
		await expect(preparePublicationContext(input)).resolves.toBeDefined();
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
				rule("@sure.value is 2", "hide @second"),
		],
		["the question goes once it is answered", question("quiz") + rule("@quiz.isCorrect is true")],
		[
			"the question goes after a wrong answer",
			question("quiz") + rule('@quiz.result is "incorrect"'),
		],
		[
			"the rule also needs the question answered",
			`${rating}${question("quiz")}::: rule\nif: @quiz.isCompleted is true\nand: ${low}\nthen: hide @quiz\n:::\n`,
		],
		["it waits for a checklist", list + question("quiz") + rule("@list.isCompleted is false")],
		["it waits for a number of ticks", list + question("quiz") + rule("@list.completedCount < 2")],
		["it waits for a rating", rating + question("quiz") + rule("@sure.value is 0")],
		["it waits for cards", cards + question("quiz") + rule("@deck.flippedPercentage < 100")],
		[
			"it waits for an answer to another question",
			question("first") + question("quiz") + rule("@first.result isEmpty"),
		],
		[
			"it waits for a right answer with no limit on tries",
			question("first", "") + question("quiz") + rule('@first.result isNot "correct"'),
		],
		[
			"it waits for a self-check on another page",
			`# One\n\n${selfCheck}\n# Two\n\n${question("quiz")}${rule("@why.isCompleted isNot true")}`,
		],
		[
			"it waits for a variable that another rule sets",
			list +
				question("quiz") +
				rule("@list.isCompleted is true", "set ready = true") +
				rule("ready is false"),
		],
		[
			"the rule reads a question on another page, so it never runs",
			`# One\n\n${question("first")}\n# Two\n\n${question("quiz")}${rule("@first.isCorrect is true")}`,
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
	])("publishes when %s", async (_name, source) => {
		await expect(assertCoursePublication(course(source))).resolves.toBeUndefined();
	});

	it("publishes a course without a pass mark", async () => {
		const input = { ...course(rating + question("quiz") + rule(low)), passingScore: undefined };
		await expect(assertCoursePublication(input)).resolves.toBeUndefined();
	});
});
