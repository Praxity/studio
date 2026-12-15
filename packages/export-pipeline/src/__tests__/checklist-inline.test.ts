// @vitest-environment jsdom

import { prepareInlineBlocks } from "@praxity/content-model/inline-preparation";
import { readLesson } from "@praxity/grammar";
import type { PraxityPage } from "@praxity/shared-blocks/types";
import { expect, it } from "vitest";
import { compilerIslandAssets } from "../../tests/fixtures/page-compiler";
import { compilePage } from "../preview/compile-page";
import { createCourseContext } from "../preview/course-context";

async function publish(content: PraxityPage[]) {
	const context = await createCourseContext({
		id: "checklist-inline",
		title: "Checklists",
		sourceLocale: "en",
		htmlOutput: { islandAssets: compilerIslandAssets },
		content,
	});
	const html = compilePage(context, content[0].id).html;
	const doc = new DOMParser().parseFromString(html, "text/html");
	return {
		paragraph: doc.querySelector('[data-block-type="text"]'),
		labels: Array.from(doc.querySelectorAll<HTMLLabelElement>("[data-checklist-item] > label")),
	};
}

it("publishes checklist items with the same links and inline formatting as paragraphs", async () => {
	const read = readLesson(
		[
			"# P",
			"",
			"Get the [pack](assets/pack(1).zip) now.",
			"",
			"::: checklist",
			"- [ ] Get the [pack](assets/pack(1).zip) now.",
			"- [ ] Download the [files check pack (zip)](assets/packs/x.zip), run `npm test` in the **`site`** folder and *then* unzip it.",
			'- [ ] Write `<a href="https://example.org/">go</a>` in the [guide](assets/x.zip).',
			"- [ ] Read \\*this\\* [pack](assets/x.zip).",
			"- [ ] Check your [PPE]{protective equipment} against the [list](https://example.com/list).",
			"- [ ] Enter \\[help](#section).",
			"- [ ] Read \\*this\\* now.",
			"- [ ] \\@icon{mail}",
			":::",
			"",
		].join("\n"),
	);
	expect(read.diagnostics).toEqual([]);
	const { paragraph, labels } = await publish(read.pages);

	expect(labels.map((label) => label.textContent)).toEqual([
		"Get the pack now.",
		"Download the files check pack (zip), run npm test in the site folder and then unzip it.",
		'Write <a href="https://example.org/">go</a> in the guide.',
		"Read *this* pack.",
		"Check your PPE (protective equipment) against the list.",
		"Enter [help](#section).",
		"Read *this* now.",
		"@icon{mail}",
	]);
	expect(
		labels.map((label) => Array.from(label.querySelectorAll("a"), (a) => a.getAttribute("href"))),
	).toEqual([
		["assets/pack(1).zip"],
		["assets/packs/x.zip"],
		["assets/x.zip"],
		["assets/x.zip"],
		["https://example.com/list"],
		[],
		[],
		[],
	]);
	expect(
		labels.slice(-3).map((label) => label.querySelector("em, svg, [data-praxity-inline-icon]")),
	).toEqual([null, null, null]);
	expect(labels[0].querySelector("a")?.outerHTML).toBe(paragraph?.querySelector("a")?.outerHTML);
	for (const label of labels) {
		expect(label.querySelector("input")?.labels?.[0]).toBe(label);
		expect(Array.from(label.children, (child) => child.tagName)).toEqual(["INPUT", "SPAN"]);
		expect(label.querySelector("[data-tooltip-content], [tabindex], [role], button")).toBeNull();
	}
	const text = labels[1].querySelector(":scope > span");
	expect(text?.querySelector("code")?.textContent).toBe("npm test");
	expect(text?.querySelector("strong > code")?.textContent).toBe("site");
	expect(text?.querySelector("em")?.textContent).toBe("then");
	expect(labels[2].querySelector("code")?.textContent).toBe(
		'<a href="https://example.org/">go</a>',
	);
});

it("keeps only links as controls in legacy and cached checklist HTML", async () => {
	const rich =
		'Open the <a href="https://example.com/guide">guide</a>, press <button>Go</button> and wear <span class="inline-tooltip-trigger" data-tooltip-content="protective equipment" tabindex="0" role="button">PPE</span>.';
	const { labels } = await publish([
		{
			id: "page",
			title: "Page",
			blocks: [
				{
					id: "list",
					type: "checklist",
					data: {
						items: [
							{ id: "legacy", text: rich },
							{ id: "cached", text: "Open the guide.", _inline: { text: rich } },
							{ id: "markdown", text: "Open the [guide](https://example.com/guide)." },
						],
					},
				},
			],
		} as PraxityPage,
	]);
	expect(labels.map((label) => label.textContent)).toEqual([
		"Open the guide, press Go and wear PPE (protective equipment).",
		"Open the guide, press Go and wear PPE (protective equipment).",
		"Open the guide.",
	]);
	for (const label of labels) {
		expect(label.querySelector("a")?.getAttribute("href")).toBe("https://example.com/guide");
		expect(label.querySelector("[data-tooltip-content], [tabindex], [role], button")).toBeNull();
	}
});

it("prepares legacy checklist Markdown with live links and plain definitions", () => {
	const [prepared] = prepareInlineBlocks([
		{
			id: "list",
			type: "checklist",
			data: {
				items: [
					{
						id: "a",
						text: "Wear [PPE]{protective equipment} and open the [guide](https://example.com/guide).",
					},
				],
			},
		},
	]);
	expect((prepared.data.items as Array<{ _inline?: { text?: string } }>)[0]._inline?.text).toBe(
		'Wear PPE (protective equipment) and open the <a href="https://example.com/guide">guide</a>.',
	);
});
