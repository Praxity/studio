// @vitest-environment jsdom

import { initDomLogicRuntime } from "@praxity/shared-blocks/logic";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installEarlyAnswers } from "../../template/src/early-answers";
import { initChecklistEnhancements } from "../../template/src/islands/island-checklist";
import { initRatingEnhancements } from "../../template/src/islands/island-rating";
import { renderBlockHtml } from "../render-block-html";

type Script = "rules" | "checklist" | "rating";

const blocks = {
	checklist: {
		id: "checks",
		type: "checklist",
		data: { title: "Ready?", items: [{ id: "one", text: "One" }] },
	},
	rating: {
		id: "sure",
		type: "rating",
		data: { label: "Sure?", maxValue: 5, style: "numeric" },
	},
};
const start = { checklist: initChecklistEnhancements, rating: initRatingEnhancements };
const finished = { checklist: { checkedItemIds: ["one"] }, rating: { value: 1 } };
const isFinished = (type: keyof typeof blocks) => ({
	source: `block:${blocks[type].id}`,
	field: "isCompleted",
	comparison: "is",
	value: true,
});

let data: string;
let answers: Map<string, unknown>;

beforeEach(() => {
	data = "{}";
	answers = new Map();
});
afterEach(() => {
	Reflect.deleteProperty(window, "__praxityRuntime");
	delete window.__praxityBlockState;
	delete window.__praxityEarlyAnswers;
	document.body.replaceChildren();
});

async function visit(
	conditions: { operator: "and" | "or"; rules: unknown[] },
	scripts: readonly Script[],
	early?: keyof typeof blocks,
) {
	document.body.innerHTML = Object.values(blocks)
		.map((block) =>
			renderBlockHtml(block as PraxityBlock, {
				enabledIslands: new Set(["checklist", "rating"]),
			}),
		)
		.join("");
	installEarlyAnswers(document, window);
	Object.assign(window, {
		__praxityRuntime: {
			getSuspendData: () => data,
			setSuspendData: (value: string) => {
				data = value;
			},
			commit() {},
		},
		__praxityBlockState: {
			get: (id: string) => answers.get(id),
			set: (id: string, value: unknown) => void answers.set(id, value),
		},
	});
	if (early)
		document
			.querySelector<HTMLInputElement>(`[data-block-id="${blocks[early].id}"] input`)
			?.click();
	const stop = scripts.map((script) =>
		script === "rules"
			? initDomLogicRuntime({
					courseId: "course",
					pageId: "page",
					pageIdMap: { page: "page" },
					blocks: Object.values(blocks),
					logic: {
						variables: [{ name: "score", dataType: "number", defaultValue: 0 }],
						rules: [
							{
								blockId: "add-score",
								conditions,
								actions: [
									{
										type: "setVariable",
										target: "score",
										value: { operation: "add", operand: 1 },
									},
								],
							},
						],
					},
				})?.destroy
			: start[script](),
	);
	await new Promise((resolve) => setTimeout(resolve, 40));
	for (const end of stop.reverse()) end?.();
	return JSON.parse(data).v?.score ?? 0;
}

function forgetCounting() {
	const { r: _counted, ...older } = JSON.parse(data);
	data = JSON.stringify(older);
}

describe.each(["checklist", "rating"] as const)(
	"a rule that adds once a %s is finished",
	(type) => {
		const rule = { operator: "and" as const, rules: [isFinished(type)] };

		it.each([[["rules", type]], [[type, "rules"]]] as const)(
			"counts an early answer on the second visit once, when the scripts run as %j",
			async (scripts) => {
				expect(await visit(rule, ["rules"])).toBe(0);
				expect(await visit(rule, scripts, type)).toBe(1);
				expect(await visit(rule, scripts)).toBe(1);
			},
		);

		it("doesn't count work finished before rules were counted, however slow the script is", async () => {
			await visit(rule, ["rules"]);
			forgetCounting();
			answers.set(blocks[type].id, finished[type]);
			expect(await visit(rule, ["rules"])).toBe(0);
			expect(await visit(rule, ["rules", type])).toBe(0);
			expect(await visit(rule, [type, "rules"])).toBe(0);
		});

		it("records nothing for a slow script when the learner visited before rules were counted", async () => {
			await visit(rule, ["rules"]);
			forgetCounting();
			await visit(rule, ["rules"]);
			expect(JSON.parse(data).r).toBeUndefined();
		});

		it("doesn't record finished work as unfinished when the page has no earlier visit", async () => {
			answers.set(blocks[type].id, finished[type]);
			await visit(rule, ["rules"]);
			expect(JSON.parse(data).r).toBeUndefined();
		});
	},
);

it.each([[["rules", "rating"]], [["rating", "rules"]]] as const)(
	"counts a low rating once when the first visit never reached it, when the scripts run as %j",
	async (scripts) => {
		const rule = {
			operator: "and" as const,
			rules: [{ source: "block:sure", field: "value", comparison: "lt", value: 3 }],
		};
		expect(await visit(rule, ["rules"])).toBe(0);
		expect(await visit(rule, scripts)).toBe(1);
		expect(await visit(rule, scripts)).toBe(1);
	},
);

it.each([[["checklist", "rules"]], [["rules", "checklist"]]] as const)(
	"counts a checklist or a rating once when only the ticked checklist's script came first, as %j",
	async (scripts) => {
		const rule = {
			operator: "or" as const,
			rules: [isFinished("checklist"), isFinished("rating")],
		};
		await visit(rule, scripts, "checklist");
		expect(await visit(rule, ["checklist", "rating", "rules"])).toBe(1);
		expect(await visit(rule, ["rules", "checklist", "rating"])).toBe(1);
	},
);

it("keeps a rule counted when its points were saved before the visit was", async () => {
	const rule = { operator: "or" as const, rules: [isFinished("checklist"), isFinished("rating")] };
	data = JSON.stringify({ v: { score: 1 }, r: { "add-score": 1 } });
	answers.set("checks", finished.checklist);
	expect(await visit(rule, ["checklist", "rules"])).toBe(1);
	expect(await visit(rule, ["checklist", "rating", "rules"])).toBe(1);
});
