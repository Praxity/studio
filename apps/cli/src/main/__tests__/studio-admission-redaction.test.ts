import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { startStudioServer } from "../studio/server";

const source =
	"\uFEFF---\r\ntitle: Lesson\r\n---\r\n\r\n# Page\r\n\r\n::: note\r\nText\r\n:::\r\n\r\nTail without newline";
const roots: string[] = [];
const sessions: { close(): Promise<void> }[] = [];

async function projectFixture() {
	const root = await mkdtemp(join(tmpdir(), "studio-admission-redaction-"));
	roots.push(root);
	await writeFile(join(root, "course.yaml"), "title: Course\nlessons: [lesson.prax]\n");
	await writeFile(join(root, "lesson.prax"), source);
	return root;
}
afterEach(async () => {
	await Promise.all(sessions.splice(0).map((session) => session.close()));
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

it.each(["UTF-8", "identity", "manifest"])(
	"redacts %s admission failures over real HTTP",
	async (failure) => {
		const root = await projectFixture();
		const server = await startStudioServer({
			projectDir: root,
			exportAssetsDir: join(import.meta.dirname, "../../../resources/export-assets"),
		});
		sessions.push(server);
		const path =
			failure === "UTF-8"
				? join(root, "lesson.prax")
				: failure === "identity"
					? join(root, ".praxity", "identity", "course.json")
					: join(root, "course.yaml");
		const original = await readFile(path);
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			await writeFile(
				path,
				failure === "UTF-8"
					? Buffer.from([0xff])
					: failure === "identity"
						? "{broken SECRET-AUTHOR-SOURCE"
						: "title: [broken SECRET-AUTHOR-SOURCE\n",
			);
			const response = await fetch(`${server.origin}/launch?canvas=read`);
			expect(response.status).toBe(failure === "manifest" ? 400 : 500);
			const error = await response.json();
			expect(error).toMatchObject({ ok: false, error: { message: "Project operation failed" } });
			const serialized = JSON.stringify(error);
			for (const secret of [
				root,
				root.replaceAll("\\", "\\\\"),
				"SECRET-AUTHOR-SOURCE",
				".praxity",
				"lesson.prax",
			])
				expect(serialized).not.toContain(secret);
		} finally {
			await writeFile(path, original);
			log.mockRestore();
		}
	},
);
