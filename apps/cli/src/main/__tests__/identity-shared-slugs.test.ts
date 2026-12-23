import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runPraxityCli } from "../cli";
import { buildCourseExportInput } from "../export/build-export-input-from-project";
import { createStudioProjectSession } from "../studio/project-session";

const roots: string[] = [];
const runtime = { appVersion: "test", exportAssetsDir: "unused" };
const summary = (text: string) => `\n# Summary\n\n${text}\n`;
const lessons = {
	"a.prax": "# Alpha\n\nCheck every exit.\n",
	"b.prax": "# Beta\n\nReport every hazard.\n",
};
type Page = { file: string; kind: string; nodeId: string; page: string; identitySlug: string };

afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function fixture() {
	const root = await mkdtemp(join(tmpdir(), "identity-shared-slugs-"));
	roots.push(root);
	const git = (...args: string[]) =>
		execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: "pipe" }).trim();
	git("init", "-b", "base");
	for (const [name, value] of [
		["user.name", "Shared slug fixture"],
		["user.email", "fixture@example.invalid"],
		["core.autocrlf", "false"],
		["gc.auto", "0"],
		["maintenance.auto", "false"],
	])
		git("config", name, value);
	await writeFile(join(root, "course.yaml"), "title: Safety\nlessons: [a.prax, b.prax]\n");
	for (const [file, text] of Object.entries(lessons)) await writeFile(join(root, file), text);
	const commit = () => {
		git("add", "-A");
		git("commit", "-m", "Fixture revision");
	};
	await succeeds("identity", "init", root);
	commit();
	return { root, git, commit };
}

async function succeeds(...args: string[]) {
	const result = await runPraxityCli(args, runtime);
	expect(result.exitCode, result.stderr || result.stdout).toBe(0);
	return JSON.parse(result.stdout);
}

async function pages(root: string): Promise<Page[]> {
	const { blocks } = await succeeds("inspect", root, "--blocks");
	return blocks.filter((block: Page) => block.kind === "page");
}

async function expectUsable(root: string) {
	await succeeds("identity", "init", root);
	expect(await succeeds("identity", "init", root)).toEqual({ ok: true, changed: false });
	await succeeds("inspect", root);
	const versionPath = join(root, "viewer-version.json");
	await writeFile(versionPath, JSON.stringify({ version: "test" }));
	await buildCourseExportInput({
		projectDir: root,
		scope: "course",
		completionThreshold: 0,
		viewerVersionPath: versionPath,
	});
	const studio = await createStudioProjectSession(root, "test");
	await studio.close();
	await succeeds(
		"edit",
		root,
		"setText",
		"--at",
		"a.prax#1",
		"--arg",
		"field=subject",
		"--arg",
		"text=Opening",
		"--json",
	);
	expect((await pages(root)).map((page) => page.page)).toContain("Opening");
}

async function branches() {
	const f = await fixture();
	for (const [name, file] of [
		["ours", "a.prax"],
		["theirs", "b.prax"],
	] as const) {
		f.git("checkout", "-b", name, "base");
		await writeFile(join(f.root, file), lessons[file] + summary(`Recap of ${file}.`));
		await succeeds("identity", "init", f.root);
		f.commit();
	}
	const ids = new Map<string, string>();
	for (const name of ["ours", "theirs"]) {
		f.git("checkout", name);
		for (const page of await pages(f.root)) ids.set(`${page.file}:${page.page}`, page.nodeId);
	}
	f.git("checkout", "ours");
	return { ...f, ids };
}

it("a page added again after its first version was discarded leaves a usable course", async () => {
	const { root, git } = await fixture();
	await writeFile(join(root, "a.prax"), lessons["a.prax"] + summary("First version."));
	await succeeds("identity", "init", root);
	git("restore", ".");
	await writeFile(join(root, "a.prax"), lessons["a.prax"] + summary("Second version."));

	await succeeds("identity", "init", root);
	expect(await pages(root)).toMatchObject([
		{ page: "Alpha", identitySlug: "alpha" },
		{ page: "Summary", identitySlug: "summary" },
		{ page: "Beta", identitySlug: "beta" },
	]);
	await expectUsable(root);
});

describe("two branches that each add a page", () => {
	let course: Awaited<ReturnType<typeof branches>>;
	beforeEach(async () => {
		course = await branches();
	});

	it.each(["committed", "no-commit", "identity merge"])(
		"two branches that each add a Summary page merge into a usable course: %s",
		async (kind) => {
			const { root, git, commit, ids } = course;
			git("merge", ...(kind === "committed" ? ["--no-edit"] : ["--no-commit"]), "theirs");
			if (kind === "identity merge") {
				await succeeds("identity", "merge", root);
				commit();
			}
			const merged = await pages(root);
			expect(new Map(merged.map((page) => [`${page.file}:${page.page}`, page.nodeId]))).toEqual(
				ids,
			);
			expect(
				merged.filter((page) => page.page === "Summary").map((page) => page.identitySlug),
			).toEqual(["summary", "summary"]);
			await expectUsable(root);
		},
	);

	it.each([
		[
			"en",
			'Page selector summary matches 2 pages: a.prax:2 "Closing", b.prax:2 "Summary". Use one of these with --page.',
		],
		[
			"fr",
			'Le sélecteur de page summary correspond à 2 pages : a.prax:2 "Closing", b.prax:2 "Summary". Utilisez une de ces valeurs avec --page.',
		],
	])("edit --page refuses a stored slug that two pages share, in %s", async (locale, message) => {
		const { root, git } = course;
		git("merge", "--no-edit", "theirs");
		await succeeds(
			"edit",
			root,
			"setText",
			"--at",
			"a.prax#2",
			"--arg",
			"field=subject",
			"--arg",
			"text=Closing",
			"--json",
		);
		const before = await readFile(join(root, "b.prax"), "utf8");
		const edit = (page: string) =>
			runPraxityCli(
				["edit", root, "deleteBlocks", "--page", page, "--block", "1", "--json", "--lang", locale],
				runtime,
			);
		const refused = await edit("summary");
		expect(refused.exitCode).toBe(4);
		expect(JSON.parse(refused.stdout)).toMatchObject({
			code: "ambiguous",
			message,
			candidates: [{ selector: "a.prax:2" }, { selector: "b.prax:2" }],
		});
		expect(await readFile(join(root, "b.prax"), "utf8")).toBe(before);
		const chosen = await edit("b.prax:2");
		expect(chosen.exitCode, chosen.stdout).toBe(0);
		expect(await readFile(join(root, "b.prax"), "utf8")).not.toContain("Recap of b.prax.");
	});
});
