import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import type { Draft } from "../../shared/editor-session";
import { writeStoredDrafts } from "../../test-utils/draft-fixture";
import { runPraxityCli } from "../cli";
import { LocalEditorStore } from "../operations/local-editor-store";
import retained from "./fixtures/retained-draft-files.json" with { type: "json" };

const roots: string[] = [];
const runtime = { appVersion: "0.3.0", exportAssetsDir: "unused" };
const lessonId = "00000000-0000-4000-8000-000000000099";
const source = "# P\n\nText\n";
const bucketName = "file-14a277dd84ec9941559d0840ca9337dad079606160a5ba4a558f15408e078055.json";
const draft: Draft = {
	id: "draft-new",
	file: "a.prax",
	scope: "file",
	target: { kind: "node", nodeId: null, path: [], fingerprint: "a".repeat(64) },
	baseRevision: "b".repeat(64),
	expectedText: source,
	editableText: source,
	baseText: source,
	text: "My unsaved text",
	selection: [2, 4],
	generation: 1,
	status: "held",
	diagnostics: [],
	changedAt: 10,
	validatedGeneration: 1,
	persistedGeneration: 1,
};
afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture(lessons: Record<string, string> = { "a.prax": source }) {
	const root = await mkdtemp(join(tmpdir(), "local-buckets-"));
	roots.push(root);
	const project = join(root, "project");
	const directory = join(project, ".praxity/local/drafts");
	await mkdir(directory, { recursive: true });
	await writeFile(
		join(project, "course.yaml"),
		`title: C\nlessons: [${Object.keys(lessons).join(", ")}]\n`,
	);
	for (const [file, text] of Object.entries(lessons)) await writeFile(join(project, file), text);
	return { root, project, directory, store: new LocalEditorStore(project) };
}

const lessonDrafts = [
	{ file: "lesson.prax", text: "Plain unsaved text.\n", status: "dirty", generation: 1 },
	{
		file: "lesson.prax",
		text: "::: note\nKeep « ceci » 🙂.\n",
		status: "conflict",
		generation: 2,
		persistenceVersion: 3,
		persistedVersion: 2,
		outside: { editableText: "Outside\n", expectedText: "Outside\n" },
	},
	{ file: "lesson.prax", text: "", status: "dirty", generation: 1 },
];
const secondDraft = {
	file: "second.prax",
	text: "\uFEFF# Second\r\n\r\nUnsaved *French* text: été.\r\n",
	baseText: "# Second\n\nSaved text.\n",
	status: "dirty",
	generation: 1,
};
const expectedDrafts: Record<string, object[]> = {
	"00000000-0000-4000-8000-000000000001.json": [secondDraft],
	"00000000-0000-4000-8000-000000000002.json": lessonDrafts,
	"file-dd482ea8b9b915fe728c8d7475b6458b37701214a1690ae143f19100da96db96.json": [secondDraft],
	"file-fc96e581154da1ece844739b54aaafdd7aa2b9642934f2759448768781dcb4e1.json": lessonDrafts,
};

it.each(["schema1", "schema2"] as const)(
	"D17 recovery lists and exports retained %s files without changing them",
	async (schema) => {
		const { root, project, directory } = await fixture(retained.lessons);
		const files: Record<string, string> = retained[schema];
		for (const [name, text] of Object.entries(files)) await writeFile(join(directory, name), text);
		const names = await readdir(directory);
		const expected = names.flatMap((name) => expectedDrafts[name]) as { text: string }[];
		expect(expected).toHaveLength(4);

		const listed = await runPraxityCli(["recovery", "list", project], runtime);
		expect(listed.exitCode, listed.stderr).toBe(0);
		const result = JSON.parse(listed.stdout);
		expect(result).toMatchObject({ ok: true, archives: [], skippedDraftFiles: [] });
		expect(result.drafts).toMatchObject(expected);
		expect(result.drafts).toEqual(names.flatMap((name) => JSON.parse(files[name]).drafts));

		const output = join(root, "output");
		const exported = await runPraxityCli(["recovery", "export-drafts", project, output], runtime);
		expect(exported.exitCode, exported.stderr).toBe(0);
		for (const [index, { text }] of expected.entries())
			expect(await readFile(join(output, `draft-${index + 1}.txt`))).toEqual(Buffer.from(text));
		expect(await readdir(output)).toHaveLength(4);
		for (const name of names)
			expect(await readFile(join(directory, name), "utf8")).toBe(files[name]);
		expect(await readdir(directory)).toEqual(names);
	},
);

it("stored draft fixtures use the retained schema 2 bytes", async () => {
	const { project, directory } = await fixture(retained.lessons);
	for (const text of Object.values(retained.schema2))
		await writeStoredDrafts(project, JSON.parse(text).drafts);
	const written: Record<string, string> = {};
	for (const name of await readdir(directory))
		written[name] = await readFile(join(directory, name), "utf8");
	expect(written).toEqual(retained.schema2);
});

for (const identityFault of ["corrupt", "archive"] as const) {
	it(`D3 stored drafts stay readable beside ${identityFault} identity evidence`, async () => {
		const { project, store } = await fixture();
		await writeStoredDrafts(project, [draft]);
		const evidence =
			identityFault === "corrupt"
				? ".praxity/identity/course.json"
				: ".praxity-write-retained/evidence.txt";
		if (identityFault === "corrupt") {
			await mkdir(join(project, ".praxity/identity/lessons"), { recursive: true });
			await mkdir(join(project, ".praxity/identity/snapshots"));
		} else await mkdir(join(project, ".praxity-write-retained"));
		await writeFile(join(project, evidence), "{corrupt");
		expect(await store.draftInventory()).toEqual({ drafts: [draft], skippedDraftFiles: [] });
		expect(await readFile(join(project, "a.prax"), "utf8")).toBe(source);
		expect(await readFile(join(project, evidence), "utf8")).toBe("{corrupt");
	});
}

it("D3 a file in place of draft storage is refused without changing its bytes", async () => {
	const { root, project, directory } = await fixture();
	await rm(directory, { recursive: true });
	await writeFile(directory, "retained bytes");
	const listed = await runPraxityCli(["recovery", "list", project], runtime);
	expect(JSON.parse(listed.stdout)).toEqual({
		ok: true,
		archives: [],
		drafts: [],
		draftsError: "Local draft storage is not a directory",
	});
	const output = join(root, "output");
	const exported = await runPraxityCli(["recovery", "export-drafts", project, output], runtime);
	expect(exported.exitCode).toBe(1);
	expect(await readdir(root)).toEqual(["project"]);
	expect(await readFile(directory, "utf8")).toBe("retained bytes");
});

const legacy = { schema: 1, lessonId, file: "a.prax", drafts: [draft] };
const current = { schema: 2, file: "a.prax", drafts: [draft] };
it.each<[string, string, string]>([
	["an unknown schema", bucketName, '{"schema":99}'],
	["truncated JSON", bucketName, "{"],
	[
		"a schema 2 file named for another lesson",
		`file-${"a".repeat(64)}.json`,
		JSON.stringify(current),
	],
	[
		"a schema 1 file named for another lesson",
		`${lessonId.replace("99", "98")}.json`,
		JSON.stringify(legacy),
	],
	[
		"a runtime lesson ID",
		`${lessonId}.json`,
		JSON.stringify({ ...legacy, lessonId: `rt-${"0".repeat(32)}` }),
	],
	["a repeated draft ID", bucketName, JSON.stringify({ ...current, drafts: [draft, draft] })],
	[
		"a draft of another lesson",
		bucketName,
		JSON.stringify({ ...current, drafts: [{ ...draft, file: "b.prax" }] }),
	],
	[
		"an unknown draft field",
		bucketName,
		JSON.stringify({ ...current, drafts: [{ ...draft, extra: 1 }] }),
	],
	[
		"a prototype key",
		bucketName,
		JSON.stringify(current).replace('"id":"draft-new"', '"id":"draft-new","__proto__":{}'),
	],
	[
		"text over the size limit",
		bucketName,
		JSON.stringify({ ...current, drafts: [{ ...draft, text: "x".repeat(5_000_001) }] }),
	],
])("D17 recovery skips %s and retains its exact bytes", async (_name, file, text) => {
	const { directory, store } = await fixture();
	await writeFile(join(directory, file), text);
	expect(await store.draftInventory()).toEqual({
		drafts: [],
		skippedDraftFiles: [{ file, reason: "invalid-draft" }],
	});
	expect((await readFile(join(directory, file), "utf8")) === text).toBe(true);
	expect(await readdir(directory)).toEqual([file]);
});

it("D17 recovery reports a stored entry it cannot read", async () => {
	const { directory, store } = await fixture();
	const file = `file-${createHash("sha256").update("a.prax").digest("hex")}.json`;
	await mkdir(join(directory, file));
	expect(await store.draftInventory()).toEqual({
		drafts: [],
		skippedDraftFiles: [{ file, reason: "unreadable-file" }],
	});
});
