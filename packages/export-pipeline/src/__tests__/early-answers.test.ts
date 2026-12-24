// @vitest-environment jsdom

import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { afterEach, expect, it, vi } from "vitest";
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

function setup(saved: Record<string, unknown>) {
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

const enter = async () => {
	window.__praxityEarlyAnswers?.enter(() => true);
	await new Promise((done) => setTimeout(done, 80));
};

const ticked = () =>
	[...document.querySelectorAll<HTMLInputElement>('[data-block-id="checks"] input:checked')].map(
		(input) => input.value,
	);

it("adds early ticks to the saved ones, each as an ordinary tick", async () => {
	const { box, set, start } = setup({ checks: { checkedItemIds: ["one"] } });
	box("two").click();
	box("three").click();
	start();
	await enter();
	expect(ticked()).toEqual(["one", "two", "three"]);
	expect(set.mock.calls).toEqual([
		["checks", { checkedItemIds: ["one", "two"] }],
		["checks", { checkedItemIds: ["one", "two", "three"] }],
	]);
	expect(interaction).toHaveBeenCalledTimes(2);
	expect(document.querySelector<HTMLElement>('[data-block-id="checks"]')?.dataset.completed).toBe(
		"true",
	);
});

it("never removes a saved tick and forgets a tick taken back", async () => {
	const { box, set, start } = setup({ checks: { checkedItemIds: ["one"] } });
	box("one").checked = true;
	box("one").click();
	box("two").click();
	box("two").click();
	start();
	await enter();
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
])("signs with a name typed early over %s", async (_name, saved) => {
	const { name, set, start, type } = setup({ sign: saved });
	type("Ad");
	type("Ada");
	start();
	await enter();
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
])("keeps a saved %s signature over a name typed early", async (_name, saved, shown, completed) => {
	const { name, set, start, type } = setup({ sign: saved });
	type("Bo");
	start();
	await enter();
	expect(name.value).toBe(shown);
	expect(signed()).toBe(completed);
	expect(set).not.toHaveBeenCalled();
});

it("catches a click on a box that never had focus, once the page is parsed", async () => {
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
	await enter();
	expect(set).toHaveBeenCalledExactlyOnceWith("checks", { checkedItemIds: ["two"] });
});

it.each([
	["counts in browsers that restore silently", false, "3"],
	["doesn't count in Firefox, whose restored tabs send the same event", true, "1"],
])("a slider changed without focus or a pointer %s", async (_name, firefox, shown) => {
	if (firefox) vi.stubGlobal("mozInnerScreenX", 0);
	const { slider, set, start } = setup({ slide: { value: 1 } });
	slider.value = "3";
	slider.dispatchEvent(new Event("input", { bubbles: true }));
	start();
	await enter();
	expect(slider.value).toBe(shown);
	expect(set).toHaveBeenCalledTimes(firefox ? 0 : 1);
});

it("ignores form values the browser put back, with or without an input event", async () => {
	vi.stubGlobal("mozInnerScreenX", 0);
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
	await enter();
	expect(ticked()).toEqual([]);
	expect(choice(1).checked).toBe(true);
	expect(slider.value).toBe("1");
	expect(name.value).toBe("");
	expect(signed()).toBe("false");
	expect(set).not.toHaveBeenCalled();
});

it("keeps what the learner does after the activity starts over the early answer", async () => {
	const { box, choice, name, set, start, type } = setup({});
	box("two").click();
	choice(3).click();
	type("Ada");
	start();
	expect(ticked()).toEqual([]);
	expect(name.value).toBe("Ada");
	expect(signed()).toBe("false");
	box("two").click();
	box("two").click();
	choice(2).click();
	type("Ada L");
	set.mockClear();
	await enter();
	expect(ticked()).toEqual([]);
	expect(choice(2).checked).toBe(true);
	expect(name.value).toBe("Ada L");
	expect(set).not.toHaveBeenCalled();
});

it.each(["a click", "Enter"])(
	"keeps a slider value confirmed with %s after the activity starts",
	async (how) => {
		const { slider, set, start } = setup({ slide: { value: 1 } });
		slider.focus();
		slider.value = "3";
		slider.dispatchEvent(new Event("input", { bubbles: true }));
		start();
		expect(slider.value).toBe("1");
		if (how === "Enter") slider.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
		else for (const type of ["pointerdown", "pointerup"]) slider.dispatchEvent(new Event(type));
		await enter();
		expect(slider.value).toBe("1");
		expect(set).toHaveBeenCalledExactlyOnceWith("slide", { value: 1 });
	},
);

it("keeps the early value when the learner lets go of the slider after the activity starts", async () => {
	const { slider, set, start } = setup({ slide: { value: 1 } });
	slider.dispatchEvent(new Event("pointerdown", { bubbles: true }));
	slider.value = "3";
	slider.dispatchEvent(new Event("input", { bubbles: true }));
	start();
	for (const type of ["pointerup", "change"]) slider.dispatchEvent(new Event(type));
	expect(set).not.toHaveBeenCalled();
	await enter();
	expect(slider.value).toBe("3");
	expect(set).toHaveBeenCalledExactlyOnceWith("slide", { value: 3 });
});

it("puts a slider back to its start when nothing was saved", () => {
	const { slider, set, start } = setup({});
	slider.value = "3";
	start();
	expect(slider.value).toBe("1");
	expect(set).not.toHaveBeenCalled();
});

it("doesn't replace a signature drawn after the activity starts", async () => {
	const { name, set, start, type } = setup({});
	type("Ada");
	start();
	const root = name.closest<HTMLElement>('[data-island="signature"]');
	const canvas = root?.querySelector("canvas");
	if (!root || !canvas) throw new Error("Missing canvas");
	const context = new Proxy({}, { get: () => () => {}, set: () => true });
	vi.spyOn(canvas, "getContext").mockReturnValue(context as never);
	root.querySelector<HTMLElement>('[role="tab"]')?.click();
	canvas.dispatchEvent(new MouseEvent("pointerdown", { button: 0 }));
	expect(signed()).toBe("true");
	set.mockClear();
	await enter();
	expect(set).not.toHaveBeenCalled();
});
