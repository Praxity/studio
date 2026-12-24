import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readLesson } from "@praxity/grammar";
import { expect, it } from "vitest";
import { checkCourseAccessibility, collectAllBlocksDeep } from "../checker";

it("checks converted containers and assessments without losing the authored question", () => {
	const source = readFileSync(
		resolve(import.meta.dirname, "../../../../../../docs/test-fixtures/cutover-coverage.md"),
		"utf8",
	);
	const lesson = readLesson(source);
	expect(lesson.diagnostics).toEqual([]);
	const blocks = collectAllBlocksDeep(lesson.blocks);
	expect(blocks.map((block) => block.type)).toEqual(
		expect.arrayContaining(["accordion", "tabs", "assessmentGroup", "assessment"]),
	);
	const question = blocks.find(
		(block) => block.type === "assessment" && block.data.assessmentType === "choice",
	);
	expect(question?.data).toMatchObject({
		stem: [{ data: { content: "<p>Which action helps?</p>" } }],
		scored: true,
		points: 2,
	});
	const report = checkCourseAccessibility(lesson.pages);
	expect(report.issues.filter((issue) => issue.rule === "image-alt")).toEqual([]);
});

it("finds nothing to report in a sound lesson", () => {
	const lesson = readLesson(`---
title: Safety
---
# Before you start

Read the plan on the wall.

## Find the exit

::: choice Which action comes first? {level=5}
(x) Stop work
( ) Keep working
:::

::: accordion {level=3}
:: Why it matters
Stopping prevents injuries.
:: Who decides
Anyone can stop the work.
:::

::: table
title: Exits by floor
| Floor | Exit |
| --- | --- |
| One | North door |
:::

::: match Pair each alarm with its action
- Bell -> Leave
- Siren -> Stay
:::

::: order Put the steps in order
1. Stop
2. Leave
:::

::: free-response What would you do next?
:::
`);
	expect(lesson.errors).toEqual([]);
	expect(checkCourseAccessibility(lesson.pages).issues).toEqual([]);
});
