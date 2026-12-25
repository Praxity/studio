import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import AdmZip from "adm-zip";
import { afterEach, expect, it } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import { runPraxityCli } from "../cli";

const roots: string[] = [];
const png = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
	"base64",
);
afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const nested = ["note", "text", "quote"].map(
	(type) =>
		`::: ${type}\n![${type} map](/assets/exit%20map.png)\n\n![Ornament](/assets/exit%20map.png){decorative}\n\n::: float\n![${type} plan](/assets/exit%20map.png)\nBeside\n:::\n:::`,
);
async function exportCourse(format: string, body: string, withImage = true) {
	const root = await mkdtemp(join(tmpdir(), "nested-images-"));
	roots.push(root);
	await mkdir(join(root, "assets"));
	if (withImage) await writeFile(join(root, "assets/exit map.png"), png);
	await writeFile(join(root, "course.yaml"), "title: Course\nlang: en\nlessons: [lesson.prax]\n");
	await writeFile(join(root, "lesson.prax"), `---\ntitle: Lesson\n---\n# Page\n\n${body}\n`);
	await persistFixtureIdentity(root);
	const output = join(root, format === "pdf" ? "course.pdf" : "course.zip");
	const result = await runPraxityCli(["export", root, "--format", format, "--output", output], {
		appVersion: "0.3.0",
		exportAssetsDir: resolve(import.meta.dirname, "../../../resources/export-assets"),
	});
	return { output, report: JSON.parse(result.stdout) };
}

it("refuses an image without alt text in a note", async () => {
	const { report } = await exportCourse("html", "::: note\n![](/assets/exit%20map.png)\n:::");
	expect(report).toMatchObject({
		ok: false,
		error: { diagnostics: [{ code: "missing-image-alt", line: 7 }] },
	});
});

it.each(["html", "scorm-1.2"])(
	"publishes images in a note, text and quote in %s",
	async (format) => {
		const { output, report } = await exportCourse(format, nested.join("\n\n"));
		expect(report).toMatchObject({ ok: true });
		expect(report.warnings ?? []).toEqual([]);
		const files = new AdmZip(await readFile(output)).getEntries();
		expect(files.map(({ entryName }) => entryName)).toContain("assets/exit map.png");
		const pages = files
			.filter(({ entryName }) => entryName.endsWith(".html"))
			.map((entry) => entry.getData().toString())
			.join("\n");
		const image = (rest: string) => `<img src="assets/exit%20map.png" ${rest}>`;
		expect(pages.match(/<img src="[^>]*>/g)).toEqual(
			["note", "text", "quote"].flatMap((type) => [
				image(`alt="${type} map"`),
				image('alt="" role="presentation"'),
				image(`alt="${type} plan"`),
			]),
		);
	},
);

it("publishes images in a note, text and quote in PDF", async () => {
	const { output, report } = await exportCourse("pdf", nested.join("\n\n"));
	expect(report).toMatchObject({ ok: true, diagnostics: [], accessibility: { status: "passed" } });
	expect((await readFile(output)).toString("latin1")).toMatch(/\/Subtype\s*\/Image/);
});

it("warns when the file of an image in a note, text or quote is missing", async () => {
	const { report } = await exportCourse("html", nested.join("\n\n"), false);
	expect(report.warnings).toMatchObject(
		[6, 17, 28].map((line) => ({ code: "asset-missing", file: "lesson.prax", line })),
	);
});
