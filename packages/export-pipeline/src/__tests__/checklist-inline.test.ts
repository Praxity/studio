// @vitest-environment jsdom

import { readLesson } from "@praxity/grammar";
import { expect, it } from "vitest";
import { renderBlockHtml } from "../render-block-html";

const item =
	"Download the [files check pack (zip)](assets/packs/x.zip), run `npm test` in the **`site`** folder and *then* unzip it.";
const plain =
	"Download the files check pack (zip), run npm test in the site folder and then unzip it.";

it("keeps links and inline formatting in published checklist items", () => {
	const read = readLesson(`# P\n\n${item}\n\n::: checklist\n- [ ] ${item}\n:::\n`);
	expect(read.diagnostics).toEqual([]);
	const render = (type: string) => {
		const block = read.blocks.find((candidate) => candidate.type === type);
		if (!block) throw new Error(`Missing ${type} block`);
		return new DOMParser().parseFromString(renderBlockHtml(block), "text/html");
	};
	const paragraphLink = render("text").querySelector("a");
	const checklist = render("checklist");
	const label = checklist.querySelector("[data-checklist-item] > label");
	const checkbox = checklist.querySelector<HTMLInputElement>('input[type="checkbox"]');

	expect(paragraphLink?.getAttribute("href")).toBe("assets/packs/x.zip");
	expect(label?.querySelector("a")?.outerHTML).toBe(paragraphLink?.outerHTML);
	expect(label?.textContent).toBe(plain);
	expect(checkbox?.labels?.[0]).toBe(label);
	expect(Array.from(label?.children ?? [], (child) => child.tagName)).toEqual(["INPUT", "SPAN"]);
	const text = label?.querySelector(":scope > span");
	expect(text?.querySelector("code")?.textContent).toBe("npm test");
	expect(text?.querySelector("strong > code")?.textContent).toBe("site");
	expect(text?.querySelector("em")?.textContent).toBe("then");
});

it("keeps links in checklist items that arrive without prepared inline HTML", () => {
	const html = renderBlockHtml({
		id: "list",
		type: "checklist",
		data: { items: [{ id: "a", text: "Open the [guide](https://example.com/guide)." }] },
	} as never);
	const label = new DOMParser()
		.parseFromString(html, "text/html")
		.querySelector("[data-checklist-item] > label");
	expect(label?.querySelector("a")?.getAttribute("href")).toBe("https://example.com/guide");
	expect(label?.textContent).toBe("Open the guide.");
});
