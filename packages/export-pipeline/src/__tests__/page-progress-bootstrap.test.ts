/** @vitest-environment jsdom */
import { beforeEach, expect, it, vi } from "vitest";

const { loadBrowserModule } = vi.hoisted(() => ({ loadBrowserModule: vi.fn() }));
vi.mock("../../template/src/island-loader", () => ({
	loadBrowserModule,
	islandNamesForPreview: (names: Iterable<string>) => [...names],
}));
vi.mock("@praxity/shared-blocks/motion", () => ({ installEntranceMotionGlobal: vi.fn() }));

beforeEach(() => {
	vi.resetModules();
	loadBrowserModule.mockReset();
	delete window.__praxitySelfCheckDocument;
	document.documentElement.dataset.praxityIslands = "nav,pageProgress";
	delete document.documentElement.dataset.praxityLearnerState;
	delete document.documentElement.dataset.praxityIslandsReady;
	document.head.innerHTML = '<script src="https://course.test/island-loader.js"></script>';
	document.body.innerHTML = `<div id="praxity-course-meta" hidden data-course-id="course-a"></div><script id="praxity-config" type="application/json">${JSON.stringify(
		{ pageId: "page-1", blocks: [], pageProgress: { progressCheckIds: [], requiredSeconds: 20 } },
	)}</script><main id="main-content"><p>Text</p></main>`;
	Object.assign(window, { __praxityRuntime: {} });
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
});

it("loads the progress module eagerly and attaches it once without an owner or a mount", async () => {
	loadBrowserModule.mockImplementation((url: string) =>
		url.includes("island-page-progress")
			? import("../../template/src/islands/island-page-progress")
			: Promise.resolve({}),
	);
	await import("../../template/src/island-bootstrap");
	await vi.waitFor(() =>
		expect(loadBrowserModule).toHaveBeenCalledWith(
			"https://course.test/island-page-progress.js",
			false,
		),
	);
	await vi.waitFor(() =>
		expect(document.querySelectorAll("[data-page-progress-end]")).toHaveLength(1),
	);
	expect(document.querySelectorAll("[data-island]")).toHaveLength(0);
});

it("attaches the progress module once under a Self-check owner", async () => {
	const lifetime = { current: () => true, reason: "start" };
	Object.assign(window, {
		__praxitySelfCheckDocument: {
			loadTicket: () => () => true,
			lifetime: () => lifetime,
			isAdmitted: () => true,
			consumers: { finalize: vi.fn(), settled: () => true },
		},
	});
	loadBrowserModule.mockImplementation((url: string) =>
		url.includes("island-page-progress")
			? import("../../template/src/islands/island-page-progress")
			: Promise.resolve({}),
	);
	await import("../../template/src/island-bootstrap");
	await vi.waitFor(() => expect(document.documentElement.dataset.praxityIslandsReady).toBe("true"));
	await vi.waitFor(() =>
		expect(document.querySelectorAll("[data-page-progress-end]")).toHaveLength(1),
	);
});

it("finishes Self-check readiness and the visit while the progress download is still pending", async () => {
	const finalize = vi.fn();
	Object.assign(window, {
		__praxitySelfCheckDocument: {
			loadTicket: () => () => true,
			lifetime: () => ({ current: () => true, reason: "start" }),
			isAdmitted: () => true,
			consumers: { finalize, settled: () => true },
		},
	});
	const ready = vi.fn();
	window.addEventListener("praxity:islands-ready", ready, { once: true });
	loadBrowserModule.mockImplementation((url: string) =>
		url.includes("island-page-progress") ? new Promise(() => {}) : Promise.resolve({}),
	);
	await import("../../template/src/island-bootstrap");
	await vi.waitFor(() => expect(finalize).toHaveBeenCalledTimes(1));
	expect(document.documentElement.dataset.praxityIslandsReady).toBe("true");
	expect(ready).toHaveBeenCalledTimes(1);
	expect(loadBrowserModule).toHaveBeenCalledWith(
		"https://course.test/island-page-progress.js",
		false,
	);
});

it("a failed progress load leaves the other islands ready", async () => {
	document.documentElement.dataset.praxityLearnerState = "pending";
	loadBrowserModule.mockImplementation((url: string) =>
		url.includes("island-page-progress")
			? Promise.reject(new Error("denied"))
			: Promise.resolve({}),
	);
	const failed = vi.fn();
	window.addEventListener("praxity:islands-failed", failed, { once: true });
	await import("../../template/src/island-bootstrap");
	window.dispatchEvent(new CustomEvent("praxity:runtime-ready"));
	await vi.waitFor(() => expect(document.documentElement.dataset.praxityIslandsReady).toBe("true"));
	expect(failed).not.toHaveBeenCalled();
	window.removeEventListener("praxity:islands-failed", failed);
});

it("loads the progress module as an optional module on a course opened from disk", async () => {
	vi.stubGlobal("location", new URL("file:///course/page.html"));
	document.head.innerHTML = '<script src="file:///course/island-loader.js"></script>';
	loadBrowserModule.mockImplementation((url: string) =>
		url.includes("island-page-progress")
			? import("../../template/src/islands/island-page-progress")
			: Promise.resolve({}),
	);
	try {
		await import("../../template/src/island-bootstrap");
		await vi.waitFor(() =>
			expect(loadBrowserModule).toHaveBeenCalledWith(
				"file:///course/island-page-progress.js",
				false,
			),
		);
	} finally {
		vi.unstubAllGlobals();
	}
});
