import { expect, it } from "vitest";
import { renderBlockHtml } from "../src/render-block-html";

it.each([
	["runtime", "rt-00000000000000000000000000001003"],
	["durable", "00000000-0000-4000-8000-000000001003"],
])("renders a %s ID as data-node-id", (_name, id) => {
	expect(renderBlockHtml({ id, type: "text", data: { content: "<p>Words</p>" } })).toContain(
		`data-node-id="${id}"`,
	);
});
