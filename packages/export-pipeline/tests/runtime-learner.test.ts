import { JSDOM } from "jsdom";
import { afterEach, expect, it, vi } from "vitest";
import type { SCORMRuntime } from "../src/scorm/types";

const page = {
	version: 1,
	courseId: "course",
	pageId: "practice",
	pageTitle: "Practice",
	currentPage: 2,
	totalPages: 3,
	currentSlug: "practice",
	availableSlugs: ["practice"],
	pageIdMap: { practice: "practice" },
	completionMethod: "allPages",
	pageRole: "content",
	strings: {},
	blockStatePolicy: { private: "device" },
};
const storage = new JSDOM("", { url: "https://course.example.org" }).window.localStorage;

async function visit(learner?: string, status = 204) {
	const { window } = new JSDOM(
		`<head>${learner ? `<meta name="praxity-learner" content="${learner}" data-signed-in-for="3600000">` : ""}</head><body><main></main><script id="praxity-host-config" type="application/json">${JSON.stringify(page)}</script><script id="praxity-deployment-config" type="application/json">{"format":"runtime","version":"version-1"}</script></body>`,
		{ url: "https://course.example.org/practice.html" },
	);
	Object.defineProperty(window, "localStorage", { value: storage });
	Object.defineProperty(window.document, "readyState", { value: "complete" });
	const fetch = vi.fn(async () => new Response(null, { status }));
	Object.assign(window, { fetch });
	Object.assign(window.HTMLDialogElement.prototype, {
		showModal(this: HTMLDialogElement) {
			this.open = true;
		},
	});
	vi.stubGlobal("window", window);
	vi.stubGlobal("document", window.document);
	vi.stubGlobal("localStorage", storage);
	vi.resetModules();
	await import("../template/src/hosts/runtime");
	const host = window as unknown as Window;
	const runtime = host.__praxityRuntime as SCORMRuntime;
	return {
		saved: () => [
			host.__praxityBlockState?.get("ordinary"),
			host.__praxityBlockState?.get("private"),
			runtime.getVisitedPages(),
		],
		save(value: string) {
			host.__praxityBlockState?.set("ordinary", value);
			host.__praxityBlockState?.set("private", value);
		},
		answer: () =>
			window.document.dispatchEvent(
				new window.CustomEvent("praxity:assessment-response", {
					detail: { blockId: "ordinary", selectedOptionIds: ["a"], attemptsUsed: 1 },
				}),
			),
		fetch,
		show: () => window.dispatchEvent(new window.Event("pageshow")),
		page: window.document.documentElement,
		notice: () => window.document.querySelector("[data-sign-in-notice] p")?.textContent,
	};
}
afterEach(() => {
	vi.unstubAllGlobals();
	storage.clear();
});

it("keeps each learner's saved work apart on a shared computer", async () => {
	const robin = await visit("robin");
	robin.save("Robin's answer");
	expect(robin.saved()).toEqual(["Robin's answer", "Robin's answer", ["practice"]]);
	const alex = await visit("alex");
	expect(alex.saved()).toEqual([undefined, undefined, ["practice"]]);
	alex.save("Alex's answer");
	const again = await visit("robin");
	expect(again.saved()).toEqual(["Robin's answer", "Robin's answer", ["practice"]]);
	expect(robin.fetch).not.toHaveBeenCalled();
});

it("closes a page left open once someone else opens the course", async () => {
	const robin = await visit("robin");
	robin.show();
	expect(robin.page.style.display).toBe("");
	await visit("alex");
	robin.answer();
	expect(robin.fetch).not.toHaveBeenCalled();
	robin.show();
	expect(robin.page.style.display).toBe("none");
});

it("tells a sign-out from an expired sign-in by the time the server gave", async () => {
	const robin = await visit("robin", 401);
	robin.answer();
	await vi.waitFor(() => expect(robin.notice()).toContain("no longer signed in"));
});

it("works without a server that names the learner, and sends nothing", async () => {
	const local = await visit();
	local.save("Kept here");
	local.answer();
	expect(local.saved()[0]).toBe("Kept here");
	expect(local.fetch).not.toHaveBeenCalled();
	const served = await visit("robin");
	served.answer();
	expect(served.saved()[0]).toBeUndefined();
	expect(served.fetch).toHaveBeenCalledTimes(1);
});
