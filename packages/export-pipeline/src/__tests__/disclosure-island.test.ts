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
const hiddenAround = (node: Element | null) => node?.closest('[aria-hidden="true"]');

it.each(["single", "grid"])("Next leaves a turned %s card open", (layout) => {
	const activity = showBlock({
		id: "cards",
		type: "card",
		data: {
			layout,
			items: [{ id: "only", front: [text("Front")], back: [required] }],
		},
	});
	cleanupAudio = initCardEnhancements();
	const turn = document.querySelector<HTMLElement>("[data-card-flip]");
	turn?.click();
	expect(showRequiredValidation()).toBe(true);
	expect(turn?.getAttribute("aria-expanded")).toBe("true");
	expect(hiddenAround(document.querySelector(".praxity-required-message"))).toBeNull();
	expect(activity.contains(document.activeElement)).toBe(true);
	clearRequiredValidation();
});

it("Next leaves every section open after Show all", async () => {
	showBlock({
		id: "accordion",
		type: "accordion",
		data: {
			items: ["one", "two", "three"].map((id) => ({
				id,
				label: id,
				children: [id === "two" ? required : text(id)],
			})),
		},
	});
	await import("../../template/src/islands/island-accordion");
	document.querySelector<HTMLElement>("[data-accordion-show-all]")?.click();
	expect(showRequiredValidation()).toBe(true);
	for (const id of ["one", "two", "three"])
		expect(document.getElementById(`accordion-summary-${id}`)?.getAttribute("aria-expanded")).toBe(
			"true",
		);
	clearRequiredValidation();
});

it.each([
	["opens for a required card set", true],
	["opens for a required activity on a card", false],
])("a closed section %s", async (_name, setIsRequired) => {
	const activity = showBlock(
		{
			id: "accordion",
			type: "accordion",
			data: {
				items: [
					{
						id: "one",
						label: "One",
						children: [
							{
								id: "cards",
								type: "card",
								data: { items: [{ id: "only", front: [required], back: [text("Back")] }] },
							},
						],
					},
				],
			},
		},
		setIsRequired ? '[data-block-id="cards"][data-block-type]' : undefined,
	);
	expect(activity.dataset.blockType).toBe(setIsRequired ? "card" : "checklist");
	cleanupAudio = initCardEnhancements();
	await import("../../template/src/islands/island-accordion");
	expect(showRequiredValidation()).toBe(true);
	expect(document.getElementById("accordion-summary-one")?.getAttribute("aria-expanded")).toBe(
		"true",
	);
	expect(document.querySelector("[data-card-flip]")?.getAttribute("aria-expanded")).toBe("false");
	clearRequiredValidation();
});

function stubTabLayout() {
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	Object.defineProperty(document, "fonts", {
		configurable: true,
		value: { ready: Promise.resolve() },
	});
}

const containers: Record<string, (child: string) => string> = {
	accordion: (child) => `::: accordion\n:: One\nText.\n:: Two\n${child}\n:::`,
	"narrow tabs": (child) => `::: tabs\n:: One\nText.\n:: Two\n${child}\n:::`,
};
const names = Object.keys(containers);
const inside = (paths: string[][]) => paths.flatMap((path) => names.map((name) => [...path, name]));

it.each(
	[...inside([[]]), ...inside(inside([[]]))].map((path) => [path.join(" > "), path] as const),
)("opens %s around a required activity", async (_name, path) => {
	stubTabLayout();
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
	vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(200);
	try {
		const read = readLesson(
			`# Page\n\n${path.reduceRight((child, name) => containers[name](child), "::: checklist {required=true}\n- [ ] Task\n:::")}\n`,
		);
		expect(read.errors).toEqual([]);
		const block = read.blocks.find(({ type }) => ["accordion", "tabs"].includes(type));
		const activity = showBlock(block, '[data-block-type="checklist"]');
		await import("../../template/src/islands/island-accordion");
		await import("../../template/src/islands/island-tabs");
		expect(hiddenAround(activity)).not.toBeNull();
		expect(showRequiredValidation()).toBe(true);
		expect(hiddenAround(activity)).toBeNull();
		expect(hiddenAround(document.querySelector(".praxity-required-message"))).toBeNull();
		expect(activity.contains(document.activeElement)).toBe(true);
		clearRequiredValidation();
	} finally {
		Reflect.deleteProperty(document, "fonts");
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	}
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

const task = "::: checklist {required=true}\n- [ ] Task\n:::";
const plainCards = (child: string, settings = "") =>
	`::: cards${settings}\n:: One\nText.\n:: Two\n${child}\n:::`;
const flipCards = (front: string, back: string, settings = "") =>
	`::: cards${settings}\n:: One\nText.\n::: back\nAnswer.\n:::\n:: Two\n${front}\n::: back\n${back}\n:::\n:::`;
const section = (child: string) => `::: accordion\n:: One\nText.\n:: Two\n${child}\n:::`;
const slides = " {layout=slides}";

it.each([
	["the front of a card", plainCards(task), 0],
	["a slide that isn't showing", plainCards(task, slides), 0],
	["the back of a card", flipCards("Text.", task), 1],
	["the back of a slide that isn't showing", flipCards("Text.", task, slides), 1],
	["a slide in a closed section", section(flipCards("Text.", task, slides)), 1],
	["a closed section on a slide's back", flipCards("Text.", section(task), slides), 1],
	["a set on another card's back", flipCards("Text.", flipCards("Text.", task)), 2],
	["slides on another slide's back", flipCards("Text.", plainCards(task, slides), slides), 1],
	["a set on a slide without a back", plainCards(flipCards("Text.", task), slides), 1],
	["the back of a card with a set on its front", flipCards(flipCards("Text.", "Text."), task), 1],
	["a set on the front of a card with a back", flipCards(flipCards("Text.", task), "Text."), 1],
	[
		"the back of a slide with a set in a section on its front",
		flipCards(section(flipCards("Text.", "Text.")), task, slides),
		1,
	],
])("Next leads the learner to a required activity on %s", async (_name, source, turns) => {
	const read = readLesson(`# Page\n\n${source}\n`);
	expect(read.errors).toEqual([]);
	const block = read.blocks.find(({ type }) => type === "card" || type === "accordion");
	const activity = showBlock(block, '[data-block-type="checklist"]');
	cleanupAudio = initCardEnhancements();
	await import("../../template/src/islands/island-accordion");
	const backs = [...document.querySelectorAll<HTMLElement>('[data-card-side="back"]')];
	const open = () => backs.filter((back) => !back.hasAttribute("aria-hidden"));
	for (let turned = 0; turned <= turns; turned++) {
		expect(showRequiredValidation()).toBe(true);
		const message = document.querySelector(".praxity-required-message");
		const focused = document.activeElement as HTMLElement;
		expect(open()).toHaveLength(turned);
		expect(message).not.toBeNull();
		expect(hiddenAround(message)).toBeNull();
		expect(hiddenAround(focused)).toBeNull();
		expect(focused.getAttribute("aria-describedby")).toContain(message?.id);
		if (turned === turns) {
			expect(activity.contains(focused)).toBe(true);
			expect(activity.nextElementSibling).toBe(message);
			continue;
		}
		const back = document.getElementById(focused.getAttribute("aria-controls") ?? "");
		expect(back?.contains(activity)).toBe(true);
		expect(focused.nextElementSibling).toBe(message);
		expect(focused.hasAttribute("aria-invalid")).toBe(false);
		focused.click();
		expect(open()).toContain(back);
	}
	clearRequiredValidation();
});

it.each([
	["card", ""],
	["slide", slides],
])(
	"Next opens a section on the front of a turned %s and leaves it turned",
	async (_name, layout) => {
		const read = readLesson(
			`# Page\n\n::: cards${layout}\n:: One\n${section(task)}\n::: back\nAnswer.\n:::\n:::\n`,
		);
		const activity = showBlock(
			read.blocks.find(({ type }) => type === "card"),
			'[data-block-type="checklist"]',
		);
		cleanupAudio = initCardEnhancements();
		await import("../../template/src/islands/island-accordion");
		const turn = document.querySelector<HTMLElement>("[data-card-flip]");
		turn?.click();
		expect(hiddenAround(activity)).not.toBeNull();
		expect(showRequiredValidation()).toBe(true);
		expect(hiddenAround(activity)).toBeNull();
		expect(activity.contains(document.activeElement)).toBe(true);
		expect(turn?.getAttribute("aria-expanded")).toBe("true");
		clearRequiredValidation();
	},
);

it("turning the cards back for narration leaves the learner's tab open", async () => {
	const read = readLesson(
		`# Page\n\n::: tabs\n:: One\nText.\n:: Two\n${flipCards("Text.", "Text.")}\n:::\n`,
	);
	showBlock(
		read.blocks.find(({ type }) => type === "tabs"),
		"[data-card-root]",
	);
	stubTabLayout();
	try {
		await import("../../template/src/islands/island-tabs");
		document
			.querySelector("[data-card-root]")
			?.dispatchEvent(
				new CustomEvent("praxity:narration-reveal", {
					bubbles: true,
					detail: { resetCards: true },
				}),
			);
		expect(
			[...document.querySelectorAll("[role=tab]")].map((tab) => tab.getAttribute("aria-selected")),
		).toEqual(["true", "false"]);
	} finally {
		Reflect.deleteProperty(document, "fonts");
		vi.unstubAllGlobals();
	}
});
