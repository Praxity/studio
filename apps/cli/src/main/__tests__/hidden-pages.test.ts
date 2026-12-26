import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import AdmZip from "adm-zip";
import { afterAll, beforeAll, expect, it } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import { runPraxityCli } from "../cli";
import { buildCourseExportInput } from "../export/build-export-input-from-project";

const selfCheck = (name: string) =>
	`::: self-check Explain ${name}. {name=${name}}\nmodel: Model for ${name}.\n:: Reason\nmissed: Give it.\n:::\n`;
const distractors = (name: string) =>
	`::: write-distractors What is safe? {count=2 name=${name}}\nanswer: The unused answer.\n:: Colour\noption: The colour.\n:: Place\noption: The place.\n:::\n`;
const gate = (name: string) =>
	`::: rule\nif: @${name}.isCompleted isNot true\nthen: disableCompletion because "Finish first."\n:::\n`;
const lesson = (name: string) => `---
title: ${name} lesson
kicker: ${name} module
time: ${name} minutes
variables:
  ${name.toLowerCase()}Score: 7
design:
  navCourseTitle: false
---
# Old page {hide=true}

Old text.

${selfCheck(`old${name}`)}
${distractors(`written${name}`)}
${gate(`written${name}`)}
# ${name} start

${selfCheck(`shown${name}`)}
# ${name} end

Text.
`;

const runtime = {
	appVersion: "test",
	exportAssetsDir: path.resolve(import.meta.dirname, "../../../resources/export-assets"),
};
let dir: string;
let page: (name: string) => string;

beforeAll(async () => {
	dir = await mkdtemp(path.join(os.tmpdir(), "praxity-hidden-pages-"));
	await writeFile(path.join(dir, "course.yaml"), "title: Ladders\nlessons: [a.prax, b.prax]\n");
	await writeFile(path.join(dir, "a.prax"), lesson("Alpha"));
	await writeFile(path.join(dir, "b.prax"), lesson("Beta"));
	await persistFixtureIdentity(dir);
	const output = path.join(dir, "course.zip");
	const result = await runPraxityCli(
		["export", dir, "--format", "html", "--output", output],
		runtime,
	);
	expect(result.exitCode, result.stderr).toBe(0);
	const files = new AdmZip(output);
	page = (name) => files.readAsText(`${name}.html`);
});

afterAll(() => rm(dir, { recursive: true, force: true }));

it.each(["Alpha", "Beta"])(
	"keeps the label, time, page count and variables of lesson %s, whose first page is hidden",
	(name) => {
		const html = page(`${name.toLowerCase()}-start`);
		for (const text of [
			`${name} module`,
			`${name} minutes`,
			"Page 1 of 2",
			'"name":"alphaScore"',
			'"name":"betaScore"',
		])
			expect(html).toContain(text);
	},
);

it("exports the practice blocks of shown pages and leaves out those of hidden pages and their rules", () => {
	const html = page("alpha-start");
	expect(html).toContain("Explain shownAlpha.");
	expect(html).not.toContain("oldAlpha");
	expect(html).not.toContain("The unused answer.");
});

it.each(["course", "lesson"] as const)(
	"puts a slide deck's settings on the first shown page of a %s export",
	async (scope) => {
		await writeFile(
			path.join(dir, "course.yaml"),
			"title: Ladders\nmoduleDeck: true\nlessons: [a.prax, b.prax]\n",
		);
		const input = await buildCourseExportInput({
			projectDir: dir,
			scope,
			lessonFilename: "a.prax",
			completionThreshold: 0,
			viewerVersionPath: path.join(dir, "viewer-version.json"),
		});
		const [first] = splitBlocksIntoPages(input.blocks, "Ladders");
		expect(first).toMatchObject({
			title: "Alpha start",
			isFirstPageOfLesson: true,
			data: { deckNavigation: { navCourseTitle: false } },
		});
	},
);

it.each(["course", "lesson"])(
	"refuses a course whose %s design hides every page by default",
	async (place) => {
		const root = await mkdtemp(path.join(os.tmpdir(), "praxity-hidden-default-"));
		try {
			const design = "design:\n  componentDefaults:\n    pageBreak:\n      hide: true\n";
			const [course, lesson] = place === "course" ? [design, ""] : ["", design];
			await writeFile(
				path.join(root, "course.yaml"),
				`title: Ladders\nlessons: [a.prax]\n${course}`,
			);
			await writeFile(path.join(root, "a.prax"), `---\ntitle: A\n${lesson}---\n# Draft\n\nText.\n`);
			await persistFixtureIdentity(root);
			for (const format of ["inspect", "html", "scorm-1.2", "scorm-2004", "runtime", "pdf"]) {
				const output = path.join(root, format === "pdf" ? "course.pdf" : "course.zip");
				const result = await runPraxityCli(
					format === "inspect"
						? ["inspect", root, "--lang", "fr"]
						: ["export", root, "--format", format, "--output", output, "--lang", "fr"],
					runtime,
				);
				expect(result.exitCode, format).toBe(1);
				expect(result.stderr).toContain(
					"Studio ne masque plus les pages avec design.componentDefaults.pageBreak.hide.",
				);
				await expect(access(output)).rejects.toThrow("ENOENT");
			}
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	},
);
