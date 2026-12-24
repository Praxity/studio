// @vitest-environment jsdom

import { readLesson } from "@praxity/grammar";
import { getStrings } from "@praxity/shared-blocks/i18n/strings";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import {
	checkRequiredBlocks,
	clearRequiredValidation,
	showRequiredValidation,
} from "@praxity/shared-blocks/viewer/required-blocks";
import { afterEach, expect, it, vi } from "vitest";
import { initCardEnhancements } from "../../template/src/islands/island-card";
import { initNarrationIsland } from "../../template/src/islands/island-narration";
import { renderBlockHtml } from "../render-block-html";

let cleanupAudio: (() => void) | undefined;

afterEach(() => {
	cleanupAudio?.();
	cleanupAudio = undefined;
	delete window.__PRAXITY_STRINGS__;
	document.body.replaceChildren();
	vi.resetModules();
});

it("reveals transcript content for initial and changing authored fragments", async () => {
	window.__PRAXITY_STRINGS__ = { ...getStrings("en") };
	history.replaceState(null, "", "#spoken-anchor");
	document.body.innerHTML = renderBlockHtml(
		{
			id: "audio",
			type: "audio",
			data: { src: "assets/audio.mp3", transcript: '<p id="spoken-anchor">Spoken words</p>' },
		} as PraxityBlock,
		{ enabledIslands: new Set(["narration"]) },
	);
	cleanupAudio = initNarrationIsland();
	const button = document.getElementById("audio-transcript-trigger") as HTMLButtonElement;
	expect(button.getAttribute("aria-expanded")).toBe("true");
	button.click();
	expect(button.getAttribute("aria-expanded")).toBe("false");
	window.dispatchEvent(new Event("hashchange"));
	expect(button.getAttribute("aria-expanded")).toBe("true");
	expect(document.getElementById("audio-transcript-panel")?.style.display).toBe("");
	history.replaceState(null, "", "#");
});

it("keeps a focused fallback transcript expanded when enhancement arrives", async () => {
	window.__PRAXITY_STRINGS__ = { ...getStrings("en") };
	document.body.innerHTML = renderBlockHtml(
		{
			id: "audio",
			type: "audio",
			data: {
				src: "assets/audio.mp3",
				transcript: '<a id="lesson-link" href="#destination">Lesson link</a>',
			},
		} as PraxityBlock,
		{ enabledIslands: new Set(["narration"]) },
	);
	const link = document.getElementById("lesson-link");
	link?.focus();
	cleanupAudio = initNarrationIsland();
	expect(document.activeElement).toBe(link);
	expect(document.getElementById("audio-transcript-trigger")?.getAttribute("aria-expanded")).toBe(
		"true",
	);
	expect(document.getElementById("audio-transcript-panel")?.style.display).toBe("");
});

function accordion(multiple: boolean): PraxityBlock {
	return {
		id: "accordion",
		type: "accordion",
		data: {
			allowMultipleOpen: multiple,
			items: [
				{ id: "one", label: "First", children: [] },
				{
					id: "two",
					label: "Second",
					children: [
						{
							id: "nested",
							type: "accordion",
							data: { items: [{ id: "child", label: "Child", children: [] }] },
						},
					],
				},
			],
		},
	} as PraxityBlock;
}

it.each([false, true])(
	"preserves multiple=%s and isolates nested narration reveals",
	async (multiple) => {
		document.body.innerHTML = renderBlockHtml(accordion(multiple), {
			enabledIslands: new Set(["accordion"]),
		});
		await import("../../template/src/islands/island-accordion");
		const first = document.getElementById("accordion-summary-one") as HTMLButtonElement;
		const second = document.getElementById("accordion-summary-two") as HTMLButtonElement;
		const child = document.getElementById("nested-summary-child") as HTMLButtonElement;
		first.click();
		second.click();
		expect(first.getAttribute("aria-expanded")).toBe(String(multiple));
		expect(second.getAttribute("aria-expanded")).toBe("true");
		second.click();
		expect(second.getAttribute("aria-expanded")).toBe("false");
		child.dispatchEvent(new CustomEvent("praxity:narration-reveal", { bubbles: true }));
		expect(child.getAttribute("aria-expanded")).toBe("true");
		expect(second.getAttribute("aria-expanded")).toBe("true");
		expect(first.getAttribute("aria-expanded")).toBe(String(multiple));
	},
);

it("retains one authored label anchor before and after enhancement", async () => {
	const block = accordion(false);
	(block.data as { items: Array<{ label: string }> }).items[0].label =
		'<span id="authored-label">First</span>';
	document.body.innerHTML = renderBlockHtml(block, { enabledIslands: new Set(["accordion"]) });
	expect(document.querySelectorAll("#authored-label")).toHaveLength(1);
	await import("../../template/src/islands/island-accordion");
	expect(document.querySelectorAll("#authored-label")).toHaveLength(1);
	expect(document.getElementById("authored-label")?.closest("button")?.id).toBe(
		"accordion-summary-one",
	);
});

it("opens the closed sections around a required activity before saying what is missing", async () => {
	Element.prototype.scrollIntoView = vi.fn();
	const block = accordion(false);
	const [, second] = (block.data as { items: { children: PraxityBlock[] }[] }).items;
	(second.children[0].data as { items: { children: unknown[] }[] }).items[0].children = [
		{
			id: "tasks",
			type: "checklist",
			data: { required: true, items: [{ id: "a", text: "Task" }] },
		},
	];
	document.body.innerHTML = renderBlockHtml(block, { enabledIslands: new Set(["accordion"]) });
	const activity = document.querySelector<HTMLElement>('[data-block-id="tasks"]');
	if (!activity) throw new Error("Missing activity");
	activity.dataset.required = "true";
	activity.append(document.createElement("button"));
	await import("../../template/src/islands/island-accordion");
	expect(activity.closest('[aria-hidden="true"]')).not.toBeNull();
	expect(showRequiredValidation()).toBe(true);
	for (const id of ["accordion-summary-two", "nested-summary-child"])
		expect(document.getElementById(id)?.getAttribute("aria-expanded")).toBe("true");
	const message = document.querySelector(".praxity-required-message");
	expect(message).not.toBeNull();
	expect(message?.closest('[aria-hidden="true"]')).toBeNull();
	expect(activity.contains(document.activeElement)).toBe(true);
	clearRequiredValidation();
});

function showBlock(block: unknown, selector = '[data-block-id="tasks"]'): HTMLElement {
	Element.prototype.scrollIntoView = vi.fn();
	document.body.innerHTML = renderBlockHtml(block as PraxityBlock, {
		enabledIslands: new Set(["accordion", "card", "tabs"]),
	});
	const activity = document.querySelector<HTMLElement>(selector);
	if (!activity) throw new Error("Missing activity");
	activity.dataset.required = "true";
	activity.append(document.createElement("button"));
	return activity;
}
const text = (id: string) => ({ id, type: "text", data: { content: id } });
const required = {
	id: "tasks",
	type: "checklist",
	data: { required: true, items: [{ id: "a", text: "Task" }] },
};
const inAccordion = (child: unknown) => ({
	id: "accordion",
	type: "accordion",
	data: { items: [{ id: "one", label: "First", children: [child] }] },
});
const cards = (layout: string, back: unknown) => ({
	id: "cards",
	type: "card",
	data: {
		layout,
		items: [
			{ id: "first", front: [text("Front one")], back: [text("Back one")] },
			{ id: "second", front: [text("Front two")], back: [back] },
		],
	},
});
const hiddenAround = (node: Element | null) => node?.closest('[aria-hidden="true"]');

it.each(["single", "grid"])(
	"keeps a turned %s card open and shows the message on it",
	async (layout) => {
		const activity = showBlock(cards(layout, inAccordion(required)));
		cleanupAudio = initCardEnhancements();
		await import("../../template/src/islands/island-accordion");
		const card = activity.closest<HTMLElement>("[data-card-item]");
		const turn = card?.querySelector<HTMLElement>("[data-card-flip]");
		document.querySelector<HTMLElement>("[data-card-next]")?.click();
		turn?.click();
		for (const _press of [1, 2]) {
			expect(showRequiredValidation()).toBe(true);
			expect(turn?.getAttribute("aria-expanded")).toBe("true");
			expect(hiddenAround(document.querySelector(".praxity-required-message"))).toBeNull();
			expect(activity.contains(document.activeElement)).toBe(true);
		}
		clearRequiredValidation();
	},
);

it.each(["single", "grid"])(
	"opens the section around an unturned %s card and puts the message at its turn button",
	async (layout) => {
		const activity = showBlock(inAccordion(cards(layout, required)));
		cleanupAudio = initCardEnhancements();
		await import("../../template/src/islands/island-accordion");
		expect(showRequiredValidation()).toBe(true);
		const turn = activity
			.closest("[data-card-item]")
			?.querySelector<HTMLElement>("[data-card-flip]");
		const message = document.querySelector(".praxity-required-message");
		expect(document.getElementById("accordion-summary-one")?.getAttribute("aria-expanded")).toBe(
			"true",
		);
		expect(turn?.getAttribute("aria-expanded")).toBe("false");
		expect(document.activeElement).toBe(turn);
		expect(hiddenAround(turn ?? null)).toBeNull();
		expect(turn?.nextElementSibling).toBe(message);
		expect(turn?.getAttribute("aria-describedby")).toBe(message?.id);
		expect(turn?.hasAttribute("aria-invalid")).toBe(false);

		turn?.click();
		expect(hiddenAround(activity)).toBeNull();
		activity.dataset.completed = "true";
		document.dispatchEvent(new CustomEvent("praxity:block-interaction"));
		await vi.waitFor(() => expect(document.querySelector(".praxity-required-message")).toBeNull());
		expect(turn?.hasAttribute("aria-describedby")).toBe(false);
	},
);

const containers: Record<string, (child: string) => string> = {
	accordion: (child) => `::: accordion\n:: One\nText.\n:: Two\n${child}\n:::`,
	"narrow tabs": (child) => `::: tabs\n:: One\nText.\n:: Two\n${child}\n:::`,
	"card back": (child) => `::: cards\n:: One\nText.\n:: Two\nText.\n::: back\n${child}\n:::\n:::`,
	"slide front": (child) => `::: cards {layout=slides}\n:: One\nText.\n:: Two\n${child}\n:::`,
	"slide back": (child) =>
		`::: cards {layout=slides}\n:: One\nText.\n:: Two\nText.\n::: back\n${child}\n:::\n:::`,
};
const names = Object.keys(containers);
const inside = (paths: string[][]) => paths.flatMap((path) => names.map((name) => [...path, name]));
const [one, two, three] = [inside([[]]), inside(inside([[]])), inside(inside(inside([[]])))];
const nestings = [...one, ...two, ...three];

it.each(nestings.map((path) => [path.join(" > "), path] as const))(
	"shows a required activity inside %s, or the button that opens it",
	async (_name, path) => {
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe() {}
				disconnect() {}
			},
		);
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
		vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(200);
		Object.defineProperty(document, "fonts", {
			configurable: true,
			value: { ready: Promise.resolve() },
		});
		try {
			const read = readLesson(
				`# Page\n\n${path.reduceRight((child, name) => containers[name](child), "::: checklist {required=true}\n- [ ] Task\n:::")}\n`,
			);
			expect(read.errors).toEqual([]);
			const block = read.blocks.find(({ type }) => ["accordion", "card", "tabs"].includes(type));
			const activity = showBlock(block, '[data-block-type="checklist"]');
			cleanupAudio = initCardEnhancements();
			await import("../../template/src/islands/island-accordion");
			await import("../../template/src/islands/island-tabs");
			expect(hiddenAround(activity)).not.toBeNull();
			const backs = [...document.querySelectorAll<HTMLElement>('[data-card-side="back"]')].filter(
				(back) => back.contains(activity),
			);
			for (let turns = 0; turns <= backs.length; turns++) {
				expect(showRequiredValidation()).toBe(true);
				const message = document.querySelector(".praxity-required-message");
				const focused = document.activeElement as HTMLElement;
				expect(message).not.toBeNull();
				expect(hiddenAround(message)).toBeNull();
				expect(hiddenAround(focused)).toBeNull();
				expect(focused.getAttribute("aria-describedby")).toContain(message?.id);
				if (turns === backs.length) expect(activity.contains(focused)).toBe(true);
				else {
					expect(focused.getAttribute("aria-controls")).toBe(backs[turns].id);
					expect(focused.getAttribute("aria-expanded")).toBe("false");
					focused.click();
				}
			}
			clearRequiredValidation();
		} finally {
			Reflect.deleteProperty(document, "fonts");
			vi.restoreAllMocks();
			vi.unstubAllGlobals();
		}
	},
);

it("moves to the slide that holds a required activity when focus is on another slide", () => {
	const activity = showBlock(cards("single", required));
	cleanupAudio = initCardEnhancements();
	const [first, second] = document.querySelectorAll<HTMLElement>("[data-card-flip]");
	first.focus();
	expect(showRequiredValidation()).toBe(true);
	expect(document.activeElement).toBe(second);
	expect(hiddenAround(second)).toBeNull();
	expect(hiddenAround(activity)).not.toBeNull();
	clearRequiredValidation();
});

it("keeps required activities eligible while collapsed and recovers focus on collapse", async () => {
	document.body.innerHTML = renderBlockHtml(accordion(false), {
		enabledIslands: new Set(["accordion"]),
	});
	const panel = document.getElementById("accordion-panel-one");
	expect(panel).not.toBeNull();
	const activity = document.createElement("div");
	activity.dataset.required = "true";
	activity.dataset.blockType = "checklist";
	activity.innerHTML = '<button type="button">Complete activity</button>';
	panel?.append(activity);
	await import("../../template/src/islands/island-accordion");
	expect(checkRequiredBlocks().valid).toBe(false);
	const trigger = document.getElementById("accordion-summary-one") as HTMLButtonElement;
	trigger.click();
	activity.querySelector("button")?.focus();
	trigger.click();
	expect(document.activeElement).toBe(trigger);
	expect(trigger.getAttribute("aria-expanded")).toBe("false");
	expect(checkRequiredBlocks().valid).toBe(false);
	activity.hidden = true;
	expect(checkRequiredBlocks().valid).toBe(true);
});
