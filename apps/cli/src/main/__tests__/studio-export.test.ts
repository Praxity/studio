import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { afterEach, describe, expect, it, vi } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import { runPraxityCli } from "../cli";
import { retainedSession } from "./fixtures/studio-session";

const roots: string[] = [];
const servers: { close(): Promise<void> }[] = [];
const resourcesDir = fileURLToPath(new URL("../../../resources/", import.meta.url));
const runtime = {
	appVersion: "0.3.0",
	exportAssetsDir: join(resourcesDir, "export-assets"),
	typstExecutablePath:
		process.env.PRAXITY_TEST_TYPST ??
		join(resourcesDir, "typst", process.platform === "win32" ? "typst.exe" : "typst"),
};
async function fixture() {
	const root = await mkdtemp(
		join(process.env.PRAXITY_TEST_ARTIFACTS ?? tmpdir(), "studio-export-"),
	);
	roots.push(root);
	const projectDir = join(root, "project");
	await mkdir(projectDir);

	await writeFile(
		join(projectDir, "lesson.prax"),
		"---\ntitle: Course\n---\n\n# Course\n\nExport body.\n",
	);
	await writeFile(join(root, "workspace.praxity.yaml"), "defaultLocale: fr\n");
	return { root, projectDir };
}
async function courseFixture(source: string, locale: string) {
	const files = await fixture();
	await writeFile(join(files.projectDir, "lesson.prax"), source);
	await writeFile(
		join(files.projectDir, "course.yaml"),
		`title: Course\nlocale: ${locale}\nlessons: [lesson.prax]\n`,
	);
	return files;
}
afterEach(async () => {
	vi.unstubAllEnvs();
	await Promise.all(servers.splice(0).map((server) => server.close()));
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
describe("CLI deck gates", () => {
	async function exportGate(body: string, enabled: boolean, locale = "en") {
		const files = await fixture();
		await writeFile(
			join(files.projectDir, "course.yaml"),
			`title: Gates\nlocale: ${locale}\nmoduleDeck: ${enabled}\nlessons: [lesson.prax]\n`,
		);
		await writeFile(join(files.projectDir, "lesson.prax"), `# Gates\n\n${body}`);
		await persistFixtureIdentity(files.projectDir);
		const output = join(files.root, "course.zip");
		const result = await runPraxityCli(
			["export", files.projectDir, "--format", "html", "--output", output, "--lang", locale],
			{ appVersion: "0.3.0", exportAssetsDir: join(resourcesDir, "export-assets") },
		);
		return { result, output };
	}
	for (const enabled of [true, false]) {
		for (const [kind, body, rule] of [
			[
				"self-check",
				"::: self-check Explain why. {deckGate=attempt}\nmodel: Because.\n:: Reason\nmissed: Explain the reason.\n:::\n",
				"attempt",
			],
			...["attempt", "pass"].flatMap((rule) => [
				["assessment", `::: choice Choose {deckGate=${rule}}\n(x) Yes\n( ) No\n:::\n`, rule],
				[
					"assessment group",
					`::: group Together {deckGate=${rule}}\n::: choice Choose\n(x) Yes\n( ) No\n:::\n:::\n`,
					rule,
				],
			]),
		]) {
			it(`exports ${kind} ${rule} with deck mode ${enabled}`, async () => {
				const { result, output } = await exportGate(body, enabled);
				expect(result.exitCode, result.stdout).toBe(0);
				const html = new AdmZip(await readFile(output))
					.getEntries()
					.filter((entry) => entry.entryName.endsWith(".html"))
					.map((entry) => entry.getData().toString())
					.join("\n");
				expect(html).toContain("Gates");
				if (enabled) expect(html).toContain(`"rule":"${rule}"`);
				if (!enabled) expect(html).not.toContain(`"rule":"${rule}"`);
			});
		}
		for (const locale of ["en", "fr"]) {
			it.each([
				["value", "::: choice Choose {deckGate=never}\n(x) Yes\n( ) No\n:::\n"],
				[
					"self-check pass",
					"::: self-check Explain. {deckGate=pass}\nmodel: Because.\n:: Reason\nmissed: Explain the reason.\n:::\n",
				],
				["block type", "::: note Note {deckGate=attempt}\nBody.\n:::\n"],
			])(
				`refuses invalid %s with a source location (${locale}, deck ${enabled})`,
				async (_kind, body) => {
					const { result } = await exportGate(body, enabled, locale);
					expect(result.exitCode, result.stdout).toBe(1);
					const response = JSON.parse(result.stdout);
					expect(response.error.code).toBe("project_invalid");
					expect(response.error.message).toContain("lesson.prax:3");
					expect(response.error.message).toMatch(
						locale === "fr" ? /deckGate\u00a0»/ : /"deckGate" setting/,
					);
				},
			);
		}
	}
});

describe("CLI exports", () => {
	async function publish(source: string, locale: string, format: string, answers = false) {
		const files = await courseFixture(source, locale);
		await persistFixtureIdentity(files.projectDir);
		const output = join(files.root, format === "pdf" ? "course.pdf" : "course.zip");
		const result = await runPraxityCli(
			[
				...["export", files.projectDir, "--format", format, "--output", output],
				...(answers ? ["--include-answer-sheet"] : []),
			],
			runtime,
		);
		expect(result.exitCode, result.stdout).toBe(0);
		expect(await readFile(join(files.projectDir, "lesson.prax"), "utf8")).toBe(source);
		return format === "pdf"
			? execFileSync("pdftotext", ["-layout", output, "-"], { encoding: "utf8" })
			: new AdmZip(await readFile(output))
					.getEntries()
					.filter((entry) => entry.entryName.endsWith(".html"))
					.map((entry) => entry.getData().toString())
					.join("\n");
	}
	for (const locale of ["en", "fr"]) {
		it.each([
			["html", false],
			["pdf", false],
			["pdf", true],
		] as const)(
			`publishes distractors in ${locale} as %s with answers=%s`,
			async (format, answers) => {
				const text = await publish(
					"# Practice\n::: write-distractors PrivateQuestion {name=wd}\nanswer: CLI_PRIVATE_ANSWER\n:: CLI_PRIVATE_LABEL\noption: CLI_PRIVATE_OPTION\n:::\n",
					locale,
					format,
					answers,
				);
				expect(text).toContain("PrivateQuestion");
				for (const value of ["CLI_PRIVATE_ANSWER", "CLI_PRIVATE_LABEL", "CLI_PRIVATE_OPTION"]) {
					if (answers) expect(text).toContain(value);
					else expect(text).not.toContain(value);
				}
			},
		);
		it.each(["html", "pdf"])(`publishes a retrieval sheet in ${locale} as %s`, async (format) => {
			const text = await publish(
				"# Practice\n::: retrieval-sheet Recall\n:: Question\nanswer: Answer\n:::\n",
				locale,
				format,
			);
			expect(text).toContain("Question");
			if (format === "html") {
				expect(text).toContain('data-retrieval-side="front"');
				expect(text).toContain('data-retrieval-side="back"');
				expect(text).toContain("<p>Question</p>");
				expect(text).toContain("<p>Answer</p>");
			}
		});
		it(`opens an empty ${locale} project and returns its coded canvas refusal`, async () => {
			const { projectDir } = await courseFixture("", locale);
			const retained = await retainedSession(projectDir, {
				exportAssetsDir: runtime.exportAssetsDir,
			});
			servers.push(retained);
			expect(await retained.invoke("canvasPreviewBuild")).toMatchObject({
				status: 422,
				error: {
					code: "EEMPTYCOURSE",
					message:
						locale === "fr"
							? "Impossible de publier un cours sans pages de contenu. Ajoutez au moins une page."
							: "Cannot publish a course with no content pages. Add at least one page.",
				},
			});
		});
		it(`CLI preserves the empty ${locale} refusal and an existing output`, async () => {
			const { projectDir, root } = await courseFixture("", locale);
			await persistFixtureIdentity(projectDir);
			for (const format of ["html", "scorm-1.2", "scorm-2004", "pdf"]) {
				const output = join(root, format === "pdf" ? "previous.pdf" : "previous.zip");
				await writeFile(output, "previous output");
				const result = await runPraxityCli(
					["export", projectDir, "--format", format, "--output", output, "--lang", locale],
					runtime,
				);
				expect(result.exitCode).toBe(1);
				expect(JSON.parse(result.stdout)).toEqual({
					ok: false,
					error: {
						code: "EEMPTYCOURSE",
						message:
							locale === "fr"
								? "Impossible de publier un cours sans pages de contenu. Ajoutez au moins une page."
								: "Cannot publish a course with no content pages. Add at least one page.",
					},
				});
				expect(await readFile(output, "utf8")).toBe("previous output");
			}
		});
	}
});

describe("ignored lesson layout warning", () => {
	const notice =
		"lesson.prax: design.navArchetype in this lesson is ignored, because the steps layout applies to a whole course. To use steps for the whole course, set design.navArchetype: steps in course.yaml.";
	async function stepsLesson() {
		const files = await fixture();
		await writeFile(
			join(files.projectDir, "course.yaml"),
			"title: Course\nlocale: en\ndesign:\n  navArchetype: sidebar\nlessons: [lesson.prax]\n",
		);
		await writeFile(
			join(files.projectDir, "lesson.prax"),
			"---\ntitle: Course\ndesign:\n  navArchetype: steps\n---\n\n# Course\n\nExport body.\n",
		);
		await persistFixtureIdentity(files.projectDir);
		return files;
	}

	it("prints the warning with its file on the studio terminal when Read opens", async () => {
		const { projectDir } = await stepsLesson();
		const notices: string[] = [];
		const result = await runPraxityCli(["studio", projectDir, "--no-open"], {
			appVersion: "0.3.0",
			exportAssetsDir: join(resourcesDir, "export-assets"),
			writeNotice: (text) => notices.push(text),
		});
		if (result.studioServer) servers.push(result.studioServer);
		if (!result.studioServer) throw new Error(result.stderr);
		const read = await fetch(result.studioServer.readyUrl);
		expect(read.status).toBe(200);
		expect(await read.text()).toContain("Export body.");
		expect(notices).toContain(`${notice}\n`);
	});

	it("returns the warning from the CLI export", async () => {
		const files = await stepsLesson();
		const output = join(files.root, "course.zip");
		const cli = await runPraxityCli(
			["export", files.projectDir, "--format", "html", "--output", output],
			{ appVersion: "0.3.0", exportAssetsDir: join(resourcesDir, "export-assets") },
		);
		expect(cli.exitCode, cli.stderr).toBe(0);
		expect(cli.stderr).toContain(notice);
	});
});
