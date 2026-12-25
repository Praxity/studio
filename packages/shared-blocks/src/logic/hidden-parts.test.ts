import { compileVisibleExpression } from "@praxity/grammar";
import { afterEach, expect, it } from "vitest";
import { readBlockFixture } from "../../../grammar/__tests__/helpers/lesson-fixture.ts";
import { initDomLogicRuntime } from "./dom-logic-runtime";
import { flattenLogicBlocks } from "./flatten-blocks";

let runtime: ReturnType<typeof initDomLogicRuntime>;

afterEach(() => {
	runtime?.destroy();
	runtime = null;
	document.body.replaceChildren();
	delete window.__praxityRuntime;
});

const rule = (action: string, condition = "on is 1") =>
	`::: rule\nif: ${condition}\nthen: ${action}\n:::\n`;

function shownParts(body: string, saved: string | null = null) {
	runtime?.destroy();
	const read = readBlockFixture(`---\nvariables:\n  on: 1\n  off: 0\n---\n# Page\n\n${body}`);
	expect(read.errors).toEqual([]);
	const blocks = flattenLogicBlocks(read.blocks);
	const parts = blocks.filter(({ type }) => type !== "logic" && type !== "variable");
	document.body.replaceChildren(
		...parts.map(({ id }) => {
			const element = document.createElement("div");
			element.dataset.blockId = id;
			return element;
		}),
	);
	const progress = { saved };
	window.__praxityRuntime = {
		getSuspendData: () => progress.saved,
		setSuspendData: (value) => {
			progress.saved = value;
		},
		commit() {},
	};
	runtime = initDomLogicRuntime({
		courseId: "course",
		pageId: "page",
		pageIdMap: {},
		blocks: read.blocks,
		logic: {
			rules: blocks
				.filter(({ type }) => type === "logic")
				.map(({ id, data }) => ({ ...data, blockId: id })),
			variables: [
				{ name: "on", dataType: "number", defaultValue: 1 },
				{ name: "off", dataType: "number", defaultValue: 0 },
			],
			visibility: blocks.flatMap(({ id, data }) =>
				typeof data.visible === "string"
					? [{ blockId: id, conditions: compileVisibleExpression(data.visible) }]
					: [],
			),
		},
	});
	const shown = parts
		.slice(1)
		.filter(({ id }) => !document.querySelector<HTMLElement>(`[data-block-id="${id}"]`)?.hidden)
		.map(({ type, data }) => String(data.content ?? type).replace(/<[^>]+>|\s+$/g, ""));
	return { shown, saved: progress.saved };
}

const tip = (settings: string) => `::: accordion Tip ${settings}\n:: Panel\nInside.\n:::\n`;
const section = (settings: string, part: string) =>
	`## Part ${settings}\n\nPlain.\n\n${part}\n## Next\n\nLater.\n`;
const plain = ["Part", "Plain.", "Next", "Later."];
const withTip = ["Part", "Plain.", "Tip", "accordion", "Inside.", "Next", "Later."];
const own = (body: string) => shownParts(body).shown.filter((part) => part !== "Inside.");
const whole = withTip.filter((part) => part !== "Inside.");

it.each([
	["a rule", "{name=part hide}", rule("show @part")],
	["its condition", '{visible="on is 1"}', ""],
])("a heading shown by %s leaves the parts hidden that the author hid", (_name, heading, show) => {
	expect(own(section(heading, tip("{hide}")) + show)).toEqual(plain);
	expect(own(section(heading, tip('{visible="off is 1"}')) + show)).toEqual(plain);
	expect(own(section(heading, "### Smaller {hide}\n\nUnder it.\n") + show)).toEqual(plain);
	expect(own(section(heading, tip("{name=tip}")) + rule("hide @tip") + show)).toEqual(plain);
	expect(own(section(heading, tip("")) + show)).toEqual(whole);
	expect(own(section(heading, tip('{visible="on is 1"}')) + show)).toEqual(whole);
});

it("leaves a part inside another block hidden", () => {
	const panel = "::: accordion Tip\n:: Panel\nOpen.\n\n#### Secret {hide}\n\nHidden.\n:::\n";
	expect(shownParts(section("{name=part hide}", panel) + rule("show @part")).shown).toEqual([
		"Part",
		"Plain.",
		"Tip",
		"accordion",
		"Open.",
		"Next",
		"Later.",
	]);
});

it.each([
	["show @tip", "{name=tip hide}", whole],
	["hide @tip", "{name=tip}", plain],
])("a part follows its own rule, %s, before or after the heading's", (action, settings, shown) => {
	const body = section("{name=part hide}", tip(settings));
	for (const rules of [
		[rule(action), rule("show @part")],
		[rule("show @part"), rule(action)],
	]) {
		const first = shownParts(body + rules.join("\n"));
		const again = shownParts(body + rules.join("\n"), first.saved);
		for (const visit of [first, again])
			expect(visit.shown.filter((part) => part !== "Inside.")).toEqual(shown);
	}
});

it("shows a smaller heading's section only when its own rule does", () => {
	const body = section("{name=part hide}", "### Smaller {name=smaller hide}\n\nUnder it.\n");
	const smaller = ["Part", "Plain.", "Smaller", "Under it.", "Next", "Later."];
	expect(own(body + rule("show @smaller") + rule("show @part"))).toEqual(smaller);
	expect(own(body + rule("show @part") + rule("show @smaller"))).toEqual(smaller);
	expect(own(body + rule("show @smaller", "off is 1") + rule("show @part"))).toEqual(plain);
});
