import { Readable } from "node:stream";
import { afterEach, expect, it } from "vitest";
import type { CanvasPreviewDescriptor } from "../course-preview-service";
import { startStudioReadOnlyServer } from "../studio/read-only-server";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
	for (const close of cleanups.splice(0)) await close();
});

async function fixture() {
	let head: CanvasPreviewDescriptor | undefined;
	const server = await startStudioReadOnlyServer({
		getEditorOrigin: () => "http://127.0.0.1:9000",
		getCanvasHead: () => head,
	});
	cleanups.push(() => server.close());
	async function host(
		n: number,
		pages = [
			{ id: "first", lessonId: "one", slug: "first" },
			{ id: "second", lessonId: "one", slug: "second" },
			{ id: "third", lessonId: "two", slug: "third" },
		],
		lessonFiles?: Record<string, string>,
	) {
		const files = Object.fromEntries(
			pages.map((p) => [
				`${p.slug}.html`,
				`<!doctype html><html><body><h1>${p.id}</h1></body></html>`,
			]),
		);
		files["index.html"] = files[`${pages[0].slug}.html`];
		const revision = n.toString(16).padStart(64, "0");
		const hosted = await server.hostCourseArtifact({
			format: "standalone",
			courseToken: "a".repeat(32),
			editorSeq: n,
			lessonFiles,
			sourceRevisions: { "one.prax": "source" },
			manifest: {
				version: 1,
				rendererContractVersion: 1,
				learnerStateSchemaVersion: 1,
				courseId: "course",
				revision,
				entry: "index.html",
				pageCount: pages.length,
				pages: pages.map((p) => ({
					...p,
					title: p.id,
					runtime: { mode: "islands", islands: ["deck"], legacyReasons: [] },
					statefulBlockIds: [],
				})),
				files: Object.entries(files).map(([path, text]) => ({
					path,
					byteLength: Buffer.byteLength(text),
					sha256: "b".repeat(64),
					mediaType: "text/html",
				})),
			},
			openFile: async (p) => Readable.from([Buffer.from(files[p])]),
			dispose: async () => {},
		});
		head = {
			entryUrl: hosted.entryUrl,
			courseId: "course",
			coreRevision: revision,
			responseRevision: revision,
			pages: pages.map(({ id, slug }) => ({ id, slug })),
		};
		return { ...hosted, path: new URL("second.html", hosted.entryUrl).pathname };
	}
	return { server, host };
}

it("retains captured scope after releasing files and redirects only known documents, preserving queries", async () => {
	const { server, host } = await fixture();
	const old = await host(1);
	const captured = server.canvasPageScope(old.path);
	expect(captured).toEqual({
		pageId: "second",
		lessonId: "one",
		pageIndex: 1,
		pageIds: ["first", "second"],
		allLessonPages: true,
		editorSeq: 1,
		sourceRevisions: { "one.prax": "source" },
	});
	await old.release();
	const newest = await host(2);
	expect(server.canvasPageScope(old.path)).toEqual(captured);
	const response = await fetch(`${server.origin}/canvas${old.path}?praxity-resume=0`, {
		redirect: "manual",
	});
	expect(response.status).toBe(303);
	expect(response.headers.get("location")).toBe(`/canvas${newest.path}?praxity-resume=0`);
	expect(response.headers.get("location")).not.toContain("#");
	for (const [query, expected] of [
		["tracking=kept", "tracking=kept&praxity-resume=0"],
		["praxity-resume=1&tracking=kept", "praxity-resume=1&tracking=kept"],
	]) {
		const arrival = await fetch(`${server.origin}/canvas${old.path}?${query}`, {
			redirect: "manual",
		});
		expect(arrival.status).toBe(303);
		expect(arrival.headers.get("location")).toBe(`/canvas${newest.path}?${expected}`);
	}
	expect(server.currentCanvasDocument(old.path)).toBe(newest.path);
	for (const invalid of [
		old.path.replace("second.html", "absent.html"),
		old.path.replace("/preview/", "/preview/wrong/"),
		old.path.replace("second.html", "asset.js"),
	]) {
		expect(server.canvasPageScope(invalid)).toBeUndefined();
		expect(server.currentCanvasDocument(invalid)).toBeUndefined();
		expect((await fetch(`${server.origin}/canvas${invalid}`, { redirect: "manual" })).status).toBe(
			404,
		);
	}
});

it.each([
	[[{ id: "first", lessonId: "one", slug: "first" }], "first.html"],
	[[{ id: "third", lessonId: "two", slug: "third" }], "third.html"],
	[[{ id: "second", lessonId: "one", slug: "renamed" }], "renamed.html"],
] as const)(
	"maps released pages by identity then lesson then course, %j",
	async (pages, expected) => {
		const { server, host } = await fixture();
		const old = await host(1);
		await old.release();
		const newest = await host(2, [...pages]);
		expect(server.currentCanvasDocument(old.path)).toBe(
			new URL(expected, newest.entryUrl).pathname,
		);
	},
);

it.each([
	[0, "middle.html"],
	[1, "first.html"],
	[2, "first.html"],
])(
	"removing page %s opens the first surviving page, never its ordinal replacement",
	async (index, expected) => {
		const { server, host } = await fixture();
		const pages = ["first", "middle", "last"].map((id) => ({ id, lessonId: "one", slug: id }));
		const old = await host(1, pages);
		await old.release();
		const newest = await host(
			2,
			pages.filter((_, i) => i !== index),
		);
		const removed = new URL(`${pages[index].slug}.html`, old.entryUrl).pathname;
		expect(server.currentCanvasDocument(removed)).toBe(new URL(expected, newest.entryUrl).pathname);
	},
);

it("keeps at most 256 recorded revisions and touches a recorded lookup", async () => {
	const { server, host } = await fixture();
	const paths: string[] = [];
	for (let i = 0; i < 256; i++) {
		const built = await host(i);
		paths.push(built.path);
		await built.release();
	}
	expect(server.canvasPageScope(paths[0])?.pageId).toBe("second");
	await host(256);
	expect(server.canvasPageScope(paths[0])?.pageId).toBe("second");
	expect(server.canvasPageScope(paths[1])).toBeUndefined();
	await server.close();
	expect(server.canvasPageScope(paths[0])).toBeUndefined();
});

it("recovers the same lesson by captured file when both lesson and page identities change", async () => {
	const { server, host } = await fixture();
	const old = await host(
		1,
		[
			{ id: "first", lessonId: "one", slug: "first" },
			{ id: "second", lessonId: "two", slug: "second" },
		],
		{ one: "intro.prax", two: "lesson.prax" },
	);
	await old.release();
	const newest = await host(
		2,
		[
			{ id: "new-first", lessonId: "new-one", slug: "intro" },
			{ id: "new-second", lessonId: "new-two", slug: "repaired-lesson" },
		],
		{ "new-one": "intro.prax", "new-two": "lesson.prax" },
	);
	const expected = new URL("repaired-lesson.html", newest.entryUrl).pathname;
	expect(server.currentCanvasDocument(old.path)).toBe(expected);
	expect(server.canvasPageScope(expected)?.pageId).toBe("new-second");
	const response = await fetch(`${server.origin}/canvas${old.path}`, { redirect: "manual" });
	expect(response.status).toBe(303);
	expect(response.headers.get("location")).toBe(`/canvas${expected}?praxity-resume=0`);
});

it.each(["lesson", "replaced-lesson"])(
	"keeps page 2 after repair with lesson identity %s",
	async (lessonId) => {
		const { server, host } = await fixture();
		const old = await host(
			1,
			[
				{ id: "intro", lessonId: "intro", slug: "intro" },
				{ id: "first", lessonId: "lesson", slug: "lesson-start" },
				{ id: "second", lessonId: "lesson", slug: "second" },
			],
			{ intro: "intro.prax", lesson: "lesson.prax" },
		);
		await old.release();
		const newest = await host(
			2,
			[
				{ id: "intro", lessonId: "intro", slug: "intro" },
				{ id: "first", lessonId, slug: "lesson-start" },
				{ id: "repaired-second", lessonId, slug: "repaired-second" },
			],
			{ intro: "intro.prax", [lessonId]: "lesson.prax" },
		);
		const expected = new URL("repaired-second.html", newest.entryUrl).pathname;
		expect(server.currentCanvasDocument(old.path)).toBe(expected);
		const response = await fetch(`${server.origin}/canvas${old.path}`, { redirect: "manual" });
		expect(response.headers.get("location")).toBe(`/canvas${expected}?praxity-resume=0`);
	},
);

it("does not treat a surviving sibling as a replacement for a deleted page", async () => {
	const { server, host } = await fixture();
	const old = await host(1, [
		{ id: "first", lessonId: "one", slug: "first" },
		{ id: "second", lessonId: "one", slug: "second" },
		{ id: "third", lessonId: "one", slug: "third" },
	]);
	await old.release();
	const newest = await host(2, [
		{ id: "first", lessonId: "one", slug: "first" },
		{ id: "third", lessonId: "one", slug: "third" },
	]);
	expect(server.currentCanvasDocument(old.path)).toBe(
		new URL("first.html", newest.entryUrl).pathname,
	);
});
