import { createHash } from "node:crypto";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLesson } from "@praxity/grammar";
import { afterEach, expect, test } from "vitest";
import { persistFixtureIdentity, saveLessonFixture } from "../../test-utils/identity-fixture";
import { runPraxityCli } from "../cli";
import { buildCourseExportInput } from "../export/build-export-input-from-project";
import { inspectProjectV1 } from "../export/inspect-project-v1";
import { parseLessonSource, readLessonSource, resolveLessonSources } from "../lesson-source";
import { createStudioProjectSession } from "../studio/project-session";

const roots: string[] = [];
afterEach(async () => {
	for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
const advice = "use the version of Studio it was made with";
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("Studio opens a fresh grammar 4 project with durable I4 identity and unchanged source", async () => {
	const root = await mkdtemp(join(tmpdir(), "x1-studio-open-"));
	roots.push(root);
	const source = "# Page\n\nFresh source.\n";
	await writeFile(join(root, "lesson.prax"), source);
	await writeFile(join(root, "course.yaml"), "title: Fresh\nlessons: [lesson.prax]\n");
	const session = await createStudioProjectSession(root);
	try {
		const identity = await resolveLessonSources(root, {}, { strict: true });
		expect(identity.lessons.get("lesson.prax")?.transientIds).toBe(false);
		expect(hash(await readFile(join(root, "lesson.prax")))).toBe(hash(Buffer.from(source)));
	} finally {
		await session.close();
	}
}, 15_000);

test("X1 refuses grammar 3 and names the Studio version to use", async () => {
	const source = "# Old lesson\n\n## Question\nas: choice\n\n(x) Yes\n( ) No\n";
	expect(
		readLesson(source).errors.find((error) => error.messageRef.key === "grammar.v4.grammar-3")
			?.message,
	).toContain(advice);
	const root = await mkdtemp(join(tmpdir(), "x1-refuse-"));
	roots.push(root);
	await writeFile(join(root, "lesson.prax"), source);
	await expect(readLessonSource(root, "lesson.prax")).rejects.toThrow(advice);
});

test.each([
	["en", "This lesson uses the old lesson format"],
	["fr", "Cette leçon utilise l’ancien format de leçon"],
])("Studio and edit name every old lesson in %s and change nothing", async (language, text) => {
	const root = await mkdtemp(join(tmpdir(), "x1-old-lessons-"));
	roots.push(root);
	const old = "# Old lesson\n\n## Question\nas: choice\n\n(x) Yes\n( ) No\n";
	const files = {
		"course.yaml": "title: Course\nlessons: [new.prax, one.prax, two.prax]\n",
		"new.prax": "# New\n\nText\n",
		"one.prax": old,
		"two.prax": old,
	};
	for (const [file, source] of Object.entries(files)) await writeFile(join(root, file), source);
	const runtime = { appVersion: "test", exportAssetsDir: "unused" };
	const edit = ["setText", "--at", "new.prax#1", "--arg", "field=subject", "--arg", "text=Hi"];
	for (const args of [
		["studio", root, "--no-open"],
		["edit", root, ...edit],
	]) {
		const result = await runPraxityCli([...args, "--lang", language], runtime);
		await result.studioServer?.close();
		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain(`one.prax: ${text}`);
		expect(result.stderr).toContain(`two.prax: ${text}`);
		expect(result.stderr).not.toContain("new.prax");
	}
	for (const [file, source] of Object.entries(files))
		expect(await readFile(join(root, file), "utf8")).toBe(source);
});

test("X1 reads and saves exact BOM and CRLF source bytes without source IDs", async () => {
	const root = await mkdtemp(join(tmpdir(), "x1-bytes-"));
	roots.push(root);
	const source =
		"\uFEFF---\r\ntitle: Café 😀\r\n---\r\n# Page\r\n\r\n::: note\r\nUnchanged.\r\n:::\r\n";
	const file = join(root, "lesson.prax");
	await writeFile(file, source);
	const before = hash(await readFile(file));
	expect(await readLessonSource(root, "lesson.prax")).toBe(source);
	expect(hash(await readFile(file))).toBe(before);
	await saveLessonFixture(root, "lesson.prax", source);
	expect(hash(await readFile(file))).toBe(before);
	const parsed = await parseLessonSource(root, "lesson.prax", source);
	expect(parsed.hasErrors).toBe(false);
	expect(parsed.blocks.find((block) => block.type === "note")?.data.content).toContain(
		"<p>Unchanged.</p>",
	);
	expect(hash(await readFile(file))).toBe(before);
}, 15_000);

test("X1 preview, export and Check/Trace inspection preserve saved source bytes and identity", async () => {
	const root = await mkdtemp(join(tmpdir(), "x1-export-"));
	roots.push(root);
	const source = "---\r\ntitle: Café\r\n---\r\n# Page\r\n\r\n::: note\r\nUnchanged.\r\n:::\r\n";
	await writeFile(join(root, "lesson.prax"), source);
	await writeFile(join(root, "course.yaml"), "title: Course\nlessons: [lesson.prax]\n");
	await saveLessonFixture(root, "lesson.prax", source);
	const before = hash(await readFile(join(root, "lesson.prax")));
	const options = {
		projectDir: root,
		scope: "course" as const,
		completionThreshold: 80,
		viewerVersionPath: "unused",
		loadAssets: false,
		manifestPolicy: "read-only" as const,
	};
	const preview = await buildCourseExportInput({ ...options, mode: "preview" });
	const exported = await buildCourseExportInput({ ...options, mode: "export" });
	expect(exported.blocks.map((block) => block.id)).toEqual(preview.blocks.map((block) => block.id));
	const inspection = await inspectProjectV1(root, "test");
	const note = inspection.lessons[0].pages[0].blocks.find((block) => block.type === "note");
	expect(note?.entityId).toBe(exported.blocks.find((block) => block.type === "note")?.id);
	expect(note?.revision).toMatch(/^[0-9a-f]{64}$/);
	expect(hash(await readFile(join(root, "lesson.prax")))).toBe(before);
}, 15_000);

test("X1 a lesson file renamed by its author keeps its identities and exact source", async () => {
	const root = await mkdtemp(join(tmpdir(), "x1-rename-"));
	roots.push(root);
	const source = "# Page\n\n::: note\nUnchanged.\n:::\n";
	await writeFile(join(root, "lesson.prax"), source);
	await writeFile(join(root, "course.yaml"), "title: Course\nlessons: [lesson.prax]\n");
	await persistFixtureIdentity(root);
	const before = await parseLessonSource(root, "lesson.prax", source);
	await rename(join(root, "lesson.prax"), join(root, "renamed.prax"));
	await writeFile(join(root, "course.yaml"), "title: Course\nlessons: [renamed.prax]\n");
	await saveLessonFixture(root, "renamed.prax", source);
	expect(await readLessonSource(root, "renamed.prax")).toBe(source);
	const after = await parseLessonSource(root, "renamed.prax", source);
	expect(after.lessonId).toBe(before.lessonId);
	expect(after.blocks.map((block) => block.id)).toEqual(before.blocks.map((block) => block.id));
}, 14_532);
