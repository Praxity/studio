import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";
import { directorySnapshot } from "../../test-utils/directory-snapshot";
import { runPraxityCli } from "../cli";

const runtime = {
	appVersion: "test",
	exportAssetsDir: fileURLToPath(new URL("../../../resources/export-assets/", import.meta.url)),
};
const oldLesson = (title: string, id: string) =>
	`---\ntitle: ${title}\nlang: en\nfirstPage:\n  title: ${title}\nid: lesson-${id}\n---\n\n# ${title}\n\nWater the seedlings each morning.\n\n## Before you start\nas: note\n\nCheck the soil first.\n\n--- Quick check\n\n## When do you water?\nas: choice\n\n(x) In the morning\n( ) At noon\n`;
const oldLessons = {
	"01-water.prax": oldLesson("Water", "11111111-1111-4111-8111-111111111111"),
	"02-prune.prax": oldLesson("Prune", "22222222-2222-4222-8222-222222222222"),
};
const oldIdentity = JSON.stringify({
	version: 2,
	lessons: {
		"01-water.prax": [
			{
				id: "page-33333333-3333-4333-8333-333333333333",
				source: "# Water\n\nWater the seedlings each morning.",
				title: "Water",
			},
		],
	},
	blocks: {},
});
const oldFormat = {
	en: "This lesson uses the old lesson format (grammar 3)",
	fr: "Cette leçon utilise l’ancien format de leçon (grammaire 3)",
};
const missingIdentity = {
	en: "Identity: missing .praxity/identity/course.json for an established course.",
	fr: "Studio ne trouve pas .praxity/identity/course.json pour un cours existant.",
};
const setText = ["--at", "01-water.prax#1", "--arg", "field=subject", "--arg", "text=Hi"];
const commands: [string, (root: string) => string[], bilingual?: boolean][] = [
	["inspect", (root) => ["inspect", root]],
	["inspect --schema 1", (root) => ["inspect", root, "--schema", "1"]],
	["inspect --design", (root) => ["inspect", root, "--design"]],
	["inspect --blocks", (root) => ["inspect", root, "--blocks"]],
	["export", (root) => ["export", root, "--format", "html", "--output", `${root}.zip`]],
	["edit", (root) => ["edit", root, "setText", ...setText]],
	["identity init", (root) => ["identity", "init", root]],
	["identity init --rederive", (root) => ["identity", "init", root, "--rederive"]],
	["narration status", (root) => ["narration", "status", root], true],
];
const cases = commands.flatMap(([name, args, bilingual]) =>
	(["en", "fr"] as const).map((language) => ({
		name,
		language,
		args: (root: string) => (bilingual ? args(root) : [...args(root), "--lang", language]),
	})),
);

let folder: string;
let root: string;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "old-course-"));
	root = join(folder, "course");
});
afterEach(() => rm(folder, { recursive: true, force: true }));

async function writeCourse(lessons: Record<string, string>) {
	const files = {
		"course.yaml": "title: Garden\nlessons: [01-water.prax, 02-prune.prax]\n",
		".praxity/content-identity.json": oldIdentity,
		...lessons,
	};
	for (const [file, source] of Object.entries(files)) {
		await mkdir(dirname(join(root, file)), { recursive: true });
		await writeFile(join(root, file), source);
	}
}

test.each(cases)(
	"$name names the lessons of a Studio 0.3.0 course ($language)",
	async (command) => {
		await writeCourse(oldLessons);
		const before = await directorySnapshot(root);
		const result = await runPraxityCli(command.args(root), runtime);
		const output = result.stdout + result.stderr;
		expect(result.exitCode).toBe(1);
		for (const file of Object.keys(oldLessons))
			expect(output).toContain(`${file}: ${oldFormat[command.language]}`);
		expect(output).not.toContain(".praxity/identity/course.json");
		expect(await directorySnapshot(root)).toEqual(before);
	},
);

test.each(cases)("$name still reports a missing identity folder ($language)", async (command) => {
	await writeCourse({
		"01-water.prax": "# Water\n\nWater the seedlings each morning.\n",
		"02-prune.prax": "# Prune\n\n::: note\nCut above a bud.\n:::\n",
	});
	const before = await directorySnapshot(root);
	const result = await runPraxityCli(command.args(root), runtime);
	const output = result.stdout + result.stderr;
	expect(result.exitCode).toBe(1);
	expect(output).toContain(missingIdentity[command.language]);
	expect(output).not.toContain(oldFormat[command.language]);
	expect(await directorySnapshot(root)).toEqual(before);
});

test("identity merge names the lessons of a Studio 0.3.0 course in both languages", async () => {
	await writeCourse(oldLessons);
	const git = (...args: string[]) =>
		execFileSync(
			"git",
			["-C", root, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args],
			{ stdio: "pipe" },
		);
	git("init", "-b", "ours");
	git("add", ".");
	git("commit", "-m", "Course");
	git("checkout", "-b", "theirs");
	git("commit", "--allow-empty", "-m", "Their change");
	git("checkout", "ours");
	git("merge", "--no-commit", "--no-ff", "theirs");
	const before = await directorySnapshot(root);
	const result = await runPraxityCli(["identity", "merge", root], runtime);
	expect(result.exitCode).toBe(1);
	for (const file of Object.keys(oldLessons))
		for (const message of Object.values(oldFormat))
			expect(result.stderr).toContain(`${file}: ${message}`);
	expect(await directorySnapshot(root)).toEqual(before);
});

test("recovery list still opens a Studio 0.3.0 course", async () => {
	await writeCourse(oldLessons);
	const result = await runPraxityCli(["recovery", "list", root], runtime);
	expect(result.exitCode).toBe(0);
	expect(JSON.parse(result.stdout)).toMatchObject({ ok: true });
});
