import type { LearnerStateValue } from "@praxity/shared-blocks/learner-state";
import { selfCheckContentRevision } from "@praxity/shared-blocks/self-check-state";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderBlockHtml } from "../render-block-html";

const { loadBrowserModule } = vi.hoisted(() => ({ loadBrowserModule: vi.fn() }));
vi.mock("../../template/src/island-loader", () => ({ loadBrowserModule }));
vi.mock("@praxity/shared-blocks/motion", () => ({ installEntranceMotionGlobal: vi.fn() }));
const content = {
	task: "Explain.",
	model: "A reason.",
	parts: [{ id: "reason", label: "Reason", missed: "Add a reason.", evidence: null }],
};
vi.mock("../../template/src/self-check-asset", () => ({
	loadSelfCheckAsset: async () => {
		await new Promise((done) => setTimeout(done, 120));
		return { content };
	},
}));

const islands = {
	checklist: () => import("../../template/src/islands/island-checklist"),
	rating: () => import("../../template/src/islands/island-rating"),
	signature: () => import("../../template/src/islands/island-signature"),
	logic: () => import("../../template/src/islands/island-logic"),
	"self-check": () => import("../../template/src/islands/island-self-check"),
};
type Script = keyof typeof islands | "tooltip";

const blocks = {
	checklist: {
		id: "checks",
		type: "checklist",
		data: { title: "Ready?", items: ["one", "two", "three"].map((id) => ({ id, text: id })) },
	},
	rating: { id: "sure", type: "rating", data: { label: "Sure?", maxValue: 3, style: "numeric" } },
	signature: { id: "sign", type: "signature", data: { mode: "type", label: "Sign" } },
	"self-check": {
		id: "why",
		type: "selfCheck",
		data: { required: false, content: { task: content.task, parts: [{ id: "reason" }] } },
	},
};
const when = (source: string, field: string, value: unknown, comparison = "is") => ({
	source: `block:${source}`,
	field,
	comparison,
	value,
});
const add = (id: string, operator: "and" | "or", ...rules: unknown[]) => ({
	blockId: id,
	conditions: { operator, rules },
	actions: [{ type: "setVariable", target: "score", value: { operation: "add", operand: 1 } }],
});
const finished = add("finished", "and", when("checks", "isCompleted", true));

let data: string;
let answers: Map<string, LearnerStateValue>;
const doms: JSDOM[] = [];

beforeEach(() => {
	data = "{}";
	answers = new Map();
});
afterEach(() => {
	for (const dom of doms.splice(0)) dom.window.close();
	vi.unstubAllGlobals();
	loadBrowserModule.mockReset();
});

const score = () => JSON.parse(data).v?.score ?? 0;
const eventually = <T>(read: () => T) => expect.poll(read, { timeout: 5000 });
const settle = (ms = 60) => new Promise((done) => setTimeout(done, ms));

async function visit({
	rules = [finished] as unknown[],
	page = ["checklist"] as Script[],
	arrive = [...page, "logic"] as Script[],
	fail = [] as Script[],
	early = [] as string[],
	name = "",
	observe = false,
	elsewhere = false,
	before = (_script: Script, _win: Window & typeof globalThis) => {},
} = {}) {
	vi.resetModules();
	const withRules = rules.length > 0;
	const wanted = [...page, ...(withRules ? ["logic"] : [])] as Script[];
	const list = page.flatMap((type) =>
		type === "tooltip" || (elsewhere && type === "self-check")
			? []
			: [blocks[type as keyof typeof blocks]],
	);
	const config = {
		courseId: "course",
		pageId: "page",
		pageIdMap: { page: "page" },
		blocks: list,
		logic: { variables: [{ name: "score", dataType: "number", defaultValue: 0 }], rules },
	};
	const deps = page.includes("self-check") ? ' data-self-check-dependencies="why"' : "";
	const markup = list
		.map((block) =>
			renderBlockHtml(block as unknown as PraxityBlock, {
				enabledIslands: new Set(["checklist", "rating", "signature", "selfCheck"]),
			}).replace(
				'data-self-check-id="why"',
				`data-self-check-id="why" data-self-check-src="why.json" data-self-check-revision="${selfCheckContentRevision(content)}"`,
			),
		)
		.join("");
	const dom = new JSDOM(
		`<html lang="en"${deps} data-praxity-islands="${wanted.map((s) => (s === "self-check" ? "selfCheck" : s))}"><head><script src="island-loader.js"></script></head><body>${markup}<script id="praxity-config" type="application/json">${JSON.stringify(config)}</script></body></html>`,
		{ url: "https://course.example/page.html", pretendToBeVisual: true },
	);
	doms.push(dom);
	const win = dom.window as unknown as Window & typeof globalThis;
	const doc = win.document;
	for (const [key, value] of Object.entries({
		window: win,
		document: doc,
		location: win.location,
		Event: win.Event,
		CustomEvent: win.CustomEvent,
		Element: win.Element,
		HTMLElement: win.HTMLElement,
		HTMLInputElement: win.HTMLInputElement,
		MutationObserver: win.MutationObserver,
		FocusEvent: win.FocusEvent,
		Node: win.Node,
		requestAnimationFrame: win.requestAnimationFrame.bind(win),
		cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
		__PRAXITY_SELF_CHECK_BUILD__: "order-test",
		__PRAXITY_SELF_CHECK_SUPPORT__: "self-check-support.js",
		__PRAXITY_SELF_CHECK_DOCUMENT__: "self-check-document.js",
	}))
		vi.stubGlobal(key, value);
	const { installEarlyAnswers } = await import("../../template/src/early-answers");
	installEarlyAnswers(doc, win);
	const saves = vi.fn((id: string, value: LearnerStateValue) => void answers.set(id, value));
	const owned = page.includes("rating") || page.includes("self-check");
	if (page.includes("self-check")) {
		await import("../../template/src/islands/self-check-implementation");
		Object.assign(win, {
			PraxitySelfCheckIsland: await import("../../template/src/islands/island-self-check"),
		});
		const { selfCheckSupport } = await import("../../template/src/islands/self-check-support");
		Object.assign(win, { __praxitySelfCheckSupport: selfCheckSupport });
	}
	if (owned) {
		const { selfCheckDocument } = await import("../../template/src/self-check-document");
		selfCheckDocument(doc);
	}
	Object.assign(win, {
		__praxityRuntime: {
			getSuspendData: () => data,
			setSuspendData: (value: string) => {
				data = value;
			},
			commit() {},
		},
		__praxityBlockState: { get: (id: string) => answers.get(id), set: saves },
	});
	const seen = new Map<string, () => void>();
	if (observe)
		vi.stubGlobal(
			"IntersectionObserver",
			class {
				see: () => void;
				constructor(report: (entries: { isIntersecting: boolean }[]) => void) {
					this.see = () => report([{ isIntersecting: true }]);
				}
				observe(mount: HTMLElement) {
					seen.set(mount.dataset.island ?? "", this.see);
				}
				disconnect() {}
			},
		);
	const gates = new Map<string, () => void>();
	const arrived = new Map<string, Promise<unknown>>();
	loadBrowserModule.mockImplementation(async (url: string) => {
		if (url.includes("self-check-support"))
			return import("../../template/src/islands/self-check-support");
		const script = (url.match(/island-([\w-]+)\.js/)?.[1] ?? "") as Script;
		await new Promise<void>((open) => gates.set(script, open));
		if (fail.includes(script)) throw new Error("offline");
		const module = islands[script as keyof typeof islands]();
		arrived.set(script, module);
		return module;
	});
	await import("../../template/src/island-bootstrap");
	seen.get(arrive[0])?.();
	const box = (id: string) =>
		doc.querySelector(`[data-block-id="checks"] input[value="${id}"]`) as HTMLInputElement;
	const typed = doc.querySelector<HTMLInputElement>('[data-block-id="sign"] input');
	const write = () => {
		if (!typed || !name) return;
		typed.focus();
		typed.value = name;
		typed.dispatchEvent(new win.Event("input", { bubbles: true }));
	};
	for (const id of early) box(id).click();
	write();
	const shown: string[][] = [];
	const ticked = () =>
		[...doc.querySelectorAll<HTMLInputElement>('[data-block-id="checks"] input:checked')].map(
			(input) => input.value,
		);
	for (const [index, script] of arrive.entries()) {
		seen.get(arrive[index + 1])?.();
		await settle(0);
		before(script, win);
		gates.get(script)?.();
		await settle(0);
		await arrived.get(script);
		await settle();
		shown.push(ticked());
	}
	await settle(250);
	return {
		ticked,
		shown,
		saves,
		box,
		doc,
	};
}

const saved = (...checkedItemIds: string[]) => answers.set("checks", { checkedItemIds });

const visitBeforeTheRule = async (options: { page?: Script[]; arrive?: Script[] }) => {
	const rules = [add("old", "and", when("checks", "completedCount", 9))];
	await visit({ ...options, rules });
	await eventually(() => JSON.parse(data).r).toEqual({ old: 0 });
};

describe.each<[string, Script[]]>([
	["the activity first", ["checklist", "logic"]],
	["the rules first", ["logic", "checklist"]],
])("with %s", (_name, arrive) => {
	it("counts the only missing tick once, and not again on the next visit", async () => {
		saved("one", "two");
		await visit({ arrive, early: ["three"] });
		await eventually(score).toBe(1);
		await visit({ arrive });
		await eventually(score).toBe(1);
		await eventually(() => answers.get("checks")).toEqual({
			checkedItemIds: ["one", "two", "three"],
		});
	});

	it("counts a rule the author added after an earlier visit that left the list untouched", async () => {
		await visitBeforeTheRule({ arrive });
		await visit({ arrive, early: ["one", "two", "three"] });
		await eventually(score).toBe(1);
		await visit({ arrive });
		await eventually(score).toBe(1);
	});

	it("counts the last tick after a visit that never reached the activity", async () => {
		saved("one", "two");
		await visit({ arrive: ["logic"] });
		await visit({ arrive, early: ["three"] });
		await eventually(score).toBe(1);
		await visit({ arrive });
		await eventually(score).toBe(1);
	});

	it("does not count work finished before the rule existed", async () => {
		await visitBeforeTheRule({ arrive });
		saved("one", "two", "three");
		await visit({ arrive });
		await eventually(score).toBe(0);
	});

	it.each([1, 2, 3])("lets the rules see %i of three early ticks", async (count) => {
		const rules = [add("some", "and", when("checks", "completedCount", count))];
		await visit({ arrive, rules, early: ["one", "two", "three"] });
		await eventually(score).toBe(1);
	});
});

it.each<[Script[]]>([
	[["checklist", "logic", "rating"]],
	[["checklist", "rating", "logic"]],
	[["rating", "checklist", "logic"]],
	[["logic", "checklist", "rating"]],
	[["logic", "rating", "checklist"]],
])("counts a rule that reads two activities when scripts arrive as %j", async (arrive) => {
	const page: Script[] = ["checklist", "rating"];
	await visitBeforeTheRule({ page });
	answers.set("sure", { value: 2 });
	const rules = [
		add("both", "and", when("checks", "isCompleted", true), when("sure", "isCompleted", true)),
	];
	const early = ["one", "two", "three"];
	await visit({ page, rules, arrive, early });
	await eventually(score).toBe(1);
	await visit({ page, rules, arrive });
	await eventually(score).toBe(1);
});

it.each<[Script[]]>([
	[["checklist", "logic", "self-check"]],
	[["self-check", "checklist", "logic"]],
])("counts on a page whose rules also read a self-check, as %j", async (arrive) => {
	const page: Script[] = ["checklist", "self-check"];
	await visitBeforeTheRule({ page });
	const rules = [finished, { ...add("why", "and", when("why", "isCompleted", true)) }];
	await visit({ page, rules, arrive, early: ["one", "two", "three"] });
	await eventually(score).toBe(1);
});

it("gives nothing for a tick in a list that a rule then hides", async () => {
	const hide = {
		blockId: "hide",
		conditions: {
			operator: "and",
			rules: [{ source: "variable:score", comparison: "is", value: 0 }],
		},
		actions: [{ type: "hide", target: "checks" }],
	};
	const early = ["one", "two", "three"];
	const { doc } = await visit({ rules: [hide, finished], early });
	expect(doc.querySelector<HTMLElement>('[data-block-id="checks"]')?.hidden).toBe(true);
	expect(score()).toBe(0);
});

it("saves the answer when the rules script fails", async () => {
	const { ticked } = await visit({ early: ["one"], fail: ["logic"] });
	await eventually(ticked).toEqual(["one"]);
	await eventually(() => answers.get("checks")).toEqual({ checkedItemIds: ["one"] });
});

it("saves the answer on a self-check page when the rules script fails", async () => {
	await visit({
		page: ["checklist", "self-check"],
		early: ["one"],
		fail: ["logic"],
	});
	await eventually(() => answers.get("checks")).toEqual({ checkedItemIds: ["one"] });
});

it("shows the saved ticks while the rules script is still on its way", async () => {
	saved("one");
	const { shown, saves } = await visit({ arrive: ["checklist"], early: ["two"] });
	expect(shown).toEqual([["one"]]);
	expect(saves).not.toHaveBeenCalled();
});

it("waits for nothing on a page without rules", async () => {
	const page: Script[] = ["checklist", "rating"];
	const { ticked } = await visit({ page, rules: [], arrive: ["checklist"], early: ["one"] });
	await eventually(ticked).toEqual(["one"]);
});

it("signs with the early name and counts it once", async () => {
	const page: Script[] = ["signature"];
	const rules = [add("signed", "and", when("sign", "isSigned", true))];
	await visit({ page, rules, name: "Ada" });
	await eventually(score).toBe(1);
	await visit({ page, rules });
	await eventually(score).toBe(1);
	await eventually(() => answers.get("sign")).toEqual({
		completed: true,
		method: "type",
		typedValue: "Ada",
	});
});

it("gives the rules their first look on a self-check page when an unrelated script fails", async () => {
	const page: Script[] = ["checklist", "self-check", "tooltip"];
	await visitBeforeTheRule({ page });
	const answer = { answer: "A reason.", ticked: [] };
	const contentRevision = selfCheckContentRevision(content);
	answers.set("why", {
		version: 1,
		kind: "self-check",
		draft: { ...answer, shown: false },
		submitted: { ...answer, shown: true, contentRevision },
	});
	const rules = [finished, add("why", "and", when("why", "isCompleted", true))];
	const arrive: Script[] = ["checklist", "logic", "tooltip", "self-check"];
	const early = ["one", "two", "three"];
	await visit({ page, rules, arrive, early, fail: ["tooltip"] });
	await eventually(score).toBe(1);
});

it("saves the answer when the self-check's script comes after its box was given up on", async () => {
	const page: Script[] = ["checklist", "self-check"];
	await visit({
		page,
		arrive: ["checklist", "logic", "self-check"],
		early: ["one"],
		before(script, win) {
			if (script === "self-check") win.__praxitySelfCheckDocument?.answers.detach("selfCheck");
		},
	});
	await eventually(() => answers.get("checks")).toEqual({ checkedItemIds: ["one"] });
});

it.each([
	["on this page", false],
	["on another page", true],
])("saves the answer when the script of a self-check %s fails", async (_name, elsewhere) => {
	const page: Script[] = ["checklist", "self-check"];
	await visit({ page, early: ["one"], fail: ["self-check"], elsewhere });
	await eventually(() => answers.get("checks")).toEqual({ checkedItemIds: ["one"] });
});

it("also waits for a script asked for during the wait", async () => {
	const page: Script[] = ["checklist", "signature"];
	await visitBeforeTheRule({ page });
	answers.set("sign", { completed: true, method: "type", typedValue: "Ada" });
	const both = add(
		"both",
		"and",
		when("checks", "isCompleted", true),
		when("sign", "isSigned", true),
	);
	const arrive: Script[] = ["checklist", "logic", "signature"];
	const early = ["one", "two", "three"];
	await visit({
		page,
		rules: [both],
		arrive,
		early,
		observe: true,
	});
	await eventually(score).toBe(1);
});

it("doesn't enter an answer once the learner record it was given for is replaced", async () => {
	const page: Script[] = ["checklist", "rating"];
	const replacement = vi.fn();
	const { saves, ticked } = await visit({
		page,
		early: ["one"],
		before(script, win) {
			if (script === "logic")
				Object.defineProperty(win, "__praxityBlockState", {
					configurable: true,
					writable: true,
					value: { get: () => undefined, set: replacement },
				});
		},
	});
	expect(ticked()).toEqual([]);
	expect(saves).not.toHaveBeenCalled();
	expect(replacement).not.toHaveBeenCalled();
});

it("doesn't sign an early name once the learner turns to drawing", async () => {
	const { doc } = await visit({
		page: ["signature"],
		name: "Ada",
		before(script, win) {
			if (script === "logic")
				win.document.querySelector<HTMLElement>('[data-block-id="sign"] [role="tab"]')?.click();
		},
	});
	expect(doc.querySelector<HTMLElement>('[data-block-id="sign"]')?.dataset.signed).toBe("false");
	await eventually(() => answers.get("sign")).toEqual({
		completed: false,
		method: "draw",
		typedValue: "Ada",
	});
});
