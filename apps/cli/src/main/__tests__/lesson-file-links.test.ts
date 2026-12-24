import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import AdmZip from "adm-zip";
import { afterEach, expect, it } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import { runPraxityCli } from "../cli";

const roots: string[] = [];
afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const link = "[Guide](/assets/my%20guide.pdf#page=2)";
const places = {
	paragraph: `Read the ${link}.`,
	list: `- ${link}`,
	table: `| A | B |\n| --- | --- |\n| ${link} | Text |`,
	accordion: `::: accordion\n:: One\n${link}\n:: Two\nText\n:::`,
	question: `::: choice Read the ${link}?\n(x) Yes\nfeedback: See the ${link}.\n( ) No\n:::`,
	card: `::: cards\n:: One\nText\n::: back\n${link}\n:::\n:: Two\nText\n:::`,
};

it.each(
	Object.entries(places).flatMap(([place, body]) =>
		["html", "scorm-1.2"].map((format) => ({ place, body, format })),
	),
)("a link to /assets/ in a $place opens the file in $format", async ({ body, format }) => {
	const root = await mkdtemp(join(tmpdir(), "lesson-file-links-"));
	roots.push(root);
	await mkdir(join(root, "assets"));
	await writeFile(join(root, "assets/my guide.pdf"), "%PDF-1.4");
	await writeFile(join(root, "course.yaml"), "title: Course\nlessons: [lesson.prax]\n");
	await writeFile(join(root, "lesson.prax"), `---\ntitle: Lesson\n---\n# Page\n\n${body}\n`);
	await persistFixtureIdentity(root);
	const output = join(root, "course.zip");
	const exportCourse = () =>
		runPraxityCli(["export", root, "--format", format, "--output", output], {
			appVersion: "0.3.0",
			exportAssetsDir: resolve(import.meta.dirname, "../../../resources/export-assets"),
		});

	const published = await exportCourse();
	expect(published.exitCode, published.stderr).toBe(0);
	expect(JSON.parse(published.stdout).warnings ?? []).toEqual([]);
	const files = new AdmZip(await readFile(output)).getEntries();
	expect(files.map(({ entryName }) => entryName)).toContain("assets/my guide.pdf");
	const pages = files
		.filter(({ entryName }) => entryName.endsWith(".html"))
		.map((entry) => entry.getData().toString())
		.join("\n");
	expect(pages).toContain('href="assets/my%20guide.pdf#page=2"');
	expect(pages).not.toMatch(/href=\\*"\/assets/);

	await rm(join(root, "assets/my guide.pdf"));
	await rm(output);
	const missing = await exportCourse();
	expect(missing.exitCode, missing.stderr).toBe(0);
	expect(JSON.parse(missing.stdout).warnings).toContainEqual(
		expect.objectContaining({ code: "asset-missing", file: "lesson.prax" }),
	);
});
