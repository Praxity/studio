// @vitest-environment jsdom
import { readLesson } from "@praxity/grammar";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import { expect, it } from "vitest";
import { initDomLogicRuntime } from "../../shared-blocks/src/logic/dom-logic-runtime";
import { compileDocument } from "../src/preview/compile-page.ts";
import { createCourseContext } from "../src/preview/course-context.ts";
import { compilerIslandAssets } from "./fixtures/page-compiler.ts";

const question = "::: choice Ready? {required}\n(x) Yes\n( ) No\n:::\n";

it.each([
	["hides its title", `# Next {hideTitle}\n\nAfter\n\n${question}`],
	["starts with a group", `# Practice\n\n::: group Practice {level=1}\n${question}:::\n\nAfter\n`],
	["shows its title", `# Next\n\nAfter\n\n${question}`],
])("keeps a hidden section on its own slide when the next slide %s", async (_name, next) => {
	const { blocks } = readLesson(`# First\n\nBefore\n\n## Extra {hide}\n\nSECRET\n\n${next}`);
	const context = await createCourseContext({
		id: "slides",
		title: "Slides",
		sourceLocale: "en",
		moduleDeck: {},
		htmlOutput: { islandAssets: compilerIslandAssets },
		content: splitBlocksIntoPages(blocks, "Lesson", { lessonId: "lesson" }),
	});
	const { html } = compileDocument(context, context.documents[0].slug);
	const page = new DOMParser().parseFromString(html, "text/html");
	const config = JSON.parse(page.getElementById("praxity-config")?.textContent ?? "{}");
	document.body.replaceChildren(...page.querySelectorAll("main"));
	const runtime = initDomLogicRuntime(config);
	const shown = [...document.querySelectorAll("[data-deck-slide] [data-block-id]")]
		.filter((element) => !element.closest("[hidden]"))
		.map((element) => element.textContent ?? "")
		.join(" ");
	runtime?.destroy();
	expect(shown).toContain("Before");
	expect(shown).toContain("Ready?");
	expect(shown).toContain("After");
	expect(shown).not.toContain("SECRET");
});
