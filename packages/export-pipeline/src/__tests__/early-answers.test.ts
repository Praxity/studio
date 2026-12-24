// @vitest-environment jsdom

import type { LearnerBlockSaveResult } from "@praxity/shared-blocks/learner-block-state";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { afterEach, expect, it, vi } from "vitest";
import { installEarlyAnswers } from "../../template/src/early-answers";
import { initChecklistEnhancements } from "../../template/src/islands/island-checklist";
import { initRatingEnhancements } from "../../template/src/islands/island-rating";
import { renderBlockHtml } from "../render-block-html";

const interaction = vi.fn();
const cleanups: Array<() => void> = [];

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) cleanup();
	document.removeEventListener("praxity:block-interaction", interaction);
	interaction.mockClear();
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
		{ id: "slide", type: "rating", data: { label: "Slide?", maxValue: 3, style: "slider" } },
	]
		.map((block) =>
			renderBlockHtml(block as PraxityBlock, {
				enabledIslands: new Set(["checklist", "rating"]),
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
		start: () => cleanups.push(initChecklistEnhancements(), initRatingEnhancements()),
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

it("ignores form values the browser put back, with or without an input event", () => {
	const { box, choice, slider, set, start } = setup({ sure: { value: 1 }, slide: { value: 1 } });
	for (const input of [box("one"), choice(3)]) input.checked = true;
	slider.value = "3";
	for (const input of [box("one"), choice(3), slider])
		input.dispatchEvent(new Event("input", { bubbles: true }));
	box("two").checked = true;
	start();
	expect(ticked()).toEqual([]);
	expect(choice(1).checked).toBe(true);
	expect(slider.value).toBe("1");
	expect(set).not.toHaveBeenCalled();
});

it.each<[string, LearnerBlockSaveResult]>([
	["a view-only reopening", { status: "saved", destination: "memory" }],
	["a session that takes no more saves", { status: "not-saved", code: "commit-refused" }],
])("shows the saved answers and saves nothing in %s", (_name, result) => {
	const { box, choice, slider, set, start } = setup(
		{ checks: { checkedItemIds: ["one"] }, sure: { value: 1 }, slide: { value: 2 } },
		result,
	);
	box("two").click();
	choice(3).click();
	slider.focus();
	slider.value = "3";
	slider.dispatchEvent(new Event("input", { bubbles: true }));
	start();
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
