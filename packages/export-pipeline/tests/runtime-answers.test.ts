import { JSDOM, VirtualConsole } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { enhanceHighlight } from "../src/patterns/highlight/enhance";
import { renderHighlight } from "../src/patterns/highlight/render";
import { followPageLearner } from "../template/src/hosts/page-learner";
import { sendRuntimeAnswers } from "../template/src/hosts/runtime-answers";

const HOUR = 3_600_000;
type Reply = number | "offline" | "pending";
let storage: Storage;
let reply: Reply;
let sent: { learner: string; body: Record<string, unknown> }[];

function openPage(learner = "robin", { signedInFor = HOUR, lang = "en", store = true } = {}) {
	let reloads = 0;
	const virtualConsole = new VirtualConsole();
	virtualConsole.on("jsdomError", (error) => {
		if (error.message.includes("navigation")) reloads++;
	});
	const { window } = new JSDOM(`<html lang="${lang}"><body><main></main></body></html>`, {
		url: "https://course.example.org/lesson.html",
		pretendToBeVisual: true,
		virtualConsole,
	});
	const win = window as unknown as Window & typeof globalThis;
	Object.defineProperty(win, "localStorage", {
		get() {
			if (!store) throw new DOMException("Blocked", "SecurityError");
			return storage;
		},
	});
	Object.assign(win.HTMLDialogElement.prototype, {
		showModal(this: HTMLDialogElement) {
			this.open = true;
		},
		close(this: HTMLDialogElement) {
			this.open = false;
			this.dispatchEvent(new win.Event("close"));
		},
	});
	Object.assign(win, {
		setTimeout: globalThis.setTimeout,
		clearTimeout: globalThis.clearTimeout,
		fetch: async (_url: string, init: RequestInit) => {
			sent.push({
				learner: (init.headers as Record<string, string>)["Praxity-Learner"],
				body: JSON.parse(init.body as string),
			});
			if (reply === "offline") throw new TypeError("Failed to fetch");
			if (reply === "pending") return new Promise<Response>(() => {});
			return new Response(null, { status: reply });
		},
	});
	sendRuntimeAnswers(win, {
		version: "version-1",
		learner,
		isCurrent: followPageLearner(win, learner),
		signedInUntil: Date.now() + signedInFor,
	});
	const dialog = win.document.querySelector<HTMLDialogElement>("dialog[data-sign-in-notice]");
	return {
		answer(detail: Record<string, unknown> = {}, before?: (event: Event) => void) {
			const event = new win.CustomEvent("praxity:assessment-response", {
				detail: { blockId: "question", selectedOptionIds: ["b"], attemptsUsed: 1, ...detail },
				cancelable: true,
			});
			before?.(event);
			win.document.dispatchEvent(event);
			return settle();
		},
		highlight(blockId: string) {
			vi.stubGlobal("CustomEvent", win.CustomEvent);
			const passages = ["a", "b", "c"].map((id) => ({
				id,
				text: `Passage ${id}`,
				key: id !== "b",
			}));
			const block = win.document.createElement("div");
			block.dataset.blockId = blockId;
			block.innerHTML = renderHighlight(
				{ mode: "key", title: "Pause", paragraphs: [passages] },
				{ prefix: "hl", lang, headingLevel: 2 },
			);
			win.document.body.append(block);
			enhanceHighlight(block.querySelector("[data-highlight]") as HTMLElement);
			return (name: string) => {
				block.querySelector<HTMLElement>(`[data-highlight-${name}]`)?.click();
				return settle();
			};
		},
		fire(name: string, target: EventTarget = win) {
			target.dispatchEvent(new win.Event(name));
			return settle();
		},
		notice: () => (dialog?.open ? dialog.querySelector("p")?.textContent : ""),
		close: () => dialog?.querySelector("button")?.click(),
		escape: () => dialog?.close(),
		reloads: () => reloads,
		link: () => win.document.querySelector<HTMLAnchorElement>("[data-sign-in-notice] a")?.href,
		document: win.document,
	};
}
const settle = () => vi.advanceTimersByTimeAsync(0);
const waiting = () =>
	Object.keys(storage).filter((key) => key.startsWith("praxity-answer:")).length;
const questions = () => sent.map(({ learner, body }) => [learner, body.questionId]);

beforeEach(() => {
	vi.useFakeTimers();
	storage = new JSDOM("", { url: "https://course.example.org" }).window.localStorage;
	sent = [];
	reply = 204;
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it.each([
	[{ selectedOptionIds: ["b"], attemptsUsed: 2 }, ["b"], "selected", 2],
	[{ selectedOptionIds: [], result: "neutral" }, [], "dont-know", 1],
])("sends %j for the page's learner", async (detail, selectedOptionIds, response, attempt) => {
	await openPage().answer(detail);
	expect(sent).toEqual([
		{
			learner: "robin",
			body: {
				attemptId: expect.any(String),
				kind: "choice-attempt",
				contentVersion: "version-1",
				questionId: "question",
				selectedOptionIds,
				response,
				try: attempt,
				age: 0,
			},
		},
	]);
	expect(waiting()).toBe(0);
});

it("sends the passages marked in a highlight, and starts again after Start over", async () => {
	const page = openPage();
	const select = page.highlight("passage-question");
	for (const name of ["check", "chunk=c", "chunk=a", "check", "restart", "chunk=b", "check"])
		await select(name);
	const answer = (selectedOptionIds: string[]) => ({
		learner: "robin",
		body: {
			attemptId: expect.any(String),
			kind: "choice-attempt",
			contentVersion: "version-1",
			questionId: "passage-question",
			selectedOptionIds,
			response: "selected",
			try: 1,
			age: 0,
		},
	});
	expect(sent).toEqual([answer(["a", "c"]), answer(["b"])]);
	expect(waiting()).toBe(0);
});

it("sends nothing for an answer that carries text or one the page refused", async () => {
	const page = openPage();
	await page.answer({ selectedOptionIds: undefined, responseText: "My private words" });
	await page.answer({}, (event) => event.preventDefault());
	expect(sent).toEqual([]);
	expect(waiting()).toBe(0);
});

it.each(["offline", 429, 503] as const)("sends the same answer again after %s", async (failure) => {
	reply = failure;
	const page = openPage();
	await page.answer();
	reply = 204;
	await vi.advanceTimersByTimeAsync(30_000);
	expect(sent).toHaveLength(2);
	expect(sent[1]).toEqual({ learner: "robin", body: { ...sent[0].body, age: 30_000 } });
	await vi.advanceTimersByTimeAsync(300_000);
	expect(sent).toHaveLength(2);
	expect(page.notice()).toBe("");
});

it("waits longer after each failure, up to ten minutes", async () => {
	reply = 503;
	await openPage().answer();
	await vi.advanceTimersByTimeAsync(3_600_000);
	expect(sent.map(({ body }) => body.age)).toEqual([
		0, 30_000, 90_000, 210_000, 450_000, 930_000, 1_530_000, 2_130_000, 2_730_000, 3_330_000,
	]);
	reply = 204;
	await vi.advanceTimersByTimeAsync(600_000);
	expect(sent).toHaveLength(11);
});

it("sends the waiting answers as soon as another one succeeds", async () => {
	reply = 503;
	const page = openPage();
	await page.answer({ blockId: "first" });
	await vi.advanceTimersByTimeAsync(40_000);
	reply = 204;
	await page.answer({ blockId: "second" });
	expect(sent.map(({ body }) => [body.questionId, body.age])).toEqual([
		["first", 0],
		["first", 30_000],
		["second", 0],
		["first", 40_000],
	]);
	await vi.advanceTimersByTimeAsync(600_000);
	expect(sent).toHaveLength(4);
});

it("sends an answer from a plain http address, where the browser has no randomUUID", async () => {
	vi.stubGlobal("crypto", { getRandomValues: (bytes: Uint8Array) => bytes.fill(255) });
	await openPage().answer();
	expect(sent[0].body.attemptId).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
});

it.each([400, 403, 409])("doesn't send or keep an answer after %i", async (refusal) => {
	reply = refusal;
	const page = openPage();
	await page.answer();
	await vi.advanceTimersByTimeAsync(300_000);
	await page.fire("pagehide");
	expect(sent).toHaveLength(1);
	expect(waiting()).toBe(0);
});

it.each(["online", "pagehide"])("sends waiting answers on %s", async (name) => {
	reply = "offline";
	const page = openPage();
	await page.answer();
	reply = 204;
	await page.fire(name);
	expect(sent.map(({ body }) => body.attemptId)).toEqual([
		sent[0].body.attemptId,
		sent[0].body.attemptId,
	]);
	await vi.advanceTimersByTimeAsync(300_000);
	expect(sent).toHaveLength(2);
});

it("sends an answer the last page couldn't deliver, only for the learner who gave it", async () => {
	reply = "offline";
	await openPage("robin").answer();
	reply = 204;
	await vi.advanceTimersByTimeAsync(5_000);
	openPage("alex");
	await settle();
	expect(sent).toHaveLength(1);
	openPage("robin");
	await settle();
	expect(sent[1]).toEqual({ learner: "robin", body: { ...sent[0].body, age: 5_000 } });
	expect(waiting()).toBe(0);
});

it("sends an answer again when the page closed before the reply", async () => {
	reply = "pending";
	await openPage().answer();
	reply = 204;
	openPage();
	await settle();
	expect(sent[1].body.attemptId).toBe(sent[0].body.attemptId);
	expect(waiting()).toBe(0);
});

it("keeps an answer checked after the sign-in expired and says how to save it", async () => {
	const page = openPage("robin", { signedInFor: HOUR });
	await vi.advanceTimersByTimeAsync(HOUR);
	reply = 401;
	await page.answer();
	expect(page.notice()).toBe(
		"Your sign-in has expired. Your latest answers haven't been saved to the course yet. Sign in again on this device with the same email address to save them.",
	);
	expect(page.link()).toBe("https://course.example.org/lesson.html");
	expect(waiting()).toBe(1);
	reply = 204;
	openPage("alex");
	await settle();
	expect(sent).toHaveLength(1);
	await page.fire("visibilitychange", page.document);
	expect(sent).toHaveLength(2);
	expect(page.notice()).toBe("");
	expect(waiting()).toBe(0);
});

it("says it in French on a French page", async () => {
	const page = openPage("robin", { signedInFor: 0, lang: "fr-CA" });
	reply = 401;
	await page.answer();
	expect(page.notice()).toBe(
		"Votre connexion a expiré. Vos dernières réponses n’ont pas encore été enregistrées dans le cours. Reconnectez-vous sur cet appareil avec la même adresse courriel pour les enregistrer.",
	);
});

it.each([
	["the learner signed out", 401],
	["someone else signed in", 412],
])("drops an answer given after %s, and keeps the learner's earlier one", async (_, refusal) => {
	reply = "offline";
	const page = openPage();
	await page.answer({ blockId: "earlier" });
	reply = refusal;
	await page.answer({ blockId: "later" });
	expect(page.notice()).toBe(
		"The person who opened this page is no longer signed in, so the last answer wasn't saved. Open the page again, then answer the question again.",
	);
	await page.fire("online");
	expect(questions()).toEqual([
		["robin", "earlier"],
		["robin", "later"],
		["robin", "earlier"],
	]);
	reply = 204;
	sent = [];
	openPage("alex");
	await settle();
	expect(sent).toEqual([]);
	openPage("robin");
	await settle();
	expect(questions()).toEqual([["robin", "earlier"]]);
	expect(waiting()).toBe(0);
});

it("still sends answers when the browser blocks storage", async () => {
	reply = 503;
	const page = openPage("robin", { store: false });
	await page.answer();
	reply = 204;
	await vi.advanceTimersByTimeAsync(30_000);
	expect(sent).toHaveLength(2);
});

it("lets the learner close the expired notice and keep working", async () => {
	const page = openPage("robin", { signedInFor: 0 });
	reply = 401;
	await page.answer({ blockId: "first" });
	page.close();
	expect(page.notice()).toBe("");
	await page.answer({ blockId: "second" });
	expect(page.notice()).toBe("");
	reply = 204;
	sent = [];
	openPage();
	await settle();
	expect(questions()).toEqual([
		["robin", "first"],
		["robin", "second"],
	]);
});

it("keeps a page that was left open closed to the next person", async () => {
	const page = openPage();
	reply = 412;
	await page.answer();
	page.escape();
	await settle();
	expect(page.notice()).toContain("no longer signed in");
});

it("neither keeps nor sends an answer once someone else has opened the course", async () => {
	const page = openPage("robin");
	openPage("alex");
	reply = "offline";
	await page.answer();
	expect(page.notice()).toContain("the last answer wasn't saved");
	expect(sent).toEqual([]);
	expect(Object.keys(storage)).toEqual(["praxity-learner"]);
});

it.each(["storage", "pageshow", "visibilitychange"])(
	"opens the page again on %s only when someone else has opened the course",
	async (name) => {
		const page = openPage("robin");
		const target = name === "visibilitychange" ? page.document : undefined;
		openPage("robin");
		await page.fire(name, target);
		expect(page.reloads()).toBe(0);
		openPage("alex");
		await page.fire(name, target);
		expect(page.reloads()).toBe(1);
		expect(page.document.documentElement.style.display).toBe("none");
	},
);

it("doesn't open its own page again and again when the browser can't record its learner", async () => {
	openPage("robin");
	const setItem = vi.spyOn(Object.getPrototypeOf(storage), "setItem").mockImplementation(() => {
		throw new DOMException("Full", "QuotaExceededError");
	});
	const page = openPage("alex");
	await page.fire("pageshow");
	expect(page.reloads()).toBe(0);
	await page.answer();
	setItem.mockRestore();
	expect(questions()).toEqual([["alex", "question"]]);
});

it("keeps what a learner typed out of the browser's history, which refills a page after Back", async () => {
	const { document } = openPage();
	const main = document.querySelector("main") as HTMLElement;
	main.innerHTML =
		'<textarea></textarea><input type="radio"><form><textarea></textarea></form><select></select>';
	await settle();
	const controls = [...main.querySelectorAll<HTMLTextAreaElement>("textarea,input,select")];
	expect(controls.map((control) => control.getAttribute("autocomplete"))).toEqual([
		"off",
		"off",
		"off",
		"off",
	]);
	expect(
		[controls[0], controls[2], controls[3]].map((control) =>
			control.form?.getAttribute("autocomplete"),
		),
	).toEqual(["off", "off", "off"]);
});

it("ignores a stored answer it can't read", async () => {
	storage.setItem("praxity-answer:robin:broken", "{");
	openPage();
	await settle();
	expect(sent).toEqual([]);
	expect(waiting()).toBe(0);
});
