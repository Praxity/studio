import {
	copyFile,
	cp,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	symlink,
	writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { IdentityNode } from "@praxity/content-identity";
import { buildScormPackage } from "@praxity/export-pipeline";
import { ISLAND_MANIFEST_ENTRY_NAMES } from "@praxity/export-pipeline/bundle-viewer";
import { contrastRatio } from "@praxity/shared-blocks/color-math";
import { narrationRecordingInputs } from "@praxity/shared-blocks/narration";
import AdmZip from "adm-zip";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { serializeNarrationSidecarV2 } from "../../shared/narration-sidecar";
import {
	persistFixtureIdentity,
	persistLegacyPendingFixture,
	readIdentityFixture,
} from "../../test-utils/identity-fixture";
import { projectDiskSnapshot } from "../../test-utils/interrupted-project-write";
import { narrationFixture } from "../../test-utils/narration-fixture";
import { signalGif } from "../../test-utils/signal-gif";
import { runPraxityCli } from "../cli";
import type { AuthorWarning } from "../export/accessibility-enforcement";
import { buildExportInputFromProject } from "../export/build-export-input-from-project";
import { exportProject } from "../export/export-project";
import { loadIdentityStore } from "../identity-store";
import { createStudioProjectSession } from "../studio/project-session";
import { startStudioServer } from "../studio/server";
import { killJournalWriter } from "./fixtures/kill-journal-writer";

const HOST_FILENAMES = {
	standalone: "host-standalone-TEST1234.js",
	scorm12: "host-scorm12-TEST1234.js",
	scorm2004: "host-scorm2004-TEST1234.js",
	xapi: "host-xapi-TEST1234.js",
	runtime: "host-runtime-TEST1234.js",
} as const;
const SHELL_FILENAME = "course-shell-TEST1234.js";
const RESUME_FILENAME = "course-resume-TEST1234.js";
const ISLAND_FILENAMES = Object.fromEntries(
	ISLAND_MANIFEST_ENTRY_NAMES.map((name) => [name, `${name}-TEST1234.js`]),
);

const pipelineRoot = new URL("../../../../../packages/export-pipeline/", import.meta.url);
const fixtureCourseRuntimeLicense = () =>
	readFile(new URL("template/COURSE-RUNTIME-LICENSE.txt", pipelineRoot), "utf8");

describe("SCORM export end-to-end", () => {
	let projectDir: string;
	let exportAssetsDir: string;
	let projectTemplate: string;
	let exportAssetsTemplate: string;
	const fixtureRoots: string[] = [];

	beforeAll(async () => {
		projectDir = await mkdtemp(path.join(os.tmpdir(), "praxity-e2e-"));
		projectTemplate = projectDir;
		fixtureRoots.push(projectTemplate);
		await mkdir(path.join(projectDir, "assets"), { recursive: true });

		await writeFile(
			path.join(projectDir, "course.yaml"),
			[
				"title: Workplace Safety 101",
				"locale: en",
				"badge: true",
				"lessons:",
				"  - lesson-1.prax",
			].join("\n"),
			"utf-8",
		);

		await writeFile(
			path.join(projectDir, "lesson-1.prax"),
			"---\ntitle: Workplace Safety 101\n---\n\n# Untitled {hideTitle}\n\nWelcome to workplace safety training.\n\n![Safety gear](assets/safety.webp)\n\n# Untitled {hideTitle}\n\n::: quote\nHard hats are required in all construction zones.\n:::\n",
			"utf-8",
		);

		await writeFile(
			path.join(projectDir, "assets", "safety.webp"),
			Buffer.from([0x52, 0x49, 0x46, 0x46]),
		);

		exportAssetsDir = await mkdtemp(path.join(os.tmpdir(), "praxity-e2e-assets-"));
		exportAssetsTemplate = exportAssetsDir;
		fixtureRoots.push(exportAssetsTemplate);
		await writeFile(path.join(exportAssetsDir, "viewer.css"), "body{margin:0}", "utf-8");
		await writeFile(path.join(exportAssetsDir, "deck-shell.css"), ".praxity-deck{}", "utf-8");
		await writeFile(path.join(exportAssetsDir, "highlight.css"), ".praxity-highlight{}", "utf-8");
		await writeFile(
			path.join(exportAssetsDir, "retrieval-sheet.css"),
			".praxity-retrieval-sheet{}",
			"utf-8",
		);
		await writeFile(path.join(exportAssetsDir, SHELL_FILENAME), "window.shell={};", "utf-8");
		await writeFile(path.join(exportAssetsDir, RESUME_FILENAME), "", "utf-8");
		await writeFile(
			path.join(exportAssetsDir, "styles.css"),
			"body{font-family:Source Sans 3}",
			"utf-8",
		);
		await writeFile(path.join(exportAssetsDir, "styles-lite.css"), "", "utf-8");
		await mkdir(path.join(exportAssetsDir, "schemas", "scorm2004"), { recursive: true });
		await mkdir(path.join(exportAssetsDir, "schemas", "scorm12"), { recursive: true });
		await writeFile(path.join(exportAssetsDir, "review-comments.js"), "", "utf-8");
		await writeFile(path.join(exportAssetsDir, "review-comments.css"), "", "utf-8");
		await mkdir(path.join(exportAssetsDir, "islands"), { recursive: true });
		for (const filename of Object.values(ISLAND_FILENAMES)) {
			await writeFile(path.join(exportAssetsDir, "islands", filename), "", "utf-8");
		}
		for (const filename of Object.values(HOST_FILENAMES)) {
			await writeFile(path.join(exportAssetsDir, filename), "window.PraxityHost={};", "utf-8");
		}
		await writeFile(
			path.join(exportAssetsDir, "viewer.version.json"),
			JSON.stringify({ appVersion: "1.0.0", viewerSourceHash: "e2etest12345" }),
			"utf-8",
		);
		const packages = Object.fromEntries(
			await Promise.all(
				[
					"@mantine/core",
					"@tabler/icons",
					"@fontsource/source-sans-3",
					"@fontsource/source-serif-4",
					"prism-react-renderer",
				].map(async (name) => {
					const directory = new URL(`node_modules/${name}/`, pipelineRoot);
					const { version } = JSON.parse(
						await readFile(new URL("package.json", directory), "utf8"),
					);
					return [
						name,
						{
							name,
							version,
							texts: { LICENSE: await readFile(new URL("LICENSE", directory), "utf8") },
						},
					];
				}),
			),
		);
		await writeFile(
			path.join(exportAssetsDir, "viewer-manifest.json"),
			JSON.stringify({
				courseRuntimeLicense: await fixtureCourseRuntimeLicense(),
				thirdPartyNotices: {
					packages,
					outputs: Object.fromEntries(
						[
							"viewer.css",
							"deck-shell.css",
							"retrieval-sheet.css",
							"highlight.css",
							SHELL_FILENAME,
							RESUME_FILENAME,
							...Object.values(HOST_FILENAMES),
							...Object.values(ISLAND_FILENAMES).map((file) => `islands/${file}`),
						].map((file) => [file, []]),
					),
				},
				css: "viewer.css",
				deckCss: "deck-shell.css",
				retrievalSheetCss: "retrieval-sheet.css",
				highlightCss: "highlight.css",
				shell: SHELL_FILENAME,
				resume: RESUME_FILENAME,
				hosts: HOST_FILENAMES,
				islands: ISLAND_FILENAMES,
				islandFiles: Object.values(ISLAND_FILENAMES),
				islandDependencies: Object.fromEntries(
					Object.entries(ISLAND_FILENAMES).map(([name, filename]) => [name, [filename]]),
				),
			}),
			"utf-8",
		);
	});

	beforeEach(async () => {
		projectDir = await mkdtemp(path.join(os.tmpdir(), "praxity-e2e-"));
		exportAssetsDir = await mkdtemp(path.join(os.tmpdir(), "praxity-e2e-assets-"));
		await cp(projectTemplate, projectDir, { recursive: true });
		await cp(exportAssetsTemplate, exportAssetsDir, { recursive: true });
	});

	afterEach(async () => {
		await rm(projectDir, { recursive: true, force: true });
		await rm(exportAssetsDir, { recursive: true, force: true });
	});
	afterAll(async () => {
		await Promise.all(fixtureRoots.map((root) => rm(root, { recursive: true, force: true })));
	});

	const repeated = "# First\n\nRepeated.\n\nOld subject.\n\nRepeated.\n";
	const second = "# Second\n\nSecond body.\n";
	const note = "::: note\nInside.\n:::\n";
	const identityTemplates = new Map<
		string,
		{ root: string; original: Record<string, IdentityNode> }
	>();
	describe.each([
		[
			"leaf to another lesson",
			[repeated, second],
			["# First\n\nRepeated.\n\nOld subject.\n", `${second}\nRepeated.\n`],
		],
		[
			"original to another lesson",
			[repeated, second],
			["# First\n\nOld subject.\n\nRepeated.\n", "# Second\n\nRepeated.\n\nSecond body.\n"],
		],
		[
			"leaf to another page",
			[`${repeated}\n# Third\n\nThird body.\n`, second],
			["# First\n\nRepeated.\n\nOld subject.\n\n# Third\n\nThird body.\n\nRepeated.\n", second],
		],
		[
			"leaf into new container",
			[repeated, second],
			["# First\n\nRepeated.\n\nOld subject.\n\n::: note\nRepeated.\n:::\n", second],
		],
		[
			"leaf into saved container, CR3 limit retires only the rewritten container",
			[`${repeated}\n::: note\nInside note.\n:::\n`, second],
			[
				"# First\n\nRepeated.\n\nOld subject.\n\n::: note\nInside note.\n\nRepeated.\n:::\n",
				second,
			],
			"Inside note.",
		],
		[
			"leaf out of saved container, CR3 limit retires only the rewritten container",
			["# First\n\n::: note\nRepeated.\n\nRepeated.\n:::\n\nOld subject.\n", second],
			["# First\n\n::: note\nRepeated.\n:::\n\nOld subject.\n\nRepeated.\n", second],
			"Repeated. Repeated.",
		],
		[
			"copy into earlier lesson",
			["# First\n\nRepeated.\n\nOld subject.\n", "# Second\n\nRepeated.\n\nSecond body.\n"],
			[repeated, second],
		],
		["three copies", [`${repeated}\nRepeated.\n`, second], [repeated, `${second}\nRepeated.\n`]],
		[
			"container to another lesson",
			[`# First\n\n${note}\nOld subject.\n\n${note}`, second],
			[`# First\n\n${note}\nOld subject.\n`, `${second}\n${note}`],
		],
		[
			"container to another page",
			[`# First\n\n${note}\nOld subject.\n\n${note}\n# Third\n\nThird body.\n`, second],
			[`# First\n\n${note}\nOld subject.\n\n# Third\n\nThird body.\n\n${note}`, second],
		],
		[
			"move with rewrite in source lesson",
			[repeated, second],
			["# First\n\nRepeated.\n\nNew subject.\n", `${second}\nRepeated.\n`],
			"Old subject.",
		],
		[
			"move with rewrite in destination lesson",
			[repeated, second],
			["# First\n\nRepeated.\n\nOld subject.\n", "# Second\n\nNew second.\n\nRepeated.\n"],
			"Second body.",
		],
		[
			"move into new container with rewrite",
			[repeated, second],
			["# First\n\nRepeated.\n\nNew subject.\n\n::: note\nRepeated.\n:::\n", second],
			"Old subject.",
		],
	] satisfies [string, [string, string], [string, string], string?][])(
		"exports HTML with durable copy IDs after %s",
		(_, before, after, rewritten = undefined) => {
			let template: { root: string; original: Record<string, IdentityNode> };
			beforeAll(async () => {
				const key = JSON.stringify(before);
				const existing = identityTemplates.get(key);
				if (existing) {
					template = existing;
					return;
				}
				const root = await mkdtemp(path.join(os.tmpdir(), "praxity-e2e-identity-"));
				fixtureRoots.push(root);
				await writeFile(
					path.join(root, "course.yaml"),
					"title: Example\nlocale: en\nlessons: [lesson-1.prax, lesson-2.prax]\n",
				);
				await writeFile(path.join(root, "lesson-1.prax"), before[0]);
				await writeFile(path.join(root, "lesson-2.prax"), before[1]);
				const init = () =>
					runPraxityCli(["identity", "init", root], {
						appVersion: "1.0.0",
						exportAssetsDir: exportAssetsTemplate,
					});
				expect((await init()).exitCode).toBe(0);
				template = {
					root,
					original: Object.assign(
						{},
						...(await loadIdentityStore(root)).snapshots.map((s) => s.nodes),
					),
				};
				identityTemplates.set(key, template);
			});
			it("preserves the original IDs in exported HTML", async () => {
				await cp(template.root, projectDir, { recursive: true });
				const runtime = { appVersion: "1.0.0", exportAssetsDir };
				const write = async (sources: [string, string]) => {
					await writeFile(path.join(projectDir, "lesson-1.prax"), sources[0]);
					await writeFile(path.join(projectDir, "lesson-2.prax"), sources[1]);
				};
				const init = () => runPraxityCli(["identity", "init", projectDir], runtime);
				const nodes = async (): Promise<Record<string, IdentityNode>> =>
					Object.assign({}, ...(await loadIdentityStore(projectDir)).snapshots.map((s) => s.nodes));
				const original = template.original;
				await write(after);
				const beforeRefusal = rewritten ? await projectDiskSnapshot(projectDir) : undefined;
				const initialized = await init();
				if (rewritten) {
					expect(initialized.exitCode).toBe(1);
					expect(JSON.parse(initialized.stdout).error.message).toContain(
						`Identity initialization refused: existing blocks could not be matched. Run praxity identity init '${projectDir}' --rederive --confirm-unpublished only if this course has never been published.`,
					);
					expect(await nodes()).toEqual(original);
					expect(await projectDiskSnapshot(projectDir)).toEqual(beforeRefusal);
					expect(await readFile(path.join(projectDir, "lesson-1.prax"), "utf8")).toBe(after[0]);
					expect(await readFile(path.join(projectDir, "lesson-2.prax"), "utf8")).toBe(after[1]);
					const retiredIds = Object.entries(original)
						.filter(
							([, node]) =>
								node.matchText === rewritten &&
								node.parent !== null &&
								original[node.parent].kind === "page",
						)
						.map(([id]) => id);
					expect(retiredIds).toHaveLength(1);
					const confirmed = await runPraxityCli(
						["identity", "init", projectDir, "--rederive", "--confirm-unpublished"],
						runtime,
					);
					expect(confirmed.exitCode, confirmed.stderr).toBe(0);
					expect(
						JSON.parse(confirmed.stdout).retired.map((node: { id: string }) => node.id),
					).toEqual(retiredIds);
				} else {
					expect(initialized.exitCode, initialized.stderr).toBe(0);
				}
				const stored = await nodes();
				for (const [id, node] of Object.entries(original)) {
					expect(stored[id].status).toBe(
						node.matchText === rewritten &&
							node.parent !== null &&
							original[node.parent].kind === "page"
							? "retired"
							: "active",
					);
					if (
						node.parent &&
						original[node.parent].kind === "block" &&
						original[node.parent].matchText !== rewritten
					)
						expect(stored[id].parent).toBe(node.parent);
				}
				expect(
					Object.values(stored)
						.filter((n) => n.status === "retired")
						.map((n) => n.matchText),
				).toEqual(rewritten ? [rewritten] : []);
				const output = path.join(exportAssetsDir, "moved.zip");
				const exported = await runPraxityCli(
					["export", projectDir, "--format", "html", "--output", output],
					runtime,
				);
				expect(exported.exitCode, exported.stderr).toBe(0);
				const zip = new AdmZip(output);
				const html = zip
					.getEntries()
					.filter((entry) => entry.entryName.endsWith(".html"))
					.map((entry) => zip.readAsText(entry))
					.join("\n");
				for (const [id, node] of Object.entries(original)) {
					if (node.kind === "block" && ["Repeated.", "Inside."].includes(node.matchText))
						expect(html).toContain(id);
				}
				expect((await init()).stdout.trim()).toBe('{"ok":true,"changed":false}');
			});
		},
	);

	const untitled = "# Untitled {hideTitle}\n\n";
	const secondPage = "# Second\n\nSecond body.\n";
	describe.each([
		[
			"Beta moved to lesson two",
			[`${untitled}Alpha text.\n\n${untitled}Beta text.\n`, secondPage],
			[`${untitled}Alpha text.\n`, `${secondPage}\n${untitled}Beta text.\n`],
			1,
		],
		[
			"Beta moved into a lesson with the same title",
			[`${untitled}Alpha text.\n`, `${untitled}Beta text.\n\n${secondPage}`],
			[`${untitled}Alpha text.\n\n${untitled}Beta text.\n`, secondPage],
			5,
		],
	] satisfies [string, [string, string], [string, string], number][])(
		"same-titled page repair: %s",
		(_, before, moved, line) => {
			let template: string;
			let original: Record<string, IdentityNode>;
			beforeAll(async () => {
				template = await mkdtemp(path.join(os.tmpdir(), "praxity-page-identity-"));
				fixtureRoots.push(template);
				await writeFile(
					path.join(template, "course.yaml"),
					"title: Example\nlessons: [lesson-1.prax, lesson-2.prax]\n",
				);
				await writeFile(path.join(template, "lesson-1.prax"), before[0]);
				await writeFile(path.join(template, "lesson-2.prax"), before[1]);
				expect(
					(
						await runPraxityCli(["identity", "init", template], {
							appVersion: "1.0.0",
							exportAssetsDir: exportAssetsTemplate,
						})
					).exitCode,
				).toBe(0);
				original = Object.assign(
					{},
					...(await loadIdentityStore(template)).snapshots.map((s) => s.nodes),
				);
			});
			describe.each(["en", "fr"])("%s", (locale) => {
				it.each(["move back", "confirmed rederive"])(
					"completes %s through init and HTML export",
					async (repair) => {
						const course = path.join(projectDir, "course{course}{file}{line}");
						await mkdir(course);
						await cp(template, course, { recursive: true });
						const runtime = { appVersion: "1.0.0", exportAssetsDir };
						const init = (...flags: string[]) =>
							runPraxityCli(["identity", "init", course, "--lang", locale, ...flags], runtime);
						const output = path.join(exportAssetsDir, "same-title.zip");
						const exportHtml = () =>
							runPraxityCli(
								["export", course, "--format", "html", "--output", output, "--lang", locale],
								runtime,
							);
						await writeFile(path.join(course, "lesson-1.prax"), moved[0]);
						await writeFile(path.join(course, "lesson-2.prax"), moved[1]);
						const bytes = await projectDiskSnapshot(course);
						const refusedInit = await init();
						expect(await projectDiskSnapshot(course)).toEqual(bytes);
						const refusedExport = await exportHtml();
						expect(refusedInit.exitCode).toBe(1);
						expect(refusedExport.exitCode).toBe(1);
						expect(JSON.parse(refusedInit.stdout).error.message).toBe(
							locale === "fr"
								? `Initialisation des identités refusée : lesson-1.prax:${line} est une page qui porte le même titre qu'une autre page ; Praxity ne peut pas savoir quelle page garde quel identifiant. Pour conserver les identifiants des pages, remettez la page où elle était, puis lancez praxity identity init '${course}'. Seulement si ce cours n'a jamais été publié, vous pouvez plutôt lancer praxity identity init '${course}' --rederive --confirm-unpublished ; ces pages recevront alors de nouveaux identifiants.`
								: `Identity initialization refused: lesson-1.prax:${line} is a page with the same title as another page, so Praxity can't tell which page keeps which ID. To keep the page IDs, move the page back to where it was, then run praxity identity init '${course}'. Only if this course has never been published, you can instead run praxity identity init '${course}' --rederive --confirm-unpublished; those pages then get new IDs.`,
						);
						expect(JSON.parse(refusedExport.stdout).error.message).toBe(
							locale === "fr"
								? `Export refusé : lesson-1.prax:${line} est une page qui porte le même titre qu'une autre page ; Praxity ne peut pas savoir quelle page garde quel identifiant. Pour conserver les identifiants des pages, remettez la page où elle était, lancez praxity identity init '${course}', puis relancez l'export. Seulement si ce cours n'a jamais été publié, vous pouvez plutôt lancer praxity identity init '${course}' --rederive --confirm-unpublished ; ces pages recevront alors de nouveaux identifiants.`
								: `Export refused: lesson-1.prax:${line} is a page with the same title as another page, so Praxity can't tell which page keeps which ID. To keep the page IDs, move the page back to where it was, run praxity identity init '${course}', then export again. Only if this course has never been published, you can instead run praxity identity init '${course}' --rederive --confirm-unpublished; those pages then get new IDs.`,
						);
						expect(await projectDiskSnapshot(course)).toEqual(bytes);
						const pageIds = Object.entries(original)
							.filter(([, node]) => node.kind === "page" && node.label === "Untitled")
							.map(([id]) => id);
						expect(pageIds).toHaveLength(2);
						if (repair === "move back") {
							await writeFile(path.join(course, "lesson-1.prax"), before[0]);
							await writeFile(path.join(course, "lesson-2.prax"), before[1]);
							const restored = await init();
							expect(restored.exitCode, restored.stderr).toBe(0);
							expect(JSON.parse(restored.stdout)).toEqual({ ok: true, changed: false });
						} else {
							const confirmed = await init("--rederive", "--confirm-unpublished");
							expect(confirmed.exitCode, confirmed.stderr).toBe(0);
							expect(
								JSON.parse(confirmed.stdout)
									.retired.map((node: { id: string }) => node.id)
									.sort(),
							).toEqual([...pageIds].sort());
						}
						const stored: Record<string, IdentityNode> = Object.assign(
							{},
							...(await loadIdentityStore(course)).snapshots.map((s) => s.nodes),
						);
						for (const [id, node] of Object.entries(original)) {
							expect(stored[id].status).toBe(
								repair === "confirmed rederive" && pageIds.includes(id) ? "retired" : "active",
							);
							if (node.kind === "block")
								expect(stored[stored[id].parent ?? ""]?.status).toBe("active");
						}
						for (const [index, source] of (repair === "move back" ? before : moved).entries())
							expect(await readFile(path.join(course, `lesson-${index + 1}.prax`))).toEqual(
								Buffer.from(source),
							);
						const exported = await exportHtml();
						expect(exported.exitCode, exported.stderr).toBe(0);
						const zip = new AdmZip(output);
						const html = zip
							.getEntries()
							.filter((entry) => entry.entryName.endsWith(".html"))
							.map((entry) => zip.readAsText(entry))
							.join("\n");
						for (const [id, node] of Object.entries(original))
							if (node.kind === "block") expect(html).toContain(id);
						const unchanged = await init();
						expect(unchanged.exitCode).toBe(0);
						expect(JSON.parse(unchanged.stdout)).toEqual({ ok: true, changed: false });
					},
				);
			});
		},
	);

	describe.each([
		[
			"distinct titles moved across lessons",
			["# Alpha\n\nAlpha text.\n\n# Beta\n\nBeta text.\n", secondPage],
			["# Alpha\n\nAlpha text.\n", `${secondPage}\n# Beta\n\nBeta text.\n`],
		],
		[
			"same titles swapped within one lesson",
			["# Practice\n\nAlpha text.\n\n# Practice\n\nBeta text.\n", secondPage],
			["# Practice\n\nBeta text.\n\n# Practice\n\nAlpha text.\n", secondPage],
		],
	] satisfies [string, [string, string], [string, string]][])(
		"same-titled page control: %s",
		(_, before, after) => {
			let template: string;
			let original: Record<string, IdentityNode>;
			beforeAll(async () => {
				template = await mkdtemp(path.join(os.tmpdir(), "praxity-page-control-"));
				fixtureRoots.push(template);
				await writeFile(
					path.join(template, "course.yaml"),
					"title: Example\nlessons: [lesson-1.prax, lesson-2.prax]\n",
				);
				await writeFile(path.join(template, "lesson-1.prax"), before[0]);
				await writeFile(path.join(template, "lesson-2.prax"), before[1]);
				expect(
					(
						await runPraxityCli(["identity", "init", template], {
							appVersion: "1.0.0",
							exportAssetsDir: exportAssetsTemplate,
						})
					).exitCode,
				).toBe(0);
				original = Object.assign(
					{},
					...(await loadIdentityStore(template)).snapshots.map((s) => s.nodes),
				);
			});
			it.each(["en", "fr"])("keeps every ID through init and HTML export in %s", async (locale) => {
				await cp(template, projectDir, { recursive: true });
				const runtime = { appVersion: "1.0.0", exportAssetsDir };
				const init = () =>
					runPraxityCli(["identity", "init", projectDir, "--lang", locale], runtime);
				await writeFile(path.join(projectDir, "lesson-1.prax"), after[0]);
				await writeFile(path.join(projectDir, "lesson-2.prax"), after[1]);
				const moved = await init();
				expect(moved.exitCode, moved.stderr).toBe(0);
				const stored = Object.assign(
					{},
					...(await loadIdentityStore(projectDir)).snapshots.map((s) => s.nodes),
				);
				for (const id of Object.keys(original)) expect(stored[id].status).toBe("active");
				const exported = await runPraxityCli(
					[
						"export",
						projectDir,
						"--format",
						"html",
						"--output",
						path.join(exportAssetsDir, "page-control.zip"),
						"--lang",
						locale,
					],
					runtime,
				);
				expect(exported.exitCode, exported.stderr).toBe(0);
				expect(JSON.parse((await init()).stdout)).toEqual({ ok: true, changed: false });
			});
		},
	);

	it.each(["en", "fr"])(
		"same-titled page count raised keeps duplicate advice in %s",
		async (locale) => {
			const first = `${untitled}Alpha text.\n\n${untitled}Beta text.\n`;
			await writeFile(
				path.join(projectDir, "course.yaml"),
				"title: Example\nlessons: [lesson-1.prax, lesson-2.prax]\n",
			);
			await writeFile(path.join(projectDir, "lesson-1.prax"), first);
			await writeFile(path.join(projectDir, "lesson-2.prax"), secondPage);
			const runtime = { appVersion: "1.0.0", exportAssetsDir };
			const init = () => runPraxityCli(["identity", "init", projectDir, "--lang", locale], runtime);
			expect((await init()).exitCode).toBe(0);
			const original = Object.assign(
				{},
				...(await loadIdentityStore(projectDir)).snapshots.map((s) => s.nodes),
			);
			await writeFile(path.join(projectDir, "lesson-1.prax"), `${first}\n${untitled}Gamma text.\n`);
			const bytes = await projectDiskSnapshot(projectDir);
			const refused = await init();
			expect(await projectDiskSnapshot(projectDir)).toEqual(bytes);
			const refusedExport = await runPraxityCli(
				[
					"export",
					projectDir,
					"--format",
					"html",
					"--output",
					path.join(exportAssetsDir, "extra-page.zip"),
					"--lang",
					locale,
				],
				runtime,
			);
			expect(refused.exitCode).toBe(1);
			expect(refusedExport.exitCode).toBe(1);
			expect(JSON.parse(refused.stdout).error.message).toBe(
				locale === "fr"
					? `Initialisation des identités refusée : lesson-1.prax:9 répète un bloc qui a déjà un identifiant ; Praxity ne peut pas savoir quelle copie le garde. Modifiez ou supprimez la copie en trop, puis lancez praxity identity init '${projectDir}'. La copie dont le texte n'a pas changé garde l'identifiant d'origine.`
					: `Identity initialization refused: lesson-1.prax:9 repeats a block that already has an ID, so Praxity can't tell which copy keeps it. Change or remove the extra copy, then run praxity identity init '${projectDir}'. The copy with the unchanged text keeps the original ID.`,
			);
			expect(JSON.parse(refusedExport.stdout).error.message).toBe(
				locale === "fr"
					? `Export refusé : lesson-1.prax:9 répète un bloc qui a déjà un identifiant. Modifiez ou supprimez la copie en trop, lancez praxity identity init '${projectDir}', puis relancez l'export.`
					: `Export refused: lesson-1.prax:9 repeats a block that already has an ID. Change or remove the extra copy, run praxity identity init '${projectDir}', then export again.`,
			);
			expect(await projectDiskSnapshot(projectDir)).toEqual(bytes);
			await writeFile(path.join(projectDir, "lesson-1.prax"), first);
			expect(JSON.parse((await init()).stdout)).toEqual({ ok: true, changed: false });
			const stored = Object.assign(
				{},
				...(await loadIdentityStore(projectDir)).snapshots.map((s) => s.nodes),
			);
			for (const id of Object.keys(original)) expect(stored[id].status).toBe("active");
			const exported = await runPraxityCli(
				[
					"export",
					projectDir,
					"--format",
					"html",
					"--output",
					path.join(exportAssetsDir, "extra-page.zip"),
					"--lang",
					locale,
				],
				runtime,
			);
			expect(exported.exitCode, exported.stderr).toBe(0);
		},
	);

	it("exports a course for the runtime with its answer key beside the site", async () => {
		await writeFile(
			path.join(projectDir, "course.yaml"),
			"title: Example\nlocale: en\nlessons: [lesson-1.prax]\n",
		);
		await writeFile(
			path.join(projectDir, "lesson-1.prax"),
			"---\ntitle: Tools\n---\n\n# First page\n\n::: choice Which tool fits?\n(x) A wrench\n( ) A hammer\n:::\n",
		);
		const runtime = { appVersion: "1.0.0", exportAssetsDir };
		const output = path.join(exportAssetsDir, "runtime.zip");
		expect((await runPraxityCli(["identity", "init", projectDir], runtime)).exitCode).toBe(0);
		const exported = await runPraxityCli(
			["export", projectDir, "--format", "runtime", "--output", output],
			runtime,
		);
		expect(exported.exitCode, exported.stderr).toBe(0);
		expect(JSON.parse(exported.stdout)).toMatchObject({ ok: true, format: "runtime" });
		const zip = new AdmZip(output);
		expect(zip.readAsText("site/first-page.html")).toContain(
			`{"format":"runtime","version":"${JSON.parse(zip.readAsText("course.json")).version}","lessons":[`,
		);
		expect(zip.getEntry("site/course.json")).toBeNull();
		const { course, snapshots } = await loadIdentityStore(projectDir);
		expect(JSON.parse(zip.readAsText("course.json"))).toMatchObject({
			courseId: course?.courseId,
			title: "Example",
			lessons: [
				{
					id: snapshots[0].lessonId,
					title: "Tools",
					language: "en",
					questions: [
						{
							wording: "Which tool fits?",
							options: [
								{ label: "A wrench", correct: true },
								{ label: "A hammer", correct: false },
							],
						},
					],
				},
			],
		});
	});

	it("exports a hand-written multi-lesson course only after explicit identity initialization", async () => {
		await writeFile(
			path.join(projectDir, "course.yaml"),
			"title: Example\nlocale: en\nlessons: [lesson-1.prax, lesson-2.prax]\n",
		);
		await writeFile(path.join(projectDir, "lesson-1.prax"), "# First page\n\nFirst lesson.\n");
		await writeFile(path.join(projectDir, "lesson-2.prax"), "# Second page\n\nSecond lesson.\n");
		const runtime = { appVersion: "1.0.0", exportAssetsDir };
		const output = path.join(exportAssetsDir, "course.zip");
		const args = ["export", projectDir, "--format", "html", "--output", output];
		for (const [locale, advice] of [
			[
				"en",
				`Run praxity identity init '${projectDir}' to record page and block identity, then export again. Resolve any reported source or identity errors first.`,
			],
			[
				"fr",
				`Exécutez praxity identity init '${projectDir}' pour enregistrer les identités des pages et des blocs, puis relancez l'export. Corrigez d'abord toute erreur de source ou d'identité signalée.`,
			],
		]) {
			const refused = await runPraxityCli([...args, "--lang", locale], runtime);
			expect(refused.exitCode).toBe(1);
			expect(JSON.parse(refused.stdout).error.code).toBe("project_invalid");
			expect(JSON.parse(refused.stdout).error.message).toContain(advice);
			expect(refused.stderr).toContain(advice);
			expect(JSON.parse(refused.stdout).error.message.split("\n")[0]).toBe(
				locale === "fr"
					? "Export refusé : les identités du cours doivent être enregistrées ou examinées avant l'export."
					: "Export refused: course identity must be recorded or reviewed before export.",
			);
			await expect(
				readFile(path.join(projectDir, ".praxity/identity/course.json")),
			).rejects.toMatchObject({ code: "ENOENT" });
		}
		expect((await runPraxityCli(["identity", "init", projectDir], runtime)).exitCode).toBe(0);
		const identityDirectory = ".praxity/identity";
		const paths = [
			"course.yaml",
			"lesson-1.prax",
			"lesson-2.prax",
			...(await readdir(path.join(projectDir, identityDirectory), { recursive: true }))
				.filter((file) => file.endsWith(".json"))
				.map((file) => path.join(identityDirectory, file)),
		];
		const snapshot = () =>
			Promise.all(
				paths.map(async (file) => ({
					bytes: await readFile(path.join(projectDir, file)),
					mtime: (await stat(path.join(projectDir, file))).mtimeMs,
				})),
			);
		const beforeExport = await snapshot();
		const exported = await runPraxityCli(args, runtime);
		expect(exported.exitCode).toBe(0);
		expect(await snapshot()).toEqual(beforeExport);
		const zip = new AdmZip(await readFile(output));
		const html = zip
			.getEntries()
			.filter((entry) => entry.entryName.endsWith(".html"))
			.map((entry) => zip.readAsText(entry))
			.join("\n");
		expect(html).toContain("First lesson.");
		expect(html).toContain("Second lesson.");
	});

	it("routes an invalid addition to source repair without suggesting re-derivation", async () => {
		await writeFile(path.join(projectDir, "lesson-1.prax"), "# First\n\nOriginal paragraph.\n");
		const runtime = { appVersion: "1.0.0", exportAssetsDir };
		expect((await runPraxityCli(["identity", "init", projectDir], runtime)).exitCode).toBe(0);
		const before = await loadIdentityStore(projectDir);
		await writeFile(
			path.join(projectDir, "lesson-1.prax"),
			"# First\n\nOriginal paragraph.\n\n::: note\nUnclosed addition\n",
		);
		const refused = await runPraxityCli(
			[
				"export",
				projectDir,
				"--format",
				"html",
				"--output",
				path.join(exportAssetsDir, "invalid.zip"),
			],
			runtime,
		);
		expect(refused.exitCode).toBe(1);
		expect(refused.stderr).not.toContain("--rederive");
		expect((await runPraxityCli(["identity", "init", projectDir], runtime)).stderr).toContain(
			"lesson-1.prax:5 contains a source error",
		);
		expect(await loadIdentityStore(projectDir)).toEqual(before);
	});

	it.each(["append", "insert"])(
		"records two hand-added headings, %s, preserving every saved ID",
		async (placement) => {
			const original = "# First\n\nOriginal paragraph.\n\n## Existing heading\n\nLast paragraph.\n";
			const additions = "## Added one\n\n## Added two\n\n";
			await writeFile(path.join(projectDir, "lesson-1.prax"), original);
			const runtime = { appVersion: "1.0.0", exportAssetsDir };
			expect((await runPraxityCli(["identity", "init", projectDir], runtime)).exitCode).toBe(0);
			const before = await loadIdentityStore(projectDir);
			const oldIds = before.snapshots.flatMap((snapshot) => Object.keys(snapshot.nodes));
			const source =
				placement === "append"
					? original + additions
					: original.replace("## Existing", `${additions}## Existing`);
			await writeFile(path.join(projectDir, "lesson-1.prax"), source);
			const args = [
				"export",
				projectDir,
				"--format",
				"html",
				"--output",
				path.join(exportAssetsDir, "additions.zip"),
			];
			for (const locale of ["en", "fr"]) {
				const refused = await runPraxityCli([...args, "--lang", locale], runtime);
				expect(refused.exitCode).toBe(1);
				expect(refused.stderr).toContain("praxity identity init");
				expect(refused.stderr).not.toContain("--rederive");
				const line = placement === "append" ? 8 : 5;
				expect(refused.stderr).toContain(`lesson-1.prax:${line}`);
				expect(refused.stderr).toContain(`lesson-1.prax:${line + 2}`);
				expect(refused.stderr).toContain('"First"');
			}
			expect(await loadIdentityStore(projectDir)).toEqual(before);
			expect((await runPraxityCli(["identity", "init", projectDir], runtime)).exitCode).toBe(0);
			const after = await loadIdentityStore(projectDir);
			const nodes = Object.assign({}, ...after.snapshots.map((snapshot) => snapshot.nodes));
			for (const id of oldIds) expect(nodes[id].status).toBe("active");
			const newHeadings = Object.entries(nodes).filter(([, node]) =>
				["Added one", "Added two"].includes((node as { label: string }).label),
			);
			expect(newHeadings).toHaveLength(2);
			for (const [id] of newHeadings) expect(oldIds).not.toContain(id);
			expect(await readFile(path.join(projectDir, "lesson-1.prax"), "utf8")).toBe(source);
			expect((await runPraxityCli(args, runtime)).exitCode).toBe(0);
			expect(
				JSON.parse((await runPraxityCli(["identity", "init", projectDir], runtime)).stdout),
			).toEqual({ ok: true, changed: false });
			expect(await loadIdentityStore(projectDir)).toEqual(after);
		},
	);

	it.each(["en", "fr"])(
		"gives ambiguous duplicate export the duplicate repair route in %s",
		async (locale) => {
			await writeFile(path.join(projectDir, "lesson-1.prax"), "# First\n\nRepeated.\n");
			const runtime = { appVersion: "1.0.0", exportAssetsDir };
			expect((await runPraxityCli(["identity", "init", projectDir], runtime)).exitCode).toBe(0);
			await writeFile(
				path.join(projectDir, "lesson-1.prax"),
				"# First\n\nRepeated.\n\nRepeated.\n",
			);
			const before = await loadIdentityStore(projectDir);
			const plain = await runPraxityCli(
				["identity", "init", projectDir, "--lang", locale],
				runtime,
			);
			const exported = await runPraxityCli(
				[
					"export",
					projectDir,
					"--format",
					"html",
					"--output",
					path.join(exportAssetsDir, "duplicate.zip"),
					"--lang",
					locale,
				],
				runtime,
			);
			expect(plain.exitCode).toBe(1);
			expect(exported.exitCode).toBe(1);
			expect(JSON.parse(exported.stdout).error.message).toBe(
				locale === "en"
					? `Export refused: lesson-1.prax:5 repeats a block that already has an ID. Change or remove the extra copy, run praxity identity init '${projectDir}', then export again.`
					: `Export refusé : lesson-1.prax:5 répète un bloc qui a déjà un identifiant. Modifiez ou supprimez la copie en trop, lancez praxity identity init '${projectDir}', puis relancez l'export.`,
			);
			expect(exported.stderr).not.toContain("--rederive");
			expect(exported.stderr).not.toContain('block "Repeated."');
			expect(exported.stderr).not.toContain('bloc "Repeated."');
			expect(await loadIdentityStore(projectDir)).toEqual(before);
		},
	);
	describe.each(["en", "fr"])("duplicate settlement exports in %s", (locale) => {
		describe.each([false, true])("saved pending=%s", (savedPending) => {
			let originalId: string;
			const original = "# First\n\nRepeated.\n\nOther subject.\n";
			beforeEach(async () => {
				await writeFile(path.join(projectDir, "lesson-1.prax"), original);
				expect(
					(
						await runPraxityCli(["identity", "init", projectDir], {
							appVersion: "1.0.0",
							exportAssetsDir,
						})
					).exitCode,
				).toBe(0);
				const saved = (await loadIdentityStore(projectDir)).snapshots
					.flatMap((s) => Object.entries(s.nodes))
					.find(([, n]) => n.matchText === "Repeated.");
				if (!saved) throw new Error("Missing durable fixture block");
				originalId = saved[0];
				await writeFile(path.join(projectDir, "lesson-1.prax"), `${original}\nRepeated.\n`);
				if (savedPending) {
					await persistLegacyPendingFixture(projectDir);
					const beforeOpen = await readIdentityFixture(projectDir);
					const session = await createStudioProjectSession(projectDir);
					await session.close();
					expect(await readIdentityFixture(projectDir)).toEqual(beforeOpen);
					expect(
						(await loadIdentityStore(projectDir)).snapshots
							.flatMap((s) => Object.entries(s.nodes))
							.find(([id]) => id === originalId)?.[1].status,
					).toBe("pending");
				}
			});
			it.each(["removed", "reworded"])(
				"exports after the copy is %s and plain init settles",
				async (change) => {
					const runtime = { appVersion: "1.0.0", exportAssetsDir };
					for (const args of [
						["identity", "init", projectDir],
						[
							"export",
							projectDir,
							"--format",
							"html",
							"--output",
							path.join(exportAssetsDir, "refused.zip"),
						],
					]) {
						const refused = await runPraxityCli([...args, "--lang", locale], runtime);
						expect(refused.exitCode).toBe(1);
						expect(refused.stderr).toContain("lesson-1.prax:7");
					}
					await writeFile(
						path.join(projectDir, "lesson-1.prax"),
						change === "removed" ? original : `${original}\nA distinct copy.\n`,
					);
					const initialized = await runPraxityCli(
						["identity", "init", projectDir, "--lang", locale],
						runtime,
					);
					expect(initialized.exitCode, initialized.stderr).toBe(0);
					expect(
						(await loadIdentityStore(projectDir)).snapshots
							.flatMap((s) => Object.entries(s.nodes))
							.find(([id]) => id === originalId)?.[1].status,
					).toBe("active");
					const output = path.join(exportAssetsDir, "settled.zip");
					const exported = await runPraxityCli(
						["export", projectDir, "--format", "html", "--output", output, "--lang", locale],
						runtime,
					);
					expect(exported.exitCode, exported.stderr).toBe(0);
					expect((await stat(output)).size).toBeGreaterThan(0);
					const unchanged = await runPraxityCli(
						["identity", "init", projectDir, "--lang", locale],
						runtime,
					);
					expect(unchanged.exitCode).toBe(0);
					expect(JSON.parse(unchanged.stdout)).toEqual({ ok: true, changed: false });
				},
			);
		});
	});
	describe.each(["en", "fr"])("saved-copy move initialization in %s", (locale) => {
		describe.each(["page", "lesson"])("move to another %s", (destination) => {
			it.each([false, true])(
				"exports the move with only the rewrite retired, rewrite=%s",
				async (rewrite) => {
					const runtime = { appVersion: "1.0.0", exportAssetsDir };
					const init = (...flags: string[]) =>
						runPraxityCli(["identity", "init", projectDir, "--lang", locale, ...flags], runtime);
					const output = path.join(exportAssetsDir, "moved-copy.zip");
					const exportCourse = () =>
						runPraxityCli(
							["export", projectDir, "--format", "html", "--output", output, "--lang", locale],
							runtime,
						);
					const first = "# First\n\nRepeated.\n\nOld subject.\n\nRepeated.\n";
					const second = "# Second\n\nOther subject.\n";
					const firstFile = path.join(projectDir, "lesson-1.prax");
					const secondFile = path.join(projectDir, "lesson-2.prax");
					if (destination === "lesson") {
						await writeFile(
							path.join(projectDir, "course.yaml"),
							"title: Example\nlessons: [lesson-1.prax, lesson-2.prax]\n",
						);
						await writeFile(secondFile, second);
					}
					const baseline = destination === "page" ? `${first}\n${second}` : first;
					await writeFile(firstFile, baseline);
					expect((await init()).exitCode).toBe(0);
					const saved = await loadIdentityStore(projectDir);
					const original = Object.assign({}, ...saved.snapshots.map((s) => s.nodes));
					const donors = Object.keys(original)
						.filter((id) => original[id].kind === "block" && original[id].matchText === "Repeated.")
						.sort((a, b) => original[a].span.start - original[b].span.start);
					expect(donors).toHaveLength(2);
					const reduced = "# First\n\nRepeated.\n\nOld subject.\n";
					const moved = (
						destination === "page" ? `${reduced}\n${second}\nRepeated.\n` : reduced
					).replace("Old subject.", rewrite ? "Unrelated replacement." : "Old subject.");
					await writeFile(firstFile, moved);
					if (destination === "lesson") await writeFile(secondFile, `${second}\nRepeated.\n`);
					const rewrittenId = Object.keys(original).find(
						(id) => original[id].kind === "block" && original[id].matchText === "Old subject.",
					);
					expect(rewrittenId).toBeDefined();
					const beforeRefusal = rewrite ? await projectDiskSnapshot(projectDir) : undefined;
					const initialized = await init();
					if (rewrite) {
						for (const [command, result] of [
							["init", initialized],
							["export", await exportCourse()],
						] as const) {
							expect(result.exitCode).toBe(1);
							expect(
								JSON.parse(result.stdout).error.message.replace(
									/ (?:If the course has been published|Si le cours a déjà été publié),.*/u,
									"",
								),
							).toBe(
								locale === "en"
									? command === "init"
										? `Identity initialization refused: existing blocks could not be matched. Run praxity identity init '${projectDir}' --rederive --confirm-unpublished only if this course has never been published.`
										: `Export refused: course identity must be recorded or reviewed before export.\nExisting blocks could not be matched. Run praxity identity init '${projectDir}' --rederive --confirm-unpublished only if this course has never been published.\nlesson-1.prax:5: page "First", block "Unrelated replacement."`
									: command === "init"
										? `Initialisation des identités refusée : certains blocs existants n'ont pas pu être associés. Exécutez praxity identity init '${projectDir}' --rederive --confirm-unpublished uniquement si ce cours n'a jamais été publié.`
										: `Export refusé : les identités du cours doivent être enregistrées ou examinées avant l'export.\nCertains blocs existants n'ont pas pu être associés. Exécutez praxity identity init '${projectDir}' --rederive --confirm-unpublished uniquement si ce cours n'a jamais été publié.\nlesson-1.prax:5 : page "First", bloc "Unrelated replacement."`,
							);
						}
						expect(await loadIdentityStore(projectDir)).toEqual(saved);
						expect(await projectDiskSnapshot(projectDir)).toEqual(beforeRefusal);
						expect((await init("--rederive")).exitCode).toBe(1);
						expect(await projectDiskSnapshot(projectDir)).toEqual(beforeRefusal);
						const confirmed = await init("--rederive", "--confirm-unpublished");
						expect(confirmed.exitCode, confirmed.stderr).toBe(0);
						expect(
							JSON.parse(confirmed.stdout).retired.map((node: { id: string }) => node.id),
						).toEqual([rewrittenId]);
					} else {
						expect(initialized.exitCode, initialized.stderr).toBe(0);
					}
					expect(await readFile(firstFile, "utf8")).toBe(moved);
					if (destination === "lesson")
						expect(await readFile(secondFile, "utf8")).toBe(`${second}\nRepeated.\n`);
					const settled = await init();
					expect(settled.exitCode, settled.stderr).toBe(0);
					const stored = Object.assign(
						{},
						...(await loadIdentityStore(projectDir)).snapshots.map((s) => s.nodes),
					);
					for (const id of Object.keys(original))
						expect(stored[id].status).toBe(rewrite && id === rewrittenId ? "retired" : "active");
					const exported = await exportCourse();
					expect(exported.exitCode, exported.stderr).toBe(0);
					expect((await stat(output)).size).toBeGreaterThan(0);
					const unchanged = await init();
					expect(unchanged.exitCode).toBe(0);
					expect(JSON.parse(unchanged.stdout)).toEqual({ ok: true, changed: false });
				},
			);
		});
	});
	describe.each(["en", "fr"])("complete repair routes in %s", (locale) => {
		it.each([false, true])(
			"completes the unpublished alternative for a durable-copy drop, rewrite=%s",
			async (rewrite) => {
				const runtime = { appVersion: "1.0.0", exportAssetsDir };
				const init = (...flags: string[]) =>
					runPraxityCli(["identity", "init", projectDir, "--lang", locale, ...flags], runtime);
				const file = path.join(projectDir, "lesson-1.prax");
				await writeFile(file, "# First\n\nRepeated.\n\nOther subject.\n\nRepeated.\n");
				expect((await init()).exitCode).toBe(0);
				const prior = (await loadIdentityStore(projectDir)).snapshots.flatMap((s) =>
					Object.entries(s.nodes),
				);
				const copies = prior
					.filter(([, n]) => n.kind === "block" && n.matchText === "Repeated.")
					.sort((a, b) => a[1].span.start - b[1].span.start);
				expect(copies).toHaveLength(2);
				const rewritten = prior.find(
					([, n]) => n.kind === "block" && n.matchText === "Other subject.",
				);
				if (!rewritten) throw new Error("Missing durable rewrite block");
				const reduced = `# First\n\nRepeated.\n\n${rewrite ? "Unrelated replacement." : "Other subject."}\n`;
				await writeFile(file, reduced);
				expect((await init()).exitCode).toBe(1);
				expect((await init("--rederive")).exitCode).toBe(1);
				const confirmed = await init("--rederive", "--confirm-unpublished");
				expect(confirmed.exitCode, confirmed.stderr).toBe(0);
				const retired = [copies[0][0], ...(rewrite ? [rewritten[0]] : []), copies[1][0]];
				expect(JSON.parse(confirmed.stdout).retired.map((node: { id: string }) => node.id)).toEqual(
					retired,
				);
				const exported = await runPraxityCli(
					[
						"export",
						projectDir,
						"--format",
						"html",
						"--output",
						path.join(exportAssetsDir, "rederived-copy.zip"),
						"--lang",
						locale,
					],
					runtime,
				);
				expect(exported.exitCode, exported.stderr).toBe(0);
				const stored = Object.assign(
					{},
					...(await loadIdentityStore(projectDir)).snapshots.map((s) => s.nodes),
				);
				for (const [id, node] of prior)
					expect(stored[id].status).toBe(retired.includes(id) ? "retired" : node.status);
				const unchanged = await init();
				expect(unchanged.exitCode).toBe(0);
				expect(JSON.parse(unchanged.stdout)).toEqual({ ok: true, changed: false });
				expect(await readFile(file, "utf8")).toBe(reduced);
			},
		);
		it.each(["mixed unsaved", "mixed saved", "rule 4", "rule 4 with rewrite", "invalid source"])(
			"follows %s through init, export and unchanged init",
			async (route) => {
				const runtime = { appVersion: "1.0.0", exportAssetsDir };
				const init = (...flags: string[]) =>
					runPraxityCli(["identity", "init", projectDir, "--lang", locale, ...flags], runtime);
				const output = path.join(exportAssetsDir, "repaired.zip");
				const exportCourse = () =>
					runPraxityCli(
						["export", projectDir, "--format", "html", "--output", output, "--lang", locale],
						runtime,
					);
				const file = path.join(projectDir, "lesson-1.prax");
				const rule4 = route.startsWith("rule 4");
				const base = `# First\n\nRepeated.\n\nOther subject.\n${rule4 ? "\nRepeated.\n" : ""}`;
				await writeFile(file, base);
				expect((await init()).exitCode).toBe(0);
				const prior = (await loadIdentityStore(projectDir)).snapshots.flatMap((s) =>
					Object.entries(s.nodes),
				);
				const copies = prior
					.filter(([, n]) => n.kind === "block" && n.matchText === "Repeated.")
					.map(([id]) => id);
				expect(copies).toHaveLength(rule4 ? 2 : 1);
				const rewritten = prior.find(
					([, n]) => n.kind === "block" && n.matchText === "Other subject.",
				);
				if (!rewritten) throw new Error("Missing durable rewrite block");
				if (route === "mixed saved") {
					await writeFile(file, `${base}\nRepeated.\n`);
					const session = await createStudioProjectSession(projectDir);
					await session.close();
				}
				const rewrite = route.startsWith("mixed") || route === "rule 4 with rewrite";
				const repaired = rewrite ? base.replace("Other subject.", "Unrelated replacement.") : base;
				await writeFile(
					file,
					route === "invalid source"
						? `${base}\n::: note\nUnclosed content\n`
						: rule4
							? repaired.replace(/\nRepeated\.\n$/, "\n")
							: `${repaired}\nRepeated.\n`,
				);
				for (const result of [await init(), await exportCourse()]) {
					expect(result.exitCode).toBe(1);
					expect(result.stderr).toContain(
						route === "invalid source" ? "lesson-1.prax:7" : "praxity identity init",
					);
					if (route === "invalid source") expect(result.stderr).not.toContain("--rederive");
				}
				await writeFile(file, repaired);
				if (rewrite) {
					for (const result of [await init(), await exportCourse()]) {
						expect(result.exitCode).toBe(1);
						expect(result.stderr).toContain("--rederive --confirm-unpublished");
						expect(result.stderr).not.toContain(locale === "en" ? "repeats" : "répète");
					}
					const confirmed = await init("--rederive", "--confirm-unpublished");
					expect(confirmed.exitCode, confirmed.stderr).toBe(0);
					expect(JSON.parse(confirmed.stdout).retired.map((n: { id: string }) => n.id)).toEqual([
						rewritten[0],
					]);
				}
				const settled = await init();
				expect(settled.exitCode, settled.stderr).toBe(0);
				const exported = await exportCourse();
				expect(exported.exitCode, exported.stderr).toBe(0);
				expect((await stat(output)).size).toBeGreaterThan(0);
				const stored = Object.assign(
					{},
					...(await loadIdentityStore(projectDir)).snapshots.map((s) => s.nodes),
				);
				for (const id of copies) expect(stored[id].status).toBe("active");
				for (const [id, node] of prior) {
					expect(stored[id].status).toBe(rewrite && id === rewritten[0] ? "retired" : node.status);
				}
				expect(await readFile(file, "utf8")).toBe(repaired);
				const unchanged = await init();
				expect(unchanged.exitCode).toBe(0);
				expect(JSON.parse(unchanged.stdout)).toEqual({ ok: true, changed: false });
			},
		);
	});

	it.each(["en", "fr"])(
		"routes mixed short edits and additions to re-derivation in %s",
		async (locale) => {
			await writeFile(
				path.join(projectDir, "lesson-1.prax"),
				"# First\n\nAlpha paragraph about safety.\n\nBeta paragraph about tools.\n",
			);
			const runtime = { appVersion: "1.0.0", exportAssetsDir };
			expect((await runPraxityCli(["identity", "init", projectDir], runtime)).exitCode).toBe(0);
			await writeFile(
				path.join(projectDir, "lesson-1.prax"),
				"# First\n\nAlpha paragraph about safety rules.\n\nBrand new block.\n\nBeta paragraph about tools.\n",
			);
			const before = await loadIdentityStore(projectDir);
			const exported = await runPraxityCli(
				[
					"export",
					projectDir,
					"--format",
					"html",
					"--output",
					path.join(exportAssetsDir, "mixed.zip"),
					"--lang",
					locale,
				],
				runtime,
			);
			expect(exported.exitCode).toBe(1);
			expect(exported.stderr).toContain("--rederive --confirm-unpublished");
			expect(exported.stderr).not.toContain("Studio");
			expect(await loadIdentityStore(projectDir)).toEqual(before);
		},
	);

	it.each([
		["en", "block"],
		["fr", "block"],
		["en", "lesson"],
		["fr", "lesson"],
	])("explains retirement on deletion during export in %s, %s", async (locale, removed) => {
		await writeFile(
			path.join(projectDir, "lesson-1.prax"),
			"# First\n\nRemoved paragraph.\n\n## Surviving heading\n",
		);
		if (removed === "lesson") {
			await writeFile(path.join(projectDir, "lesson-2.prax"), "# Second\n\nSurviving lesson.\n");
			await writeFile(
				path.join(projectDir, "course.yaml"),
				"title: Example\nlessons: [lesson-1.prax, lesson-2.prax]\n",
			);
		}
		const runtime = { appVersion: "1.0.0", exportAssetsDir };
		expect((await runPraxityCli(["identity", "init", projectDir], runtime)).exitCode).toBe(0);
		await writeFile(path.join(projectDir, "lesson-1.prax"), "# First\n\n## Surviving heading\n");
		if (removed === "lesson") {
			await rm(path.join(projectDir, "lesson-1.prax"));
			await writeFile(
				path.join(projectDir, "course.yaml"),
				"title: Example\nlessons: [lesson-2.prax]\n",
			);
		}
		const before = await loadIdentityStore(projectDir);
		const exported = await runPraxityCli(
			[
				"export",
				projectDir,
				"--format",
				"html",
				"--output",
				path.join(exportAssetsDir, "deletion.zip"),
				"--lang",
				locale,
			],
			runtime,
		);
		expect(exported.exitCode).toBe(1);
		expect(exported.stderr).toContain(
			locale === "en"
				? "Removed blocks retire their IDs; learner records for them stop mapping"
				: "Les identifiants des blocs supprimés sont retirés",
		);
		expect(exported.stderr).toContain("--rederive --confirm-unpublished");
		expect(exported.stderr).not.toContain("Studio");
		expect(await loadIdentityStore(projectDir)).toEqual(before);
	});

	describe.each([
		[
			"en",
			"Re-deriving gives blocks new IDs. Learner records from any earlier published version will not map to the new blocks. Proceed with --confirm-unpublished only if this course has never been published.",
		],
		[
			"fr",
			"La redérivation attribue de nouveaux identifiants aux blocs. Les données des apprenants de toute version publiée auparavant ne correspondront plus aux nouveaux blocs. Utilisez --confirm-unpublished uniquement si ce cours n'a jamais été publié.",
		],
	])("rewritten unpublished course in %s", (locale, warning) => {
		let runtime: { appVersion: string; exportAssetsDir: string };
		let before: Awaited<ReturnType<typeof loadIdentityStore>>;
		let args: string[];
		beforeEach(async () => {
			await writeFile(path.join(projectDir, "lesson-1.prax"), "# First\n\nOriginal paragraph.\n");
			runtime = { appVersion: "1.0.0", exportAssetsDir };
			expect((await runPraxityCli(["identity", "init", projectDir], runtime)).exitCode).toBe(0);
			before = await loadIdentityStore(projectDir);
			await writeFile(
				path.join(projectDir, "lesson-1.prax"),
				"# First\n\nCompletely rewritten material.\n",
			);
			args = [
				"export",
				projectDir,
				"--format",
				"html",
				"--output",
				path.join(exportAssetsDir, "rewrite.zip"),
				"--lang",
				locale,
			];
		});
		it("refuses init and export with the course argument and no Studio route", async () => {
			const refused = await runPraxityCli(args, runtime);
			const plain = await runPraxityCli(
				["identity", "init", projectDir, "--lang", locale],
				runtime,
			);
			for (const result of [refused, plain]) {
				expect(result.exitCode).toBe(1);
				expect(result.stderr).toContain(
					`praxity identity init '${projectDir}' --rederive --confirm-unpublished`,
				);
				expect(result.stderr).not.toContain("Studio");
			}
			expect(await loadIdentityStore(projectDir)).toEqual(before);
		});
		it("requires the literal unpublished confirmation warning", async () => {
			const result = await runPraxityCli(
				["identity", "init", projectDir, "--rederive", "--lang", locale],
				runtime,
			);
			expect(result.exitCode).toBe(1);
			expect(result.stderr).toBe(`${warning}\n`);
			expect(await loadIdentityStore(projectDir)).toEqual(before);
		});
		it("lists retired and added identities, then exports the confirmed rewrite", async () => {
			const initialized = await runPraxityCli(
				["identity", "init", projectDir, "--rederive", "--confirm-unpublished", "--lang", locale],
				runtime,
			);
			expect(initialized.exitCode).toBe(0);
			expect(initialized.stderr).toContain(warning);
			const output = JSON.parse(initialized.stdout);
			expect(output.added).toEqual([
				{
					file: "lesson-1.prax",
					page: "First",
					line: 3,
					label: "Completely rewritten material.",
					id: expect.any(String),
				},
			]);
			expect(initialized.stderr).toContain("lesson-1.prax:3");
			expect(initialized.stderr).toContain('"First"');
			const oldIds = before.snapshots.flatMap((snapshot) => Object.keys(snapshot.nodes));
			expect(oldIds).not.toContain(output.added[0].id);
			expect((await runPraxityCli(args, runtime)).exitCode).toBe(0);

			expect(output.retired).toEqual([
				expect.objectContaining({
					file: "lesson-1.prax",
					page: "First",
					line: null,
					label: "Original paragraph.",
				}),
			]);
		});
		it("leaves a confirmed rerun unchanged", async () => {
			expect(
				(
					await runPraxityCli(
						[
							"identity",
							"init",
							projectDir,
							"--rederive",
							"--confirm-unpublished",
							"--lang",
							locale,
						],
						runtime,
					)
				).exitCode,
			).toBe(0);
			const after = await loadIdentityStore(projectDir);
			const again = await runPraxityCli(
				["identity", "init", projectDir, "--rederive", "--confirm-unpublished", "--lang", locale],
				runtime,
			);
			expect(JSON.parse(again.stdout)).toEqual({
				ok: true,
				changed: false,
				added: [],
				retired: [],
			});
			expect(again.stderr).toContain(
				locale === "fr"
					? "Aucun bloc ne re\u00e7oit un nouvel identifiant."
					: "No blocks receive new IDs.",
			);
			expect(await loadIdentityStore(projectDir)).toEqual(after);
		});
	});

	it.each([
		[
			"en",
			'Project recovery required. Reopen the course in Studio or run praxity recovery run "<project-dir>"',
		],
		[
			"fr",
			'Récupération du projet nécessaire. Rouvrez le cours dans Studio ou exécutez praxity recovery run "<project-dir>"',
		],
	])(
		"names a recovery route after an interrupted write in %s without changing the journal",
		async (locale, advice) => {
			const runtime = { appVersion: "1.0.0", exportAssetsDir };
			const source = "# Interrupted\n\nBody.\n";
			await rm(path.join(projectDir, "lesson-1.prax"));
			await writeFile(
				path.join(projectDir, "course.yaml"),
				"title: Example\nlessons: [lesson.prax]\n",
			);
			await writeFile(path.join(projectDir, "lesson.prax"), source);
			expect(
				(await runPraxityCli(["identity", "init", projectDir, "--lang", locale], runtime)).exitCode,
			).toBe(0);
			const originalIds = (await loadIdentityStore(projectDir)).snapshots.flatMap((s) =>
				Object.keys(s.nodes),
			);
			await writeFile(path.join(projectDir, "lesson.prax"), `${source}\nBody.\n`);
			await killJournalWriter(projectDir, "identity-first");
			const journal = path.join(projectDir, ".praxity-transaction.json");
			const before = await readFile(journal);
			const unconfirmed = await runPraxityCli(
				["identity", "init", projectDir, "--rederive", "--lang", locale],
				{ appVersion: "1.0.0", exportAssetsDir },
			);
			expect(unconfirmed.exitCode).toBe(1);
			expect(JSON.parse(unconfirmed.stdout).error.code).toBe("ERECOVERYREQUIRED");
			expect(unconfirmed.stderr).toContain(advice);
			expect(await readFile(journal)).toEqual(before);
			await expect(
				exportProject({
					projectDir,
					format: "html",
					exportAssetsDir,
					scope: "course",
					fallbackCompletionThreshold: 0.8,
					enforceAccessibility: false,
				}),
			).rejects.toMatchObject({ cause: { code: "ERECOVERYREQUIRED" } });
			expect(await readFile(journal)).toEqual(before);
			const result = await runPraxityCli(
				[
					"export",
					projectDir,
					"--format",
					"html",
					"--output",
					path.join(exportAssetsDir, "interrupted.zip"),
					"--lang",
					locale,
				],
				{ appVersion: "1.0.0", exportAssetsDir },
			);
			expect(result.exitCode).toBe(1);
			expect(JSON.parse(result.stdout).error.code).toBe("ERECOVERYREQUIRED");
			expect(JSON.parse(result.stdout).error.message).toContain(advice);
			expect(result.stderr).toContain(advice);
			expect(await readFile(journal)).toEqual(before);
			expect(
				(
					await runPraxityCli(["recovery", "run", projectDir], {
						appVersion: "1.0.0",
						exportAssetsDir,
					})
				).exitCode,
			).toBe(0);
			const pending = await runPraxityCli(
				["identity", "init", projectDir, "--lang", locale],
				runtime,
			);
			expect(pending.exitCode).toBe(1);
			expect(pending.stderr).toContain("lesson.prax:5");
			await writeFile(path.join(projectDir, "lesson.prax"), source);
			const initialized = await runPraxityCli(
				["identity", "init", projectDir, "--lang", locale],
				runtime,
			);
			expect(initialized.exitCode, initialized.stderr).toBe(0);
			const exported = await runPraxityCli(
				[
					"export",
					projectDir,
					"--format",
					"html",
					"--output",
					path.join(exportAssetsDir, "recovered.zip"),
					"--lang",
					locale,
				],
				runtime,
			);
			expect(exported.exitCode, exported.stderr).toBe(0);
			const stored = Object.assign(
				{},
				...(await loadIdentityStore(projectDir)).snapshots.map((s) => s.nodes),
			);
			for (const id of originalIds) expect(stored[id].status).toBe("active");
			const unchanged = await runPraxityCli(
				["identity", "init", projectDir, "--lang", locale],
				runtime,
			);
			expect(unchanged.exitCode).toBe(0);
			expect(JSON.parse(unchanged.stdout)).toEqual({ ok: true, changed: false });
		},
	);

	it.each(["en", "fr"] as const)("refuses flashing GIF export with %s advice", async (locale) => {
		await writeFile(
			path.join(projectDir, "lesson-1.prax"),
			"---\ntitle: Signal\n---\n# Signal\n\n![Signal](/assets/signal.gif)\n",
		);
		await writeFile(path.join(projectDir, "assets/signal.gif"), signalGif(5));
		await persistFixtureIdentity(projectDir);
		const result = await runPraxityCli(
			[
				"export",
				projectDir,
				"--format",
				"html",
				"--output",
				path.join(exportAssetsDir, "signal.zip"),
				"--lang",
				locale,
			],
			{ appVersion: "1.0.0", exportAssetsDir },
		);
		expect(result.exitCode).toBe(1);
		expect(JSON.parse(result.stdout)).toMatchObject({
			error: {
				code: "accessibility_blocked",
				message:
					locale === "fr"
						? "Des problèmes d’accessibilité empêchent l’exportation. Corrigez les problèmes signalés, puis réessayez."
						: "Accessibility issues blocked export. Fix the reported issues, then try again.",
				details: { issues: [expect.objectContaining({ rule: "gif-flash-threshold" })] },
			},
		});
		expect(result.stderr).toContain(locale === "fr" ? "Corrigez" : "Fix the reported issues");
		const issue = JSON.parse(result.stdout).error.details.issues[0];
		expect(issue.sourceLocation).toBe("/assets/signal.gif");
		expect(issue.message).toContain("/assets/signal.gif");
		expect(issue.message).toContain(
			locale === "fr"
				? "Remplacez-le ou ralentissez l\u2019animation"
				: "Replace it or slow the animation",
		);
		expect(JSON.parse(result.stdout).error.message).not.toContain("?");
		expect(issue.message).not.toContain("?");
	});

	it.each(["dialogue", "encoded-space", "encoded-unicode"])(
		"refuses flashing GIF export in %s references",
		async (kind) => {
			const name =
				kind === "encoded-space"
					? "my signal.gif"
					: kind === "encoded-unicode"
						? "caf\u00e9.gif"
						: "signal.gif";
			const reference = `/assets/${encodeURIComponent(name)}`;
			const source =
				kind === "dialogue"
					? `---\ntitle: Dialogue\ncast:\n  alex:\n    name: Alex\n    avatar: ${reference}\n---\n# Dialogue\n::: dialogue\n- alex: Hello\n:::\n`
					: `---\ntitle: Signal\n---\n# Signal\n\n![Signal](${reference})\n`;
			await writeFile(path.join(projectDir, "lesson-1.prax"), source);
			await writeFile(path.join(projectDir, "assets", name), signalGif(5));
			await expect(
				exportProject({
					manifestPolicy: "write",
					projectDir,
					format: "html",
					exportAssetsDir,
					scope: "course",
					fallbackCompletionThreshold: 1,
					enforceAccessibility: true,
				}),
			).rejects.toMatchObject({
				issues: [expect.objectContaining({ rule: "gif-flash-threshold" })],
			});
		},
	);

	it.each(["en", "fr"] as const)(
		"exports an oversized GIF with %s manual-review advice",
		async (locale) => {
			await writeFile(
				path.join(projectDir, "lesson-1.prax"),
				"---\ntitle: Recording\n---\n# Recording\n\n![Recording](/assets/recording.gif)\n",
			);
			await copyFile(
				"apps/cli/src/main/accessibility/__tests__/fixtures/gif-flash/oversized-canvas.gif",
				path.join(projectDir, "assets/recording.gif"),
			);
			await persistFixtureIdentity(projectDir);
			const result = await runPraxityCli(
				[
					"export",
					projectDir,
					"--format",
					"html",
					"--output",
					path.join(exportAssetsDir, "recording.zip"),
					"--lang",
					locale,
				],
				{ appVersion: "1.0.0", exportAssetsDir },
			);
			expect(result.exitCode, result.stderr).toBe(0);
			const diagnostic = JSON.parse(result.stdout).warnings.find(
				(warning: { code: string }) => warning.code === "gif-flash-unchecked",
			);
			expect(diagnostic).toMatchObject({ severity: "warning", file: "/assets/recording.gif" });
			expect(diagnostic.message).toContain(
				locale === "fr" ? "trop volumineux" : "too large to check for flashing",
			);
			expect(diagnostic.hint).toContain(locale === "fr" ? "vous-m\u00eame" : "yourself");
			expect(diagnostic.message + diagnostic.hint).not.toContain("?");
			const line = result.stderr.split("\n").find((line) => line.includes("/assets/recording.gif"));
			expect(line).toBeDefined();
			expect(line?.match(/\/assets\/recording\.gif/g)).toHaveLength(1);
			expect(line).not.toContain("..");
			if (locale === "fr") expect(line).toContain("pour qu\u2019on puisse v\u00e9rifier");
		},
	);

	it.each(["html", "scorm-1.2", "scorm-2004"] as const)(
		"refuses flashing GIFs before %s packaging",
		async (format) => {
			await writeFile(
				path.join(projectDir, "lesson-1.prax"),
				"---\ntitle: Signal\n---\n# Signal\n\n![Signal](/assets/signal.gif)\n",
			);
			await writeFile(path.join(projectDir, "assets/signal.gif"), signalGif(5));
			await expect(
				exportProject({
					manifestPolicy: "write",
					projectDir,
					format,
					exportAssetsDir,
					scope: "course",
					fallbackCompletionThreshold: 1,
					enforceAccessibility: true,
				}),
			).rejects.toMatchObject({
				name: "ExportAccessibilityError",
				issues: [expect.objectContaining({ rule: "gif-flash-threshold" })],
			});
		},
	);

	it("exports a slow GIF and corrected body and button colours", async () => {
		await writeFile(
			path.join(projectDir, "lesson-1.prax"),
			"---\ntitle: Signal\ndesign:\n  colorText: '#eeeeee'\n  colorAccent: '#eeeeee'\n  colorBackground: '#ffffff'\n  colorButtonText: '#eeeeee'\n  colorButtonBackground: '#ffffff'\n---\n# Signal\n\n![Signal](/assets/signal.gif)\n",
		);
		await writeFile(path.join(projectDir, "assets/signal.gif"), signalGif(60));
		const result = await exportProject({
			manifestPolicy: "write",
			projectDir,
			format: "html",
			exportAssetsDir,
			scope: "course",
			fallbackCompletionThreshold: 1,
			enforceAccessibility: true,
		});
		expect(result.criticalAccessibilityIssues).toEqual([]);
		expect(result.zip.byteLength).toBeGreaterThan(0);
		const zip = new AdmZip(result.zip);
		const css = zip
			.getEntries()
			.filter((entry) => entry.entryName.endsWith(".css"))
			.map((entry) => zip.readAsText(entry))
			.join("\n");
		const colour = (token: string): string => {
			const value = css.match(new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
			if (!value) throw new Error(`Missing published colour: ${token}`);
			return value;
		};
		expect(
			contrastRatio(colour("--praxity-color-text"), colour("--praxity-color-background")),
		).toBeGreaterThanOrEqual(12);
		expect(
			contrastRatio(
				colour("--praxity-color-button-text"),
				colour("--praxity-color-button-background"),
			),
		).toBeGreaterThanOrEqual(4.5);
	});

	it("exports decorative card images without an accessibility override", async () => {
		await writeFile(
			path.join(projectDir, "lesson-1.prax"),
			"# Untitled {hideTitle}\n\n::: cards Decorative cards {layout=grid}\n:: Safety\n![](/assets/safety.webp){decorative}\n\n::: back\n![](/assets/safety.webp){decorative}\n:::\n:::\n",
		);
		const result = await exportProject({
			manifestPolicy: "write" as const,
			projectDir,
			format: "html",
			exportAssetsDir,
			scope: "course",
			fallbackCompletionThreshold: 1,
			enforceAccessibility: true,
		});
		expect(result.criticalAccessibilityIssues).toEqual([]);
		const zip = new AdmZip(result.zip);
		const html = zip
			.getEntries()
			.filter((entry) => entry.entryName.endsWith(".html"))
			.map((entry) => zip.readAsText(entry))
			.join("\n");
		expect(html).toContain("praxity-card");
		expect(html.match(/<img[^>]*alt=""[^>]*role="presentation"/g)).toHaveLength(2);
	}, 20_000);

	const scoredChoice =
		"# Check {hideTitle}\n\n## Check\n\n::: choice Which exit is closest? {scored attempts=1}\n(x) North\n( ) South\n:::\n";
	const exportWithConfig = async (
		config: string,
		format: string,
		locale = "en",
		lesson = scoredChoice,
	) => {
		const runtime = { appVersion: "1.0.0", exportAssetsDir };
		await writeFile(path.join(projectDir, "lesson-1.prax"), lesson);
		await persistFixtureIdentity(projectDir);
		await writeFile(path.join(projectDir, "praxity.json"), config);
		const output = path.join(projectDir, `${format}.zip`);
		const execution = await runPraxityCli(
			["export", projectDir, "--format", format, "--output", output, "--lang", locale],
			runtime,
		);
		return { execution, output };
	};

	it.each([
		["html", undefined],
		["scorm-1.2", "<adlcp:masteryscore>80</adlcp:masteryscore>"],
		["scorm-2004", "<imsss:minNormalizedMeasure>0.8</imsss:minNormalizedMeasure>"],
	])("exports a pass mark that is the only saved setting to %s", async (format, mastery) => {
		const { execution, output } = await exportWithConfig(
			'{ "export": { "passingScore": 0.8 } }',
			format,
		);
		expect(execution.exitCode, execution.stderr).toBe(0);
		const zip = new AdmZip(output);
		const config = zip
			.getEntries()
			.filter((entry) => entry.entryName.endsWith(".html"))
			.map((entry) =>
				zip
					.readAsText(entry)
					.match(/<script id="praxity-host-config" type="application\/json">([\s\S]*?)<\/script>/),
			)
			.find((match) => match !== null);
		expect(JSON.parse(config?.[1] ?? "{}")).toMatchObject({
			passMark: 80,
			completionThreshold: 100,
		});
		if (mastery) expect(zip.readAsText("imsmanifest.xml")).toContain(mastery);
	});

	it.each([
		[
			"en",
			"praxity.json export.passingScore must be a fraction above 0 through 1, such as 0.8. Fix or remove it.",
		],
		[
			"fr",
			"Dans praxity.json, export.passingScore doit être une fraction supérieure à 0 et d’au plus 1, par exemple 0.8. Corrigez ou retirez cette valeur.",
		],
	])(
		"stops the export on an unusable praxity.json and writes nothing, in %s",
		async (locale, message) => {
			const { execution, output } = await exportWithConfig(
				'{ "export": { "passingScore": 80 } }',
				"scorm-2004",
				locale,
			);
			expect(execution.exitCode).toBe(1);
			expect(JSON.parse(execution.stdout)).toEqual({
				ok: false,
				error: { code: "project_invalid", message },
			});
			expect(execution.stderr).toContain(message);
			await expect(stat(output)).rejects.toMatchObject({ code: "ENOENT" });
		},
	);

	it.each([
		[
			"en",
			"praxity.json sets a pass mark in export.passingScore, but the course has no required question that is scored automatically. Add one marked as scored, or remove export.passingScore.",
		],
		[
			"fr",
			"praxity.json définit un seuil de réussite dans export.passingScore, mais le cours ne contient aucune question obligatoire notée automatiquement. Ajoutez une question notée, ou retirez export.passingScore.",
		],
	])("stops a pass mark without a scored question at export, in %s", async (locale, message) => {
		for (const format of ["html", "scorm-1.2", "scorm-2004"]) {
			const { execution, output } = await exportWithConfig(
				'{ "export": { "passingScore": 0.8 } }',
				format,
				locale,
				"# Draft {hideTitle}\n\n## Draft\n\nQuestions come later.\n",
			);
			expect(execution.exitCode).toBe(1);
			expect(JSON.parse(execution.stdout).error.message).toBe(message);
			await expect(stat(output)).rejects.toMatchObject({ code: "ENOENT" });
		}
	});

	it("warns about a pass mark Studio can't find and still exports", async () => {
		const { execution } = await exportWithConfig('{ "passingScore": 0.8 }', "scorm-2004");
		expect(execution.exitCode, execution.stderr).toBe(0);
		expect(JSON.parse(execution.stdout).warnings).toContainEqual({
			code: "praxity-json-unknown-field",
			severity: "warning",
			file: "praxity.json",
			message: `Studio doesn't know the field "passingScore", so it has no effect`,
			hint: "Use passingScore inside export instead.",
		});
		expect(execution.stderr).toContain(
			`praxity.json: Studio doesn't know the field "passingScore", so it has no effect. Use passingScore inside export instead.`,
		);
	});

	const exportCourse = async (format: string, locale = "en") => {
		const output = path.join(projectDir, `${format}.zip`);
		const execution = await runPraxityCli(
			["export", projectDir, "--format", format, "--output", output, "--lang", locale],
			{ appVersion: "1.0.0", exportAssetsDir },
		);
		return { execution, output, result: JSON.parse(execution.stdout) };
	};
	const listLessons = (...lessons: string[]) =>
		writeFile(
			path.join(projectDir, "course.yaml"),
			`title: Safety\nlocale: en\nlessons: ${JSON.stringify(lessons)}\n`,
		);

	describe("files a lesson uses are missing", () => {
		const missing: readonly (readonly [asset: string, source: string, start?: string])[] = [
			["assets/route map.png", "![Route](assets/route%20map.png)"],
			["assets/intro.mp4", "::: video /assets/intro.mp4\ntranscript: Words\n:::"],
			["assets/talk.mp3", "::: audio assets/talk.mp3\ntranscript: Words\n:::"],
			["assets/a&b.pdf", "Read [the pack](assets/a&b.pdf) first."],
			["files/policy.pdf", "Read [the policy](files/policy.pdf) first."],
			["../assets/safety.webp", "See [the poster](../assets/safety.webp)."],
			["assets/./safety.webp", "See [the poster](assets/./safety.webp)."],
			["assets//safety.webp", "See [the poster](assets//safety.webp)."],
			["assets/x/../safety.webp", "See [the poster](assets/x/../safety.webp)."],
			["assets/list.png", "- One\n\n  ![Listed](assets/list.png)", "- One"],
			["assets/button.zip", "::: button [Download](assets/button.zip)\n:::"],
			["assets/bookmark.docx", "::: bookmark [Form](assets/bookmark.docx)\n:::"],
			[
				"assets/diagram.png",
				"::: hotspot Find it\n![Diagram](assets/diagram.png)\n- Exit {x=50 y=50 correct}\n:::",
				"::: hotspot",
			],
			["assets/sheet.xlsx", "| Form |\n| --- |\n| [Sheet](assets/sheet.xlsx) |", "| Form |"],
			[
				"assets/pair.pdf",
				"::: match Which?\n- [One](assets/pair.pdf) -> Two\n- Three -> Four\n:::",
			],
			["assets/step.pdf", "::: order Which?\n1. [One](assets/step.pdf)\n2. Two\n:::"],
			[
				"assets/entry.pdf",
				"::: categorize Which?\n:: First\n- [One](assets/entry.pdf)\n:: Second\n- Two\n:::",
				":: First\n- [One]",
			],
			["assets/quote.pdf", "::: quote\n[Words](assets/quote.pdf)\nspeaker: Ada\n:::", "::: quote"],
			["assets/tab.png", "::: tabs\n:: First\n![In a tab](assets/tab.png)\n:: Second\nText\n:::"],
			["assets/card.png", "::: cards\n:: Card\n![On a card](assets/card.png)\n:::"],
			[
				"assets/feedback.png",
				"::: choice Which?\n(x) North\nfeedback:\n![Feedback](assets/feedback.png)\n( ) South\n:::",
			],
		];
		const heading = "---\ntitle: Safety\n---\n\n";
		const quiet =
			"![Kept](assets/safety.webp)\n\nSee [site](https://example.org/a.pdf), [mail](mailto:a@example.org), [page](#check), [another page](check.html) and [the pack](assets/my%20file.zip).\n\n![Dot](data:image/png;base64,iVBORw0KGgo=)\n";
		const hint =
			"Add the file to the assets folder, or correct its path in the lesson, as in assets/guide.pdf. Capital letters and accents must match.";
		const writeLessons = async (body: string) => {
			await writeFile(path.join(projectDir, "lesson-1.prax"), `${heading}# Start\n\nWelcome.\n`);
			await writeFile(path.join(projectDir, "02-media.prax"), body);
			await writeFile(path.join(projectDir, "assets/my file.zip"), "zip bytes");
			await writeFile(path.join(projectDir, "assets/unused.png"), "unused");
			await listLessons("lesson-1.prax", "02-media.prax");
			await persistFixtureIdentity(projectDir);
		};
		const lineOf = (source: string, text: string) =>
			source.slice(0, source.indexOf(text)).split("\n").length;

		it.each(["html", "scorm-2004"])(
			"names each one in a %s export that still succeeds",
			async (format) => {
				const body = `${heading}# Media\n\n${missing.map(([, source]) => source).join("\n\n")}\n\n${quiet}`;
				await writeLessons(body);
				const { execution, output, result } = await exportCourse(format);
				expect(execution.exitCode, execution.stdout).toBe(0);
				expect(result.accessibility).toEqual({ status: "passed" });
				const warnings = missing.map(([asset, source, start]) => {
					const reference = source.match(/(?:\.\.\/)?(?:assets|files)\/[^\s)]+/)?.[0] ?? "";
					const line = lineOf(body, start ?? reference);
					return {
						code: "asset-missing",
						severity: "warning",
						file: "02-media.prax",
						line,
						message: `The content starting on line ${line} uses ${asset}, but no file in the assets folder has that exact path`,
						hint,
					};
				});
				expect(result.warnings).toEqual(warnings);
				for (const { file, message } of warnings)
					expect(execution.stderr).toContain(`${file}: ${message}. ${hint}`);
				const entries = new AdmZip(output).getEntries().map(({ entryName }) => entryName);
				expect(entries.some((name) => name.endsWith("assets/my file.zip"))).toBe(true);
				expect(entries.some((name) => name.endsWith("assets/unused.png"))).toBe(false);
			},
		);

		it("says so in French, and once for a file used twice on a line", async () => {
			await writeLessons(
				`${heading}# Media\n\n[One](assets/a.pdf) and [two](./assets/a.pdf#page=2).\n`,
			);
			const { execution, result } = await exportCourse("scorm-1.2", "fr");
			expect(execution.exitCode, execution.stdout).toBe(0);
			expect(result.warnings).toEqual([
				{
					code: "asset-missing",
					severity: "warning",
					file: "02-media.prax",
					line: 7,
					message:
						"Le contenu qui commence à la ligne 7 utilise assets/a.pdf, mais aucun fichier du dossier assets n’a exactement ce chemin",
					hint: "Ajoutez le fichier au dossier assets, ou corrigez son chemin dans la leçon, comme dans assets/guide.pdf. Les majuscules et les accents doivent correspondre.",
				},
			]);
		});

		it("names a page style's missing corner image", async () => {
			await writeLessons(
				"---\ntitle: Safety\npageStyles:\n  leaf:\n    cornerImage: assets/leaf.png\n  plain:\n    cornerImage: none\n  unused:\n    cornerImage: assets/unused-style.png\n---\n\n# Media {style=leaf}\n\nText.\n\n# Plain {style=plain}\n\nText.\n",
			);
			const { result } = await exportCourse("html");
			expect(result.warnings.map(({ file, message }: AuthorWarning) => [file, message])).toEqual([
				["02-media.prax", expect.stringContaining("uses assets/leaf.png,")],
			]);
		});

		const code = '`<a href="assets/none.pdf">` and `<img src="assets/none.png">`';
		it.each([
			["a paragraph", `Write ${code} here.`],
			["a heading", `## ${code}`],
			["a list", `- ${code}`],
			["a table", `| Tag |\n| --- |\n| ${code} |`],
			["a note title", `::: note ${code}\nText\n:::`],
			["a tab", `::: tabs\n:: ${code}\n${code}\n:: Second\nText\n:::`],
			["a transcript", `::: video https://example.org/a.mp4\ntranscript: ${code}\n:::`],
			["an image description", `![${code}](assets/safety.webp)`],
			[
				"a question",
				`::: choice Which is ${code}?\n(x) ${code}\nfeedback: ${code}\n( ) \`<img src="assets/none.png">\`\n:::`,
			],
			["a code block", '```\n<p><a href="assets/none.pdf">Form</a></p>\n```'],
			["a code block in a list", '- One\n\n  ```html\n  <img src="assets/none.png">\n  ```'],
		])("doesn't take code in %s for a file the lesson uses", async (_place, body) => {
			await writeLessons(`${heading}# Media\n\n${body}\n`);
			const { execution, result } = await exportCourse("html");
			expect(execution.exitCode, execution.stdout).toBe(0);
			expect(result).not.toHaveProperty("warnings");
		});

		it("still finds a link next to code", async () => {
			await writeLessons(
				`${heading}# Media\n\n| Tag |\n| --- |\n| \`<img src="none.png">\` [form](assets/form.pdf) |\n`,
			);
			const { result } = await exportCourse("scorm-2004");
			expect(result.warnings.map(({ message }: AuthorWarning) => message)).toEqual([
				expect.stringContaining("uses assets/form.pdf,"),
			]);
		});

		it("prints nothing when every file is there", async () => {
			await writeLessons(`${heading}# Media\n\n${quiet}`);
			const { execution, result } = await exportCourse("html");
			expect(result).not.toHaveProperty("warnings");
			expect(execution.stderr).toBe("");
		});
	});

	describe("recordings no longer match the lesson", () => {
		const recordings = async (enabled: boolean) => {
			const file = path.join(projectDir, "lesson-1.prax");
			await writeFile(
				file,
				"---\ntitle: Start\n---\n\n# Start\n\nFirst.\n\nSecond.\n\nThird.\n\nFourth.\n",
			);
			await writeFile(
				path.join(projectDir, "02-quiet.prax"),
				"---\ntitle: Quiet\n---\n\n# Quiet\n\nFifth.\n",
			);
			await writeFile(path.join(projectDir, "assets/clip.mp3"), Buffer.from([0x49, 0x44, 0x33, 1]));
			await listLessons("lesson-1.prax", "02-quiet.prax");
			await narrationFixture(projectDir, "02-quiet.prax");
			const { items, read, update } = await narrationFixture(projectDir, "lesson-1.prax");
			const recorded = {
				First: { reviewedRevision: "0".repeat(64), audio: "assets/clip.mp3" },
				Second: { audio: "assets/clip.mp3" },
				Third: { audio: "assets/clip.mp3", current: true },
				Fourth: { reviewedRevision: "0".repeat(64) },
			};
			let sidecar: ReturnType<typeof update> | undefined;
			for (const [label, { current, ...patch }] of Object.entries<{
				audio?: string;
				reviewedRevision?: string;
				current?: boolean;
			}>(recorded)) {
				const segment = items.find((item) => item.segment.script.startsWith(label))?.segment;
				if (!segment) throw new Error(`Missing segment: ${label}`);
				sidecar = update(segment.target, {
					reviewedRevision: segment.revision,
					...patch,
					...(current
						? { audioFor: narrationRecordingInputs(segment.script, segment.settings, "en") }
						: {}),
				});
			}
			if (!sidecar) throw new Error("Missing narration");
			sidecar.lessons[read.lessonId].enabled = enabled;
			await writeFile(
				path.join(projectDir, "narration.yaml"),
				serializeNarrationSidecarV2(sidecar),
			);
		};

		it.each([
			{
				format: "html",
				locale: "en",
				message: "2 recordings may no longer match their text, and the export still uses them",
				hint: "Run praxity narration status on the course to list them. Make new recordings, or keep the old ones with praxity narration accept.",
			},
			{
				format: "scorm-2004",
				locale: "fr",
				message:
					"2 enregistrements ne correspondent peut-être plus à leur texte, et l’exportation les utilise quand même",
				hint: "Exécutez praxity narration status sur le cours pour en voir la liste. Faites de nouveaux enregistrements, ou conservez les anciens avec praxity narration accept.",
			},
		])(
			"counts them per lesson in a $format export and keeps them",
			async ({ format, locale, message, hint }) => {
				await recordings(true);
				const { execution, output, result } = await exportCourse(format, locale);
				expect(execution.exitCode, execution.stdout).toBe(0);
				expect(result.accessibility).toEqual({ status: "passed" });
				expect(result.warnings).toEqual([
					{ code: "narration-outdated", severity: "warning", file: "lesson-1.prax", message, hint },
				]);
				expect(execution.stderr).toContain(`lesson-1.prax: ${message}. ${hint}`);
				expect(
					new AdmZip(output)
						.getEntries()
						.some(({ entryName }) => entryName.endsWith("assets/clip.mp3")),
				).toBe(true);
			},
		);

		it("prints nothing when the lesson's narration is off", async () => {
			await recordings(false);
			const { execution, result } = await exportCourse("html");
			expect(execution.exitCode, execution.stdout).toBe(0);
			expect(result).not.toHaveProperty("warnings");
			expect(execution.stderr).toBe("");
		});
	});

	describe("a lesson listed in course.yaml has no matching file", () => {
		const accented = "02-s\u00e9curit\u00e9.prax";
		const decomposed = accented.normalize("NFD");
		const cases = [
			{
				name: "absent",
				listed: "03-quiz.prax",
				en: "course.yaml lists 03-quiz.prax, but the course folder has no file with that name. Add the file, or remove it from the lessons in course.yaml.",
				fr: "course.yaml mentionne 03-quiz.prax, mais le dossier du cours ne contient aucun fichier de ce nom. Ajoutez le fichier, ou retirez-le des leçons dans course.yaml.",
			},
			{
				name: "capital letters",
				listed: "03-quiz.prax",
				found: "03-Quiz.prax",
				en: "course.yaml lists 03-quiz.prax, but the file is 03-Quiz.prax. Change the entry in course.yaml to 03-Quiz.prax.",
				fr: "course.yaml mentionne 03-quiz.prax, mais le fichier est 03-Quiz.prax. Remplacez l’entrée dans course.yaml par 03-Quiz.prax.",
			},
			{
				name: "stored accents",
				listed: accented,
				found: decomposed,
				en: `course.yaml lists ${accented}, and the file ${decomposed} looks the same, but its accents are stored differently. Rename the file without accents, and use the same name in course.yaml.`,
				fr: `course.yaml mentionne ${accented}, et le fichier ${decomposed} semble identique, mais ses accents sont enregistrés autrement. Renommez le fichier sans accents, et utilisez le même nom dans course.yaml.`,
			},
			{
				name: "file in a folder",
				listed: "03-quiz.prax",
				found: "lessons/03-quiz.prax",
				en: "course.yaml lists 03-quiz.prax, but the file is lessons/03-quiz.prax. Lesson files belong next to course.yaml. Move the file there, and list it as 03-quiz.prax.",
				fr: "course.yaml mentionne 03-quiz.prax, mais le fichier est lessons/03-quiz.prax. Les leçons doivent se trouver à côté de course.yaml. Déplacez-y le fichier, et inscrivez 03-quiz.prax dans la liste.",
			},
			{
				name: "capital letters in .prax",
				listed: "03-quiz.prax",
				found: "03-quiz.PRAX",
				en: "course.yaml lists 03-quiz.prax, but the file is 03-quiz.PRAX. Lesson files must end in .prax, in small letters. Rename the file to 03-quiz.prax, keep it next to course.yaml, and list it as 03-quiz.prax.",
				fr: "course.yaml mentionne 03-quiz.prax, mais le fichier est 03-quiz.PRAX. Le nom d’une leçon doit se terminer par .prax, en minuscules. Renommez le fichier en 03-quiz.prax, gardez-le à côté de course.yaml, et inscrivez 03-quiz.prax dans la liste.",
			},
			{
				name: "entry with a folder",
				listed: "lessons/03-quiz.prax",
				found: "03-quiz.prax",
				en: "course.yaml lists lessons/03-quiz.prax, but the file is 03-quiz.prax. Change the entry in course.yaml to 03-quiz.prax.",
				fr: "course.yaml mentionne lessons/03-quiz.prax, mais le fichier est 03-quiz.prax. Remplacez l’entrée dans course.yaml par 03-quiz.prax.",
			},
		];

		it.each(
			cases.flatMap((entry) => [
				{ ...entry, format: "html", locale: "en", message: entry.en },
				{ ...entry, format: "scorm-2004", locale: "fr", message: entry.fr },
			]),
		)(
			"stops the $format export: $name, in $locale",
			async ({ listed, found, format, locale, message }) => {
				await persistFixtureIdentity(projectDir);
				if (found) {
					await mkdir(path.dirname(path.join(projectDir, found)), { recursive: true });
					await writeFile(path.join(projectDir, found), "# Quiz\n\nQuiz body.\n");
				}
				await listLessons("lesson-1.prax", listed);
				const { execution, output, result } = await exportCourse(format, locale);
				expect(execution.exitCode).toBe(1);
				expect(result).toEqual({ ok: false, error: { code: "project_invalid", message } });
				expect(execution.stderr).toContain(message);
				await expect(stat(output)).rejects.toMatchObject({ code: "ENOENT" });
			},
		);

		it.skipIf(process.platform === "win32")("names a lesson that is a symbolic link", async () => {
			await mkdir(path.join(projectDir, "drafts"));
			await writeFile(path.join(projectDir, "drafts/quiz.txt"), "# Quiz\n\nQuiz body.\n");
			await symlink("drafts/quiz.txt", path.join(projectDir, "03-quiz.prax"));
			await listLessons("lesson-1.prax", "03-quiz.prax");
			const { result } = await exportCourse("html");
			expect(result.error.message).toBe(
				"course.yaml lists 03-quiz.prax, but that is a symbolic link. Replace the link with the lesson file itself.",
			);
		});

		it.each([
			["identity", "init", "<course>"],
			["narration", "status", "<course>"],
			["inspect", "<course>", "--blocks"],
			["comments", "list", "<course>"],
		])("leaves %s %s working", async (...args) => {
			await persistFixtureIdentity(projectDir);
			await listLessons("lesson-1.prax", "03-quiz.prax");
			const execution = await runPraxityCli(
				args.map((arg) => (arg === "<course>" ? projectDir : arg)),
				{ appVersion: "1.0.0", exportAssetsDir },
			);
			expect(execution.exitCode, execution.stdout + execution.stderr).toBe(0);
		});

		it("names every missing lesson, including one with saved identity", async () => {
			await writeFile(path.join(projectDir, "02-second.prax"), "# Second\n\nSecond body.\n");
			await listLessons("lesson-1.prax", "02-second.prax", "03-third.prax");
			await persistFixtureIdentity(projectDir);
			await rm(path.join(projectDir, "02-second.prax"));
			const { result } = await exportCourse("scorm-1.2");
			expect(result.error.message.split("\n")).toEqual([
				expect.stringContaining("course.yaml lists 02-second.prax,"),
				expect.stringContaining("course.yaml lists 03-third.prax,"),
			]);
		});

		it.each([
			["export", "--format", "html", "--output", "out.zip"],
			["export", "--format", "scorm-2004", "--output", "out.zip"],
			["inspect", "--schema", "0"],
			["inspect", "--schema", "1"],
			["inspect", "--design", "--json"],
		])("ignores another course in a subfolder: %s %s %s", async (command, ...options) => {
			const message =
				"course.yaml lists 03-quiz.prax, but the course folder has no file with that name";
			await mkdir(path.join(projectDir, "old"));
			await writeFile(path.join(projectDir, "old/course.yaml"), "title: Old\n");
			await writeFile(path.join(projectDir, "old/03-quiz.prax"), "# Quiz\n\nQuiz body.\n");
			await persistFixtureIdentity(projectDir);
			await listLessons("lesson-1.prax", "03-quiz.prax");
			const execution = await runPraxityCli(
				[
					command,
					projectDir,
					...options.map((option) =>
						option === "out.zip" ? path.join(projectDir, option) : option,
					),
				],
				{ appVersion: "1.0.0", exportAssetsDir },
			);
			expect(execution.exitCode, execution.stdout).toBe(command === "export" ? 1 : 0);
			const result = JSON.parse(execution.stdout);
			expect(result.error?.message ?? result.warnings[0].message).toContain(message);
		});

		it("refuses to start Studio, then names a lesson that goes missing while it runs", async () => {
			const message =
				"course.yaml lists 02-second.prax, but the course folder has no file with that name. Add the file, or remove it from the lessons in course.yaml.";
			await mkdir(path.join(projectDir, "old"));
			await writeFile(path.join(projectDir, "old/course.yaml"), "title: Old\n");
			await listLessons("lesson-1.prax", "02-second.prax");
			const start = () => startStudioServer({ projectDir, exportAssetsDir, locale: "en" });
			await expect(start()).rejects.toThrow(message);
			await writeFile(path.join(projectDir, "02-second.prax"), "# Second\n\nSecond body.\n");
			const server = await start();
			try {
				expect((await fetch(`${server.origin}/launch?canvas=read`)).status).toBe(200);
				await rm(path.join(projectDir, "02-second.prax"));
				const refused = await fetch(`${server.origin}/launch?canvas=read`);
				expect(refused.status).toBe(422);
				expect(await refused.json()).toEqual({
					ok: false,
					error: { code: "project_invalid", message },
				});
				await writeFile(path.join(projectDir, "02-second.prax"), "# Second\n\nSecond body.\n");
				expect((await fetch(`${server.origin}/launch?canvas=read`)).status).toBe(200);
			} finally {
				await server.close();
			}
		});

		it.each([
			["--schema", "0"],
			["--schema", "1"],
			["--design", "--json"],
		])("still inspects the course with %s %s and warns", async (...options) => {
			const message = "course.yaml lists 03-quiz.prax, but the file is 03-Quiz.prax";
			const hint = "Change the entry in course.yaml to 03-Quiz.prax.";
			await writeFile(path.join(projectDir, "03-Quiz.prax"), "# Quiz\n\nQuiz body.\n");
			await listLessons("lesson-1.prax", "03-quiz.prax");
			const execution = await runPraxityCli(["inspect", projectDir, ...options], {
				appVersion: "1.0.0",
				exportAssetsDir,
			});
			expect(execution.exitCode, execution.stdout).toBe(0);
			expect(JSON.parse(execution.stdout).warnings).toContainEqual({
				code: "lesson-missing",
				severity: "warning",
				file: "course.yaml",
				message,
				hint,
			});
			if (options[0] === "--schema")
				expect(execution.stderr).toContain(`course.yaml: ${message}. ${hint}`);
		});
	});

	it("previews a pass mark before the first question, then names a field that becomes unusable", async () => {
		await writeFile(
			path.join(projectDir, "lesson-1.prax"),
			"# Draft {hideTitle}\n\n## Draft\n\nQuestions come later.\n",
		);
		await writeFile(path.join(projectDir, "praxity.json"), '{ "export": { "passingScore": 0.8 } }');
		const server = await startStudioServer({
			projectDir,
			exportAssetsDir,
			locale: "fr",
		});
		try {
			const page = await fetch(`${server.origin}/launch?canvas=read`);
			expect(page.status).toBe(200);
			expect(await page.text()).toContain("Questions come later.");
			await writeFile(
				path.join(projectDir, "praxity.json"),
				'{ "export": { "passingScore": 80 } }',
			);
			const refused = await fetch(`${server.origin}/launch?canvas=read`);
			expect(refused.status).toBe(422);
			expect(await refused.json()).toEqual({
				ok: false,
				error: {
					code: "project_invalid",
					message:
						"Dans praxity.json, export.passingScore doit être une fraction supérieure à 0 et d’au plus 1, par exemple 0.8. Corrigez ou retirez cette valeur.",
				},
			});
		} finally {
			await server.close();
		}
	});

	it("SCORM 1.2: produces a valid package with required files", async () => {
		const exportInput = await buildExportInputFromProject({
			manifestPolicy: "write" as const,
			projectDir,
			completionThreshold: 0.8,
			viewerVersionPath: path.join(exportAssetsDir, "viewer.version.json"),
			lessonFilename: "lesson-1.prax",
		});

		const result = await buildScormPackage(exportInput, {
			mode: "desktop",
			format: "scorm12",
			prebuiltAssetsDir: exportAssetsDir,
			projectDir,
		});

		expect(result.pageCount).toBeGreaterThanOrEqual(1);

		const zip = new AdmZip(result.zip);
		const entries = zip.getEntries().map((entry) => entry.entryName);
		expect(entries).toContain("imsmanifest.xml");
		expect(zip.readAsText("PRAXITY-COURSE-RUNTIME-LICENSE.txt")).toBe(
			await fixtureCourseRuntimeLicense(),
		);
		expect(entries).not.toContain("viewer.css");
		expect(entries.some((entry) => /^styles\.[a-f0-9]{12}\.css$/.test(entry))).toBe(true);
		expect(entries).toContain(SHELL_FILENAME);
		expect(entries).toContain(RESUME_FILENAME);
		expect(entries).toContain(HOST_FILENAMES.scorm12);
		expect(entries).not.toContain(HOST_FILENAMES.scorm2004);
		expect(entries).not.toContain(HOST_FILENAMES.xapi);
		expect(entries).not.toContain("scorm-runtime.js");
		expect(entries).toContain("adlcp_rootv1p2.xsd");
		expect(entries.some((entry) => entry === "viewer.js" || /^viewer\..*\.js$/.test(entry))).toBe(
			false,
		);
		expect(entries).toContain("assets/safety.webp");

		const manifest = zip.readAsText("imsmanifest.xml");
		expect(manifest).toContain("1.2");
		expect(manifest).toContain("Workplace Safety 101");
		expect(manifest).toContain('adlcp:scormtype="sco"');
	}, 20_000);

	it("exports authored content in a SCORM 2004 4th Edition package", async () => {
		const result = await exportProject({
			manifestPolicy: "write" as const,
			projectDir,
			format: "scorm-2004",
			scorm2004Edition: "4th",
			exportAssetsDir,
			scope: "lesson",
			lessonFilename: "lesson-1.prax",
			fallbackCompletionThreshold: 1,
			enforceAccessibility: true,
		});

		const zip = new AdmZip(result.zip);
		const entries = zip.getEntries().map((entry) => entry.entryName);
		expect(entries).toContain("adlcp_v1p3.xsd");
		expect(entries).toContain(HOST_FILENAMES.scorm2004);
		expect(entries).not.toContain(HOST_FILENAMES.scorm12);
		expect(entries).not.toContain(HOST_FILENAMES.xapi);
		expect(entries).not.toContain("scorm-runtime.js");
		const manifest = zip.readAsText("imsmanifest.xml");
		expect(manifest).toContain("2004 4th Edition");
		expect(manifest).toContain("imscp_v1p1");
		expect(manifest).toContain('adlcp:scormType="sco"');
		expect(
			zip
				.getEntries()
				.filter((entry) => entry.entryName.endsWith(".html"))
				.some((entry) => zip.readAsText(entry).includes("Welcome to workplace safety training.")),
		).toBe(true);
	}, 20_000);

	it("packages a cast avatar in static dialogue HTML", async () => {
		await writeFile(
			path.join(projectDir, "course.yaml"),
			"title: Dialogue\nlocale: en\ncast:\n  roger:\n    name: Roger\n    avatar: assets/roger.png\nlessons:\n  - lesson-1.prax\n",
		);
		await writeFile(
			path.join(projectDir, "lesson-1.prax"),
			"---\n{ cast: { roger: {} } }\n---\n\n# Untitled {hideTitle}\n\n::: dialogue\n- roger: Hi\n:::\n",
		);
		await copyFile(
			new URL(
				"../../../../../packages/export-pipeline/src/__tests__/fixtures/opaque-wide.png",
				import.meta.url,
			),
			path.join(projectDir, "assets", "roger.png"),
		);
		const result = await exportProject({
			manifestPolicy: "write" as const,
			projectDir,
			format: "html",
			exportAssetsDir,
			scope: "lesson",
			lessonFilename: "lesson-1.prax",
			fallbackCompletionThreshold: 1,
			enforceAccessibility: true,
		});
		const zip = new AdmZip(result.zip);
		const avatar = zip.getEntries().find((entry) => entry.entryName.endsWith("assets/roger.png"));
		expect(avatar).toBeTruthy();
		const page = zip
			.getEntries()
			.find(
				(entry) =>
					entry.entryName.endsWith(".html") && zip.readAsText(entry).includes("praxity-dialogue"),
			);
		expect(page).toBeTruthy();
		if (!page) throw new Error("Missing dialogue page");
		const html = zip.readAsText(page);
		expect(html).toContain("<bdi>Roger</bdi>");
		expect(html).toContain(
			`<img class="praxity-dialogue-avatar" src="${avatar?.entryName}" alt="" role="presentation" />`,
		);
	}, 15_000);

	it("exports a local avatar: none override without an image asset", async () => {
		await writeFile(
			path.join(projectDir, "course.yaml"),
			"title: Dialogue\nlocale: en\ncast:\n  roger:\n    name: Roger\n    avatar: assets/roger.png\nlessons:\n  - lesson-1.prax\n",
		);
		await writeFile(
			path.join(projectDir, "lesson-1.prax"),
			"---\n{ cast: { roger: { avatar: none } } }\n---\n\n# Untitled {hideTitle}\n\n::: dialogue\n- roger: Hi\n:::\n",
		);
		await copyFile(
			new URL(
				"../../../../../packages/export-pipeline/src/__tests__/fixtures/opaque-wide.png",
				import.meta.url,
			),
			path.join(projectDir, "assets", "roger.png"),
		);
		const result = await exportProject({
			manifestPolicy: "write" as const,
			projectDir,
			format: "html",
			exportAssetsDir,
			scope: "lesson",
			lessonFilename: "lesson-1.prax",
			fallbackCompletionThreshold: 1,
			enforceAccessibility: true,
		});
		const zip = new AdmZip(result.zip);
		const entries = zip.getEntries();
		expect(entries.some((entry) => entry.entryName.endsWith("assets/none"))).toBe(false);
		expect(entries.some((entry) => entry.entryName.endsWith("assets/roger.png"))).toBe(false);
		const page = entries.find(
			(entry) =>
				entry.entryName.endsWith(".html") && zip.readAsText(entry).includes("praxity-dialogue"),
		);
		expect(page).toBeTruthy();
		if (!page) throw new Error("Missing dialogue page");
		const html = zip.readAsText(page);
		expect(html).toContain("<bdi>Roger</bdi>");
		expect(html).not.toMatch(/<img\b/u);
	}, 15_000);

	it("HTML: produces a zip without SCORM manifest/runtime", async () => {
		const exportInput = await buildExportInputFromProject({
			manifestPolicy: "write" as const,
			projectDir,
			completionThreshold: 0.8,
			viewerVersionPath: path.join(exportAssetsDir, "viewer.version.json"),
			lessonFilename: "lesson-1.prax",
		});

		const result = await buildScormPackage(exportInput, {
			mode: "desktop",
			format: "html",
			prebuiltAssetsDir: exportAssetsDir,
			projectDir,
		});

		const zip = new AdmZip(result.zip);
		const entries = zip.getEntries().map((entry) => entry.entryName);
		expect(entries).not.toContain("imsmanifest.xml");
		expect(entries).not.toContain("scorm-runtime.js");
		expect(entries).not.toContain(HOST_FILENAMES.scorm12);
		expect(entries).not.toContain(HOST_FILENAMES.scorm2004);
		expect(entries).not.toContain(HOST_FILENAMES.xapi);
		expect(entries).not.toContain("viewer.css");
		expect(entries.some((entry) => /^styles\.[a-f0-9]{12}\.css$/.test(entry))).toBe(true);
		expect(entries).toContain("assets/safety.webp");
	}, 20_000);

	it("handles missing assets directory gracefully", async () => {
		await rm(path.join(projectDir, "assets"), { recursive: true, force: true });

		const exportInput = await buildExportInputFromProject({
			manifestPolicy: "write" as const,
			projectDir,
			completionThreshold: 0.8,
			viewerVersionPath: path.join(exportAssetsDir, "viewer.version.json"),
			lessonFilename: "lesson-1.prax",
		});

		const result = await buildScormPackage(exportInput, {
			mode: "desktop",
			format: "scorm12",
			prebuiltAssetsDir: exportAssetsDir,
			projectDir,
		});

		expect(result.zip.length).toBeGreaterThan(0);
	}, 20_000);
});
