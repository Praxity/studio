// @vitest-environment jsdom
import { readLesson } from "@praxity/grammar";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import { expect, it } from "vitest";
import { initDomLogicRuntime } from "../../shared-blocks/src/logic/dom-logic-runtime";
import { compileDocument } from "../src/preview/compile-page.ts";
import { createCourseContext } from "../src/preview/course-context.ts";
import { compilerIslandAssets } from "./fixtures/page-compiler.ts";

const source = `---
variables:
  attempts: 2
  score: 0
---
# Start

Text.

::: rule
if: attempts isAnyOf 1, 2
then: add score + 3
:::

# Result

You have {{score}} points.
`;

it("shows the learner's value on a later page that has no rule", async () => {
	localStorage.clear();
	const lesson = readLesson(source);
	expect(lesson.diagnostics).toEqual([]);
	const context = await createCourseContext({
		id: "score",
		title: "Score",
		sourceLocale: "en",
		htmlOutput: { islandAssets: compilerIslandAssets },
		content: splitBlocksIntoPages(lesson.blocks, "Lesson"),
	});
	const visit = (index: number) => {
		const { html } = compileDocument(context, context.documents[index].slug);
		const page = new DOMParser().parseFromString(html, "text/html");
		document.body.innerHTML = page.body.innerHTML;
		if (page.documentElement.dataset.praxityIslands?.split(",").includes("logic"))
			initDomLogicRuntime(
				JSON.parse(page.getElementById("praxity-config")?.textContent ?? "{}"),
			)?.destroy();
		return document.querySelector('[data-mention="variable:score"]')?.textContent;
	};
	expect(visit(1)).toBe("0");
	visit(0);
	expect(visit(1)).toBe("3");
});
