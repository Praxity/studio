import { afterEach, expect, it, vi } from "vitest";
import { navigateFallbackPageHref, navigatePage, navigatePageAction } from "../navigate-page";
import { checkRequiredBlocks } from "../required-blocks";

afterEach(() => {
	document.documentElement.removeAttribute("data-self-check-dependencies");
	delete window.__praxityNavigatePageHref;
	delete window.__praxityLogicEngine;
	delete window.__praxityRuntime;
	document.body.replaceChildren();
});

it("blocks every forward action before the session owner arrives, with no logic or completion effects", () => {
	document.documentElement.setAttribute("data-self-check-dependencies", "A");
	const navigate = vi.fn(() => true),
		evaluate = vi.fn(),
		completion = vi.fn();
	window.__praxityNavigatePageHref = navigate;
	window.__praxityLogicEngine = { evaluate, getJumpTarget: () => "__end_lesson__" };
	window.__praxityRuntime = { setCompletion: completion };
	expect(navigateFallbackPageHref("next.html", "forward")).toBe(false);
	for (const trigger of ["linear", "button", "module"] as const)
		expect(navigatePage({ targetSlug: "next", direction: "forward", trigger })).toBe(false);
	expect(
		navigatePageAction("__end_lesson__", {
			currentPage: 1,
			currentSlug: "first",
			pages: [{ slug: "first" }],
			pageIdMap: {},
		}),
	).toBe(false);
	expect(evaluate).not.toHaveBeenCalled();
	expect(completion).not.toHaveBeenCalled();
	expect(navigate).not.toHaveBeenCalled();
	expect(navigateFallbackPageHref("previous.html", "backward")).toBe(true);
});

it.each(["selfCheck", "accordion"])(
	"a required %s lets the learner go on once the self-check in it is done",
	(blockType) => {
		let completed = false;
		const read = (id: string) =>
			id === "A" ? { ready: true, available: true, completed } : undefined;
		Object.assign(window, { __praxitySelfCheckDocument: { consumers: { read } } });
		try {
			const id = blockType === "selfCheck" ? "A" : "outer";
			document.body.innerHTML = `<div data-block-id="${id}" data-required="true" data-block-type="${blockType}"><div data-self-check data-self-check-id="A"><textarea></textarea></div></div>`;
			expect(checkRequiredBlocks().valid).toBe(false);
			completed = true;
			expect(checkRequiredBlocks().valid).toBe(true);
		} finally {
			Reflect.deleteProperty(window, "__praxitySelfCheckDocument");
		}
	},
);

it("a required block waits for every self-check in it that a rule hasn't hidden", () => {
	const done = new Set<string>();
	const read = (id: string) => ({ ready: true, available: true, completed: done.has(id) });
	Object.assign(window, { __praxitySelfCheckDocument: { consumers: { read } } });
	try {
		const check = (id: string, hidden = "") =>
			`<div ${hidden}><div data-self-check data-self-check-id="${id}"></div></div>`;
		document.body.innerHTML = `<div data-required="true" data-block-type="accordion">${check("hidden", "hidden")}${check("A")}${check("B")}</div>`;
		done.add("B");
		expect(checkRequiredBlocks().valid).toBe(false);
		done.add("A");
		expect(checkRequiredBlocks().valid).toBe(true);
	} finally {
		Reflect.deleteProperty(window, "__praxitySelfCheckDocument");
	}
});

it("refuses a raw restored completion flag before admission", () => {
	document.documentElement.setAttribute("data-self-check-dependencies", "A");
	document.body.innerHTML =
		'<div data-block-id="A" data-required="true" data-block-type="selfCheck" data-completed="true"><div data-self-check data-self-check-id="A"><textarea></textarea></div></div>';
	expect(checkRequiredBlocks().valid).toBe(false);
});
