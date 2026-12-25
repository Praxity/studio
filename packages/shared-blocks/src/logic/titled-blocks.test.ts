import { readLesson } from "@praxity/grammar";
import { expect, it } from "vitest";
import type { PraxityBlock } from "../types";
import { checkRequiredBlocks } from "../viewer/required-blocks";
import { flattenLogicBlocks } from "./flatten-blocks";
import { LogicEngine } from "./logic-engine";
import { VariableStore } from "./variable-store";
import { initiallyHiddenBlockIds } from "./visibility";

const titled = (type: string, settings: string, inside = "Inside.") =>
	`::: ${type} Title ${settings}\n:: First\n${inside}\n:: Second\nMore.\n:::\n`;
const read = (block: string): PraxityBlock[] =>
	readLesson(`# One\n\nBefore.\n\n${block}\nAfter.\n\n### Smaller\n\nText.\n\n## Next\n\nLater.\n`)
		.pages[0].blocks;
const words = (blocks: PraxityBlock[], ids: Set<string>) =>
	blocks
		.filter(({ id }) => ids.has(id))
		.map(({ type, data }) => String(data.content ?? type).replace(/<[^>]+>|\s+$/g, ""));
const hidden = (block: string) => {
	const blocks = read(block);
	return words(blocks, initiallyHiddenBlockIds(blocks));
};
const afterRule = (block: string, action: "show" | "hide" | "require") => {
	const blocks = read(block);
	const flat = flattenLogicBlocks(blocks);
	document.body.innerHTML = flat
		.map(({ id, type }) => `<div data-block-id="${id}" data-block-type="${type}"></div>`)
		.join("");
	const store = new VariableStore([], {
		getSuspendData: () => null,
		setSuspendData: () => undefined,
		commit: () => undefined,
	});
	const engine = new LogicEngine(store, flat);
	engine.registerLogicBlock({
		blockId: "rule",
		conditions: {
			operator: "and",
			rules: [{ source: "variable:unset", comparison: "isNot", value: 1 }],
		},
		actions: [{ type: action, target: "tips" }],
	});
	engine.evaluate();
	const visible = engine.getVisibleBlockIds();
	return words(blocks, new Set(blocks.map(({ id }) => id).filter((id) => !visible.has(id))));
};

it.each(["accordion", "tabs", "sequence", "comparison", "columns"])(
	"hides a titled %s block with its title and nothing else",
	(type) => {
		const container = type === "comparison" ? "columns" : type;
		expect(hidden(titled(type, "{hide}"))).toEqual(["Title", container]);
		expect(hidden(titled(type, '{visible="score > 1"}'))).toEqual(["Title", container]);
		expect(hidden(titled(type, "{name=tips}"))).toEqual([]);
		expect(afterRule(titled(type, "{name=tips}"), "hide")).toEqual(["Title", container]);
		expect(afterRule(titled(type, "{name=tips hide}"), "show")).toEqual([]);
	},
);

it("still hides the whole section under a heading", () => {
	const section = ["Secret", "Inside.", "After.", "Smaller", "Text."];
	expect(hidden("## Secret {hide}\n\nInside.\n")).toEqual(section);
	expect(afterRule("## Secret {name=tips}\n\nInside.\n", "hide")).toEqual(section);
	expect(hidden(`## Secret {hide}\n\n${titled("accordion", "{hide}")}`)).toEqual([
		"Secret",
		"Title",
		"accordion",
		"After.",
		"Smaller",
		"Text.",
	]);
});

it("keeps a section hidden when a smaller heading inside it is hidden too", () => {
	const block = "## Secret {hide}\n\n### Hint {hide}\n\nInside.\n";
	const section = ["Secret", "Hint", "Inside.", "After.", "Smaller", "Text."];
	expect(hidden(block)).toEqual(section);
	expect(afterRule(block, "hide")).toEqual(section);
});

it("requires the titled block, not its title", () => {
	afterRule(titled("accordion", "{name=tips}", "::: checklist\n- [ ] Gloves\n:::"), "require");
	expect(checkRequiredBlocks()).toMatchObject({ valid: false, blockType: "accordion" });
	(document.querySelector("[data-block-type=accordion]") as HTMLElement).dataset.completed = "true";
	expect(checkRequiredBlocks().valid).toBe(true);
});
