// @vitest-environment jsdom

import type { LearnerBlockSaveResult } from "@praxity/shared-blocks/learner-block-state";
import { initDomLogicRuntime } from "@praxity/shared-blocks/logic";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installEarlyAnswers } from "../../template/src/early-answers";
import { initChecklistEnhancements } from "../../template/src/islands/island-checklist";
import { initRatingEnhancements } from "../../template/src/islands/island-rating";
import { initSignatureEnhancements } from "../../template/src/islands/island-signature";
import { renderBlockHtml } from "../render-block-html";

const interaction = vi.fn();
const cleanups: Array<() => void> = [];

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	document.removeEventListener("praxity:block-interaction", interaction);
	interaction.mockClear();
	vi.unstubAllGlobals();
	delete window.__praxityBlockState;
	delete window.__praxityEarlyAnswers;
	document.body.replaceChildren();
});

function setup(saved: Record<string, unknown>, result?: LearnerBlockSaveResult) {
	document.body.innerHTML = [
		{
			id: "checks",
			type: "checklist",
			data: { title: "Ready?", items: ["one", "two", "three"].map((id) => ({ id, text: id })) },
		},
		{ id: "sure", type: "rating", data: { label: "Sure?", maxValue: 3, style: "numeric" } },
		{ id: "sign", type: "signature", data: { mode: "type", label: "Sign" } },
		{ id: "slide", type: "rating", data: { label: "Slide?", maxValue: 3, style: "slider" } },
	]
		.map((block) =>
			renderBlockHtml(block as PraxityBlock, {
				enabledIslands: new Set(["checklist", "rating", "signature"]),
			}),
		)
		.join("");
	installEarlyAnswers(document, window);
	const set = vi.fn();
	window.__praxityBlockState = {
		get: (id) => saved[id] as never,
		set,
		getSaveResult: () => result,
	};
	document.addEventListener("praxity:block-interaction", interaction);
	const control = (selector: string) => {
		const input = document.querySelector<HTMLInputElement>(selector);
		if (!input) throw new Error(`Missing ${selector}`);
		return input;
	};
	return {
		set,
		box: (id: string) => control(`[data-block-id="checks"] input[value="${id}"]`),
		choice: (value: number) => control(`[data-block-id="sure"] input[value="${value}"]`),
		slider: control('input[type="range"]'),
		name: control('[data-block-id="sign"] input'),
		type: (name: string) => {
			const input = control('[data-block-id="sign"] input');
			input.focus();
			input.value = name;
			input.dispatchEvent(new Event("input", { bubbles: true }));
		},
		start: () =>
			cleanups.push(
				initChecklistEnhancements(),
				initRatingEnhancements(),
				initSignatureEnhancements(),
			),
	};
}

const ticked = () =>
	[...document.querySelectorAll<HTMLInputElement>('[data-block-id="checks"] input:checked')].map(
		(input) => input.value,
	);

it("adds early ticks to the saved ones, saves once and tells the rules once", () => {
	const { box, set, start } = setup({ checks: { checkedItemIds: ["one"] } });
	box("two").click();
	box("three").click();
	start();
	expect(ticked()).toEqual(["one", "two", "three"]);
	expect(set).toHaveBeenCalledExactlyOnceWith("checks", {
		checkedItemIds: ["one", "two", "three"],
	});
	expect(interaction).toHaveBeenCalledTimes(1);
	expect(document.querySelector<HTMLElement>('[data-block-id="checks"]')?.dataset.completed).toBe(
		"true",
	);
});

it("never removes a saved tick and forgets a tick taken back", () => {
	const { box, set, start } = setup({ checks: { checkedItemIds: ["one"] } });
	box("one").checked = true;
	box("one").click();
	box("two").click();
	box("two").click();
	start();
	expect(ticked()).toEqual(["one"]);
	expect(set).not.toHaveBeenCalled();
	expect(interaction).not.toHaveBeenCalled();
});

const signed = () =>
	document.querySelector<HTMLElement>('[data-block-id="sign"]')?.dataset.completed;

it.each([
	["nothing", undefined],
	["a cleared signature", { completed: false, method: "type", typedValue: "" }],
	["an unsigned Draw tab", { completed: false, method: "draw", typedValue: "" }],
])("signs with a name typed early over %s", (_name, saved) => {
	const { name, set, start, type } = setup({ sign: saved });
	type("Ad");
	type("Ada");
	start();
	expect(name.value).toBe("Ada");
	expect(name.closest<HTMLElement>("[data-signature-panel]")?.hidden).toBe(false);
	expect(signed()).toBe("true");
	expect(set).toHaveBeenCalledExactlyOnceWith("sign", {
		completed: true,
		method: "type",
		typedValue: "Ada",
	});
	expect(interaction).toHaveBeenCalledTimes(1);
});

it.each([
	["typed", { completed: true, method: "type", typedValue: "Ada" }, "Ada", "true"],
	["drawn", { completed: true, method: "draw", typedValue: "" }, "", "false"],
])("keeps a saved %s signature over a name typed early", (_name, saved, shown, completed) => {
	const { name, set, start, type } = setup({ sign: saved });
	type("Bo");
	start();
	expect(name.value).toBe(shown);
	expect(signed()).toBe(completed);
	expect(set).not.toHaveBeenCalled();
});

it("catches a click on a box that never had focus, once the page is parsed", () => {
	const { box, set, start } = setup({});
	const boxes = document.querySelector('[data-block-id="checks"]')?.outerHTML ?? "";
	document.body.replaceChildren();
	const readyState = vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
	installEarlyAnswers(document, window);
	document.body.innerHTML = boxes;
	readyState.mockRestore();
	document.dispatchEvent(new Event("readystatechange"));
	box("two").click();
	start();
	expect(set).toHaveBeenCalledExactlyOnceWith("checks", { checkedItemIds: ["two"] });
});

it.each([
	["counts in browsers that restore silently", false, "3"],
	["doesn't count in Firefox, whose restored tabs send the same event", true, "1"],
])("a slider changed without focus or a pointer %s", (_name, firefox, shown) => {
	vi.stubGlobal("CSS", { supports: () => firefox });
	const { slider, set, start } = setup({ slide: { value: 1 } });
	slider.value = "3";
	slider.dispatchEvent(new Event("input", { bubbles: true }));
	start();
	expect(slider.value).toBe(shown);
	expect(set).toHaveBeenCalledTimes(firefox ? 0 : 1);
});

it("ignores form values the browser put back, with or without an input event", () => {
	vi.stubGlobal("CSS", { supports: () => true });
	const { box, choice, slider, name, set, start } = setup({
		sure: { value: 1 },
		slide: { value: 1 },
	});
	for (const input of [box("one"), choice(3)]) input.checked = true;
	slider.value = "3";
	name.value = "Ada";
	for (const input of [box("one"), choice(3), slider, name])
		input.dispatchEvent(new Event("input", { bubbles: true }));
	box("two").checked = true;
	start();
	expect(ticked()).toEqual([]);
	expect(choice(1).checked).toBe(true);
	expect(slider.value).toBe("1");
	expect(name.value).toBe("");
	expect(signed()).toBe("false");
	expect(set).not.toHaveBeenCalled();
});

it.each<[string, LearnerBlockSaveResult]>([
	["a view-only reopening", { status: "saved", destination: "memory" }],
	["a session that takes no more saves", { status: "not-saved", code: "commit-refused" }],
])("shows the saved answers and saves nothing in %s", (_name, result) => {
	const { box, choice, slider, name, set, start, type } = setup(
		{ checks: { checkedItemIds: ["one"] }, sure: { value: 1 }, slide: { value: 2 } },
		result,
	);
	box("two").click();
	choice(3).click();
	slider.focus();
	slider.value = "3";
	slider.dispatchEvent(new Event("input", { bubbles: true }));
	type("Ada");
	start();
	expect(name.value).toBe("");
	expect(signed()).toBe("false");
	expect(ticked()).toEqual(["one"]);
	expect(choice(1).checked).toBe(true);
	expect(slider.value).toBe("2");
	expect(set).not.toHaveBeenCalled();
	expect(interaction).not.toHaveBeenCalled();
});

it("shows no early answers when the course has nowhere to keep them", () => {
	const { box, choice, start } = setup({});
	delete window.__praxityBlockState;
	box("two").click();
	choice(3).click();
	start();
	expect(ticked()).toEqual([]);
	expect(document.querySelector('[data-block-id="sure"] input:checked')).toBeNull();
});

const activities = {
	checklist: {
		block: {
			id: "checks",
			type: "checklist",
			data: { title: "Ready?", items: [{ id: "one", text: "One" }] },
		},
		init: initChecklistEnhancements,
		finished: { checkedItemIds: ["one"] },
	},
	rating: {
		block: { id: "sure", type: "rating", data: { label: "Sure?", maxValue: 1, style: "numeric" } },
		init: initRatingEnhancements,
		finished: { value: 1 },
	},
};

describe.each(["checklist", "rating"] as const)(
	"a rule that adds once a %s is finished",
	(type) => {
		const { block, init, finished } = activities[type];
		let data: string;
		let answers: Map<string, unknown>;

		beforeEach(() => {
			data = "{}";
			answers = new Map();
		});
		afterEach(() => Reflect.deleteProperty(window, "__praxityRuntime"));

		async function visit(early: boolean, scripts: Array<"rules" | "activity">) {
			document.body.innerHTML = renderBlockHtml(block as PraxityBlock, {
				enabledIslands: new Set([type]),
			});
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
			if (early) document.querySelector<HTMLInputElement>("input")?.click();
			const stop: Array<(() => void) | undefined> = [];
			for (const script of scripts)
				stop.push(
					script === "activity"
						? init()
						: initDomLogicRuntime({
								courseId: "course",
								pageId: "page",
								pageIdMap: { page: "page" },
								blocks: [block],
								logic: {
									variables: [{ name: "score", dataType: "number", defaultValue: 0 }],
									rules: [
										{
											blockId: "add-score",
											conditions: {
												operator: "and",
												rules: [
													{
														source: `block:${block.id}`,
														field: "isCompleted",
														comparison: "is",
														value: true,
													},
												],
											},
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
							})?.destroy,
				);
			await new Promise((resolve) => setTimeout(resolve, 40));
			for (const end of stop.reverse()) end?.();
			return JSON.parse(data).v?.score ?? 0;
		}

		it.each([[["rules", "activity"]], [["activity", "rules"]]] as const)(
			"counts an early answer on the second visit once, when the scripts run as %j",
			async (order) => {
				expect(await visit(false, ["rules"])).toBe(0);
				expect(await visit(true, [...order])).toBe(1);
				expect(await visit(false, [...order])).toBe(1);
			},
		);

		it("doesn't count work finished before rules were counted, however slow the script is", async () => {
			await visit(false, ["rules"]);
			const { r: _counted, ...older } = JSON.parse(data);
			data = JSON.stringify(older);
			answers.set(block.id, finished);
			expect(await visit(false, ["rules"])).toBe(0);
			expect(await visit(false, ["rules", "activity"])).toBe(0);
			expect(await visit(false, ["activity", "rules"])).toBe(0);
		});

		it("records nothing for a slow script when the learner visited before rules were counted", async () => {
			await visit(false, ["rules"]);
			const { r: _counted, ...older } = JSON.parse(data);
			data = JSON.stringify(older);
			await visit(false, ["rules"]);
			expect(JSON.parse(data).r).toBeUndefined();
		});

		it("doesn't record finished work as unfinished when the page has no earlier visit", async () => {
			answers.set(block.id, finished);
			await visit(false, ["rules"]);
			expect(JSON.parse(data).r).toBeUndefined();
		});
	},
);
