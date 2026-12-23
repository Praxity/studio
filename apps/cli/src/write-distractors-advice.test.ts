import { readLesson } from "@praxity/grammar";
import { expect, it } from "vitest";
import { stagedAnswerOutputInvariant } from "../../../packages/export-pipeline/tests/fixtures/staged-answer-output";
import {
	locales,
	source,
} from "../../../packages/export-pipeline/tests/fixtures/write-distractors-course";
import { checkCourseAccessibility } from "./main/accessibility/checker";

it.each(locales)("advice for every placement carries no hidden author text in %s", (locale) => {
	const read = readLesson(source(locale));
	const advice = checkCourseAccessibility(
		read.pages,
		undefined,
		new Map(read.pages.map((page) => [page.id, { read }])),
	);
	const bytes = JSON.stringify(advice);
	expect(bytes).toContain("This wrong option matches the right answer. Review it.");
	stagedAnswerOutputInvariant("WD").assertOutput(`${locale}/check-advice`, Buffer.from(bytes));
	expect(advice.issues).toContainEqual(
		expect.objectContaining({ rule: "write-distractors-author-right" }),
	);
});
