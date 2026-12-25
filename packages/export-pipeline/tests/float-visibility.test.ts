// @vitest-environment jsdom
import { practiceAdmissionDiagnostics, readLesson } from "@praxity/grammar";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import { afterEach, expect, it } from "vitest";
import { initDomLogicRuntime } from "../../shared-blocks/src/logic/dom-logic-runtime";
import { compileDocument } from "../src/preview/compile-page.ts";
import { createCourseContext } from "../src/preview/course-context.ts";
import { compilerIslandAssets } from "./fixtures/page-compiler.ts";

let runtime: ReturnType<typeof initDomLogicRuntime> = null;
afterEach(() => {
	runtime?.destroy();
	runtime = null;
	document.body.replaceChildren();
});

const float = (image: string, body: string) =>
	`::: float {side=left}\n![Boat](/assets/boat.png)${image}\n\n${body}\n:::\n\n`;
const rule = (action: string) => `::: rule\nif: on is 1\nthen: ${action}\n:::\n\n`;
const underHeading = (settings: string) =>
	`## Boats {${settings}}\n\n${float("", "### Sub\n\nBeside.")}## Next\n\nAfter.\n\n`;
const inside = (image: string, text = image) =>
	float(`{size=small ${image}}`, `::: text {${text}}\n### Sub\n\nBeside.\n:::`) + "After.\n\n";

const shown = () =>
	[...document.querySelectorAll<HTMLElement>("main img, main p")]
		.filter((element) => !element.closest("[hidden]"))
		.map((element) => element.getAttribute("alt") ?? element.textContent?.trim())
		.filter((text) => ["Boat", "Before.", "Beside.", "After."].includes(text ?? ""));

async function open(body: string, moduleDeck?: Record<string, never>) {
	const read = readLesson(
		`${moduleDeck ? "" : "---\nvariables:\n  on: 1\n---\n"}# Page\n\nBefore.\n\n${body}`,
	);
	expect(read.diagnostics).toEqual([]);
	expect(
		practiceAdmissionDiagnostics([{ path: "01.prax", read }], "en", "runtime", ["01.prax"]),
	).toEqual([]);
	const context = await createCourseContext({
		id: "float",
		title: "Float",
		sourceLocale: "en",
		moduleDeck,
		htmlOutput: { islandAssets: compilerIslandAssets },
		content: splitBlocksIntoPages(read.blocks, "Lesson"),
	});
	const { html } = compileDocument(context, context.documents[0].slug);
	const page = new DOMParser().parseFromString(html, "text/html");
	const config = JSON.parse(page.getElementById("praxity-config")?.textContent ?? "{}");
	document.body.replaceChildren(...page.querySelectorAll("main"));
	const before = shown();
	runtime?.destroy();
	runtime = initDomLogicRuntime({
		courseId: "float",
		pageId: Object.keys(config.pageIdMap ?? {})[0],
		...config,
	});
	return { before, after: shown() };
}

const all = ["Before.", "Boat", "Beside.", "After."];
const rest = ["Before.", "After."];

it.each([
	["the heading above it", underHeading("name=boats"), underHeading("hide")],
	["the image and text inside it", inside("name=a", "name=b"), inside("hide")],
])("hides a float's image and text through %s", async (_name, visible, hidden) => {
	for (const deck of [undefined, {}]) {
		expect(await open(visible, deck)).toEqual({ before: all, after: all });
		expect(await open(hidden, deck)).toEqual({ before: rest, after: rest });
	}
});

it.each([
	["the heading above it", (settings: string) => underHeading(`name=a ${settings}`), "@a"],
	[
		"the image and text inside it",
		(settings: string) => inside(`name=a ${settings}`, `name=b ${settings}`),
		"@a, @b",
	],
])("shows and hides a float by rule through %s", async (_name, body, names) => {
	expect((await open(body("") + rule(`hide ${names}`))).after).toEqual(rest);
	expect((await open(body("hide") + rule(`show ${names}`))).after).toEqual(all);
	expect((await open(body('visible="on is 1"'))).after).toEqual(all);
	expect((await open(body('visible="on is 2"'))).after).toEqual(rest);
});
