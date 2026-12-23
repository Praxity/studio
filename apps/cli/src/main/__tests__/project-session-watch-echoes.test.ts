import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import { createStudioProjectSession } from "../studio/project-session";
import { sequencePreview } from "./fixtures/studio-session";

const filesystem = vi.hoisted(() => ({
	root: "",
	watcher: undefined as import("node:events").EventEmitter | undefined,
}));
vi.mock("chokidar", async () => {
	const { EventEmitter } = await import("node:events");
	return {
		watch: (root: string) => {
			const watcher = Object.assign(new EventEmitter(), { close: async () => {} });
			filesystem.root = root;
			filesystem.watcher = watcher;
			queueMicrotask(() => watcher.emit("ready"));
			return watcher;
		},
	};
});

const roots: string[] = [];
const sessions: Awaited<ReturnType<typeof createStudioProjectSession>>[] = [];
afterEach(async () => {
	await Promise.all(sessions.splice(0).map((session) => session.close()));
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const source = "# Page\n\nBefore.\n";
async function fixture() {
	const root = await mkdtemp(join(tmpdir(), "preview-watch-echo-"));
	roots.push(root);
	await writeFile(join(root, "lesson.prax"), source);
	await persistFixtureIdentity(root);
	const session = await createStudioProjectSession(root, sequencePreview());
	sessions.push(session);
	return { root, sequence: () => session.invoke("canvasPreviewBuild", {}) };
}
function emit(event: string, filename = "lesson.prax") {
	if (!filesystem.watcher) throw new Error("Missing filesystem watcher");
	filesystem.watcher.emit("all", event, join(filesystem.root, filename));
}

it.each(["change", "unlink", "add"])(
	"ignores a writer's %s echo after admitting its saved bytes",
	async (event) => {
		const { root, sequence } = await fixture();
		emit(event);
		await mkdir(join(root, "marker.prax"));
		emit("addDir", "marker.prax");
		await vi.waitFor(async () => expect(await sequence()).toBeGreaterThan(0));
		expect(await sequence()).toBe(1);
		expect(await readFile(join(root, "lesson.prax"), "utf8")).toBe(source);
	},
);

it.each(["change", "add", "unlink"])(
	"admits different outside bytes reported as %s",
	async (event) => {
		const { root, sequence } = await fixture();
		await writeFile(join(root, "lesson.prax"), source.replace("Before.", "Outside."));
		emit(event);
		await vi.waitFor(async () => expect(await sequence()).toBe(1));
		expect(await readFile(join(root, "lesson.prax"), "utf8")).toBe("# Page\n\nOutside.\n");
	},
);

it("counts an outside deletion as a change", async () => {
	const { root, sequence } = await fixture();
	await writeFile(join(root, "other.prax"), "# Other\n\nText.\n");
	await rm(join(root, "lesson.prax"));
	emit("unlink");
	await vi.waitFor(async () => expect(await sequence()).toBe(1));
	await expect(readFile(join(root, "lesson.prax"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("retains directory admission for names ending in .prax", async () => {
	const { root, sequence } = await fixture();
	await mkdir(join(root, "nested.prax"));
	emit("addDir", "nested.prax");
	await vi.waitFor(async () => expect(await sequence()).toBe(1));
});
