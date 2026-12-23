// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sendRuntimeAnswers } from "../template/src/hosts/runtime-answers";

let status: number | "offline";
const sent: Record<string, unknown>[] = [];
sendRuntimeAnswers(window, "version-1");

const answer = (detail: Record<string, unknown>, before?: (event: Event) => void) => {
	const event = new CustomEvent("praxity:assessment-response", { detail, cancelable: true });
	before?.(event);
	document.dispatchEvent(event);
};
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
	vi.useFakeTimers();
	sent.length = 0;
	status = 204;
	vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
		sent.push(JSON.parse(init.body as string));
		if (status === "offline") throw new TypeError("Failed to fetch");
		return new Response(null, { status });
	});
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it.each([
	[{ selectedOptionIds: ["b"] }, ["b"], "selected"],
	[{ selectedOptionIds: [], result: "neutral" }, [], "dont-know"],
])("sends %j", async (detail, selectedOptionIds, response) => {
	answer({ blockId: "question", ...detail });
	await settle();
	expect(sent).toEqual([
		{
			attemptId: expect.any(String),
			kind: "choice-attempt",
			contentVersion: "version-1",
			questionId: "question",
			selectedOptionIds,
			response,
			age: 0,
		},
	]);
});

it("sends nothing for a written answer or an answer the page refused", async () => {
	answer({ blockId: "question", responseText: "My private words" });
	answer({ blockId: "question", selectedOptionIds: ["b"] }, (event) => event.preventDefault());
	await settle();
	expect(sent).toEqual([]);
});

it.each(["offline", 429, 503] as const)("sends the same answer again after %s", async (failure) => {
	status = failure;
	answer({ blockId: "question", selectedOptionIds: ["b"] });
	await settle();
	status = 204;
	await vi.advanceTimersByTimeAsync(30_000);
	expect(sent).toHaveLength(2);
	expect(sent[1]).toEqual({ ...sent[0], age: 30_000 });
	await vi.advanceTimersByTimeAsync(300_000);
	expect(sent).toHaveLength(2);
});

it("waits longer after each failure, up to ten minutes", async () => {
	status = 503;
	answer({ blockId: "question", selectedOptionIds: ["b"] });
	await vi.advanceTimersByTimeAsync(3_600_000);
	expect(sent.map(({ age }) => age)).toEqual([
		0, 30_000, 90_000, 210_000, 450_000, 930_000, 1_530_000, 2_130_000, 2_730_000, 3_330_000,
	]);
	status = 204;
	await vi.advanceTimersByTimeAsync(600_000);
	expect(sent).toHaveLength(11);
});

it("sends the waiting answers as soon as another one succeeds", async () => {
	status = 503;
	answer({ blockId: "first", selectedOptionIds: ["b"] });
	await vi.advanceTimersByTimeAsync(40_000);
	status = 204;
	answer({ blockId: "second", selectedOptionIds: ["c"] });
	await settle();
	expect(sent.map(({ questionId, age }) => [questionId, age])).toEqual([
		["first", 0],
		["first", 30_000],
		["second", 0],
		["first", 40_000],
	]);
	await vi.advanceTimersByTimeAsync(600_000);
	expect(sent).toHaveLength(4);
});

it("sends an answer from a plain http address, where the browser has no randomUUID", async () => {
	vi.stubGlobal("crypto", {
		getRandomValues: (bytes: Uint8Array) => bytes.fill(255),
	});
	answer({ blockId: "question", selectedOptionIds: ["b"] });
	await settle();
	expect(sent.map(({ attemptId }) => attemptId)).toEqual(["ffffffff-ffff-4fff-bfff-ffffffffffff"]);
});

it.each([400, 401, 403, 409])("doesn't send again after %i", async (refusal) => {
	status = refusal;
	answer({ blockId: "question", selectedOptionIds: ["b"] });
	await vi.advanceTimersByTimeAsync(300_000);
	window.dispatchEvent(new Event("pagehide"));
	await settle();
	expect(sent).toHaveLength(1);
});

it.each(["online", "pagehide"])("sends waiting answers on %s", async (name) => {
	status = "offline";
	answer({ blockId: "question", selectedOptionIds: ["b"] });
	await settle();
	status = 204;
	window.dispatchEvent(new Event(name));
	await settle();
	expect(sent.map(({ attemptId }) => attemptId)).toEqual([sent[0].attemptId, sent[0].attemptId]);
	await vi.advanceTimersByTimeAsync(300_000);
	expect(sent).toHaveLength(2);
});
