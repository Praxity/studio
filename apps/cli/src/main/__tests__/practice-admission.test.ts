import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { PracticeAdmissionError } from "@praxity/export-pipeline";
import { build } from "esbuild";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import { runPraxityCli } from "../cli";
import { CoursePreviewService } from "../course-preview-service";
import { exportProject } from "../export/export-project";
import { resolveLessonSources } from "../lesson-source";
import { OperationService } from "../operations/operation-service";
import { canvasPracticeRefusalText } from "../studio/preview-diagnostics";
import { createStudioProjectSession, type StudioSessionError } from "../studio/project-session";

const mocks = vi.hoisted(() => ({
	watcher: undefined as import("node:events").EventEmitter | undefined,
	createCourseContext: vi.fn(),
	compileCourse: vi.fn(),
	deployCourse: vi.fn(),
	host: vi.fn(),
}));
vi.mock("chokidar", async () => {
	const { EventEmitter } = await import("node:events");
	return {
		watch: () => {
			const watcher = Object.assign(new EventEmitter(), { close: async () => {} });
			mocks.watcher = watcher;
			queueMicrotask(() => watcher.emit("ready"));
			return watcher;
		},
	};
});
vi.mock("@praxity/export-pipeline/bundle-viewer", async (original) => ({
	...(await original<typeof import("@praxity/export-pipeline/bundle-viewer")>()),
	assertViewerAssetsReady: vi.fn(),
}));
vi.mock("@praxity/export-pipeline", async (original) => {
	const actual = await original<typeof import("@praxity/export-pipeline")>();
	return {
		...actual,
		createCourseContext: (...args: Parameters<typeof actual.createCourseContext>) =>
			mocks.createCourseContext(...args) ?? actual.createCourseContext(...args),
		compileCourse: mocks.compileCourse,
		deployCourse: mocks.deployCourse,
	};
});

const roots: string[] = [];
let cliRoot: string;
let cliEntry: string;
beforeAll(async () => {
	cliRoot = await mkdtemp(path.join(tmpdir(), "practice-admission-cli-"));
	cliEntry = path.join(cliRoot, "build-course-html.mjs");
	const script = new URL(
		"../../../../../packages/export-pipeline/scripts/build-course-html.ts",
		import.meta.url,
	);
	const runtimeRequire = createRequire(
		new URL("../../../../../packages/shared-blocks/package.json", import.meta.url),
	);
	await build({
		entryPoints: [fileURLToPath(script)],
		outfile: cliEntry,
		bundle: true,
		platform: "node",
		format: "esm",
		target: "node24",
		banner: {
			js: `import { createRequire as createBundleRequire } from "node:module"; const require = createBundleRequire(${JSON.stringify(script.href)});`,
		},
		plugins: [
			{
				name: "html-publication-adapter",
				setup(builder) {
					builder.onResolve({ filter: /^\.\.\/src\/build\.ts$/ }, () => ({
						path: "html-publication-adapter",
						namespace: "html-publication-adapter",
					}));
					builder.onLoad({ filter: /.*/, namespace: "html-publication-adapter" }, () => ({
						contents: `import AdmZip from "adm-zip";
							export async function buildScormPackage(course) {
								const zip = new AdmZip();
								zip.addFile("index.html", Buffer.from(JSON.stringify(course.blocks)));
								return { zip: zip.toBuffer(), pageCount: 1 };
							}`,
						resolveDir: path.dirname(fileURLToPath(script)),
					}));
				},
			},
			{
				name: "external-dom-runtime",
				setup(builder) {
					builder.onResolve({ filter: /^(isomorphic-dompurify|jsdom)$/ }, (args) => ({
						path: pathToFileURL(runtimeRequire.resolve(args.path)).href,
						external: true,
					}));
				},
			},
		],
	});
});
afterAll(async () => {
	if (cliRoot) await rm(cliRoot, { recursive: true, force: true });
});
const sessions: Awaited<ReturnType<typeof createStudioProjectSession>>[] = [];
const publicSource =
	"---\ntitle: Admission\nvariables:\n  picked: false\n---\n# Public\n::: text {name=publicText}\nPublic\n:::\n";
const choice =
	"::: choice HIDDEN QUESTION {private name=priv}\n(x) HIDDEN ANSWER\n( ) Other\n:::\n";
function fixtureSource(line: 21 | 22) {
	const lines = `${publicSource}${choice}`.trimEnd().split("\n");
	while (lines.length < 19) lines.push("");
	return `${lines.join("\n")}\n::: rule\nif: ${line === 21 ? "@priv.isCompleted" : "picked"} is true\nthen: ${line === 22 ? "require @priv" : "set picked = true"}\n:::\n`;
}
async function fixture(source = publicSource) {
	const root = await mkdtemp(
		path.join(process.env.PRAXITY_TEST_ARTIFACTS ?? tmpdir(), "practice-admission-"),
	);
	roots.push(root);
	await writeFile(path.join(root, "lesson.prax"), source);
	await persistFixtureIdentity(root);
	return root;
}
const options = (projectDir: string) => ({
	manifestPolicy: "write" as const,
	projectDir,
	exportAssetsDir: path.join(projectDir, "export-assets"),
	scope: "course" as const,
	fallbackCompletionThreshold: 0.8,
	enforceAccessibility: false,
	inheritWorkspaceSettings: false,
});
function preview(projectDir: string) {
	return new CoursePreviewService({
		getProjectDir: () => projectDir,
		getExportAssetsDir: () => path.join(projectDir, "export-assets"),
		getWorkspacePath: () => null,
		getFallbackCompletionThreshold: () => 0.8,
		hostCourseArtifact: mocks.host,
		inheritWorkspaceSettings: false,
	});
}
const diagnostic = (line: number) => ({
	code: "practice-no-tracking",
	file: "lesson.prax",
	line,
	column: 1,
	messageRef: { key: "grammar.v4.practice-no-tracking", args: { line, column: 1 } },
	span: { start: expect.any(Number), end: expect.any(Number) },
});

const attemptsSource = (attempts: string) =>
	`# Page\n\n::: choice Pick one {attempts=${attempts}}\n(x) Yes\n( ) No\n:::\n`;
const attemptsDiagnostic = {
	code: "choice-invalid-attempts",
	message:
		'Set "attempts" to a whole number without quotes: 0 for no limit, or the number of tries allowed.',
	file: "lesson.prax",
	line: 3,
	column: 22,
	span: { start: 29, end: 41 },
	messageRef: {
		key: "grammar.v4.choice-invalid-attempts",
		args: { blockId: expect.any(String), line: 3, column: 22 },
	},
};

async function prepareExportAdapter(root: string) {
	await mkdir(path.join(root, "export-assets"), { recursive: true });
	await writeFile(path.join(root, "export-assets", "viewer.version.json"), '{"version":"test"}');
	mocks.compileCourse.mockResolvedValue({
		manifest: { courseId: "test", revision: "r", pages: [{ id: "page", slug: "page" }] },
		missingAssets: [],
		hiddenPassMarkQuestions: [],
		dispose: async () => {},
	});
	mocks.host.mockResolvedValue({ entryUrl: "http://localhost/course", release: async () => {} });
	mocks.deployCourse.mockResolvedValue({
		zip: Buffer.from("published"),
		pageCount: 1,
		entryHtml: "index.html",
		directory: root,
		manifest: { revision: "r" },
	});
}

async function expectCanvasBuild(
	session: Awaited<ReturnType<typeof createStudioProjectSession>>,
	attempts: string,
) {
	const built = session.invoke("canvasPreviewBuild", {});
	if (attempts === "2") {
		await built;
		expect(mocks.compileCourse).toHaveBeenCalled();
	} else {
		await expect(built).rejects.toMatchObject({
			code: "choice-invalid-attempts",
			diagnostics: [expect.objectContaining(attemptsDiagnostic)],
		});
		expect(mocks.compileCourse).not.toHaveBeenCalled();
	}
}

it.each(["2.5", "'2'", "2"])(
	"startup opens choice attempts=%s and the canvas refuses only invalid input",
	async (attempts) => {
		const root = await fixture();
		await writeFile(path.join(root, "lesson.prax"), attemptsSource(attempts));
		await prepareExportAdapter(root);
		const session = await createStudioProjectSession(root, preview(root));
		sessions.push(session);
		await expectCanvasBuild(session, attempts);
	},
);

it.each(["2.5", "'2'", "2"])(
	"outside choice attempts=%s reaches the next canvas build and a repair recovers it",
	async (attempts) => {
		const root = await fixture(attemptsSource("0"));
		await prepareExportAdapter(root);
		const session = await createStudioProjectSession(root, preview(root));
		sessions.push(session);
		await session.invoke("canvasPreviewBuild", {});
		mocks.compileCourse.mockClear();
		await writeFile(path.join(root, "lesson.prax"), attemptsSource(attempts));
		mocks.watcher?.emit("all", "change", path.join(root, "lesson.prax"));
		await expectCanvasBuild(session, attempts);
		if (attempts === "2") return;
		await writeFile(path.join(root, "lesson.prax"), attemptsSource("2"));
		mocks.watcher?.emit("all", "change", path.join(root, "lesson.prax"));
		await expectCanvasBuild(session, "2");
	},
);

it.each(["2.5", "'2'", "2"])(
	"export choice attempts=%s refuses before output or publishes the control",
	async (attempts) => {
		const root = await fixture(attemptsSource("2"));
		await writeFile(path.join(root, "lesson.prax"), attemptsSource(attempts));
		await prepareExportAdapter(root);
		if (attempts === "2") {
			expect((await exportProject({ ...options(root), format: "html" })).zip.toString()).toBe(
				"published",
			);
			expect(mocks.compileCourse).toHaveBeenCalledOnce();
		} else {
			for (const format of ["html", "scorm-1.2", "scorm-2004", "xapi", "pdf"] as const)
				await expect(exportProject({ ...options(root), format })).rejects.toMatchObject({
					code: "choice-invalid-attempts",
					diagnostics: [expect.objectContaining(attemptsDiagnostic)],
				});
			expect(mocks.compileCourse).not.toHaveBeenCalled();
			expect(mocks.deployCourse).not.toHaveBeenCalled();
		}
	},
);

it.each(["2.5", "'2'", "2"])(
	"CLI choice attempts=%s preserves output on refusal and publishes the control",
	async (attempts) => {
		const root = await fixture(attemptsSource("2"));
		await writeFile(path.join(root, "lesson.prax"), attemptsSource(attempts));
		await prepareExportAdapter(root);
		const output = path.join(root, "course.zip");
		await writeFile(output, "last good");
		const result = await runPraxityCli(["export", root, "--format", "html", "--output", output], {
			appVersion: "test",
			exportAssetsDir: path.join(root, "export-assets"),
		});
		if (attempts === "2") {
			expect(result.exitCode, result.stderr).toBe(0);
			expect(await readFile(output, "utf8")).toBe("published");
		} else {
			expect(result.exitCode).toBe(1);
			expect(JSON.parse(result.stdout)).toMatchObject({
				ok: false,
				error: {
					code: "choice-invalid-attempts",
					diagnostics: [expect.objectContaining(attemptsDiagnostic)],
				},
			});
			expect(await readFile(output, "utf8")).toBe("last good");
			expect(mocks.compileCourse).not.toHaveBeenCalled();
		}
	},
);

it.each(["2.5", "'2'", "2"])(
	"the real HTML script admits only valid choice attempts=%s before creating output",
	async (attempts) => {
		const root = await fixture();
		await writeFile(path.join(root, "lesson.prax"), attemptsSource(attempts));
		const run = promisify(execFile)(process.execPath, [
			cliEntry,
			path.join(root, "lesson.prax"),
			path.join(root, "output"),
		]);
		if (attempts === "2") {
			await run;
			const blocks = JSON.parse(await readFile(path.join(root, "output", "index.html"), "utf8"));
			expect(blocks).toContainEqual(
				expect.objectContaining({
					type: "assessment",
					data: expect.objectContaining({ attempts: 2 }),
				}),
			);
			return;
		}
		const result = await run.then(
			() => {
				throw Error("CLI unexpectedly published");
			},
			(error) => error,
		);
		expect(result.stderr).toContain("lesson.prax:3:22");
		expect(result.stderr).toContain("choice-invalid-attempts");
		await expect(stat(path.join(root, "output"))).rejects.toMatchObject({ code: "ENOENT" });
	},
);
afterEach(async () => {
	await Promise.all(sessions.splice(0).map((session) => session.close()));
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
	vi.clearAllMocks();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

it.each([21, 22] as const)(
	"export and full preview refuse %s:1; startup opens fenced with diagnostics",
	async (line) => {
		const root = await fixture();
		await writeFile(path.join(root, "lesson.prax"), fixtureSource(line));
		for (const format of ["html", "scorm-1.2", "scorm-2004", "xapi", "pdf"] as const) {
			await expect(exportProject({ ...options(root), format })).rejects.toMatchObject({
				code: "practice-no-tracking",
				diagnostics: expect.arrayContaining([expect.objectContaining(diagnostic(line))]),
			});
		}
		await expect(preview(root).buildCanvas()).rejects.toMatchObject({
			code: "practice-no-tracking",
			diagnostics: [expect.objectContaining(diagnostic(line))],
		});
		const session = await createStudioProjectSession(root, preview(root));
		sessions.push(session);
		await expect(session.invoke("canvasPreviewBuild", {})).rejects.toMatchObject({
			status: 422,
			code: "practice_refused",
			message: expect.not.stringMatching(/HIDDEN/),
			details: {
				diagnostics: [{ code: "practice-no-tracking", file: "lesson.prax", line, column: 1 }],
			},
		});
		expect(mocks.compileCourse).not.toHaveBeenCalled();
		expect(mocks.host).not.toHaveBeenCalled();
	},
);

it("canvas builds refuse both practice codes with content-free source locations", async () => {
	const root = await fixture();
	await writeFile(
		path.join(root, "lesson.prax"),
		fixtureSource(21).replace("private name", "private required name"),
	);
	const session = await createStudioProjectSession(root, preview(root));
	sessions.push(session);
	const failure = (await session
		.invoke("canvasPreviewBuild", {})
		.catch((error) => error)) as StudioSessionError;
	expect(failure).toMatchObject({
		status: 422,
		code: "practice_refused",
		message:
			'lesson.prax, line 10, column 1: A private choice must be optional, unscored, outside assessment groups and without a gate.\nlesson.prax, line 21, column 1: Practice activities keep no result that a course can use. Remove the rule, condition, "required" or "deckGate" that depends on this activity or on a block that contains it.',
	});
	expect(failure.details).toEqual({
		diagnostics: [
			{ code: "private-choice-practice-only", file: "lesson.prax", line: 10, column: 1 },
			{ code: "practice-no-tracking", file: "lesson.prax", line: 21, column: 1 },
		],
	});
	expect(JSON.stringify({ message: failure.message, details: failure.details })).not.toMatch(
		/HIDDEN|priv\b|picked/,
	);
	expect(mocks.compileCourse).not.toHaveBeenCalled();
});

it.each([
	[
		"en",
		"fr",
		"lesson.prax, ligne 10, colonne 1 : Un choix privé doit être facultatif, sans score, hors des groupes d’évaluations et sans condition de progression.\nlesson.prax, ligne 21, colonne 1 : Les activités de pratique ne gardent aucun résultat que le cours peut utiliser. Retirez la règle, la condition, «\u00a0required\u00a0» ou «\u00a0deckGate\u00a0» qui dépend de cette activité ou d’un bloc qui la contient.",
	],
	[
		"fr",
		"en",
		'lesson.prax, line 10, column 1: A private choice must be optional, unscored, outside assessment groups and without a gate.\nlesson.prax, line 21, column 1: Practice activities keep no result that a course can use. Remove the rule, condition, "required" or "deckGate" that depends on this activity or on a block that contains it.',
	],
])(
	"canvas refusal follows an outside locale change from %s to %s",
	async (initial, current, message) => {
		const root = await fixture();
		const manifest = (locale: string) =>
			`title: Admission\nlocale: ${locale}\nlessons:\n  - lesson.prax\n`;
		await writeFile(path.join(root, "course.yaml"), manifest(initial));
		const session = await createStudioProjectSession(root, preview(root));
		sessions.push(session);
		await writeFile(path.join(root, "course.yaml"), manifest(current));
		await writeFile(
			path.join(root, "lesson.prax"),
			fixtureSource(21).replace("private name", "private required name"),
		);
		await expect(session.invoke("canvasPreviewBuild", {})).rejects.toMatchObject({
			status: 422,
			code: "practice_refused",
			message,
		});
	},
);

it("compiled-only canvas refusals keep the code without inventing a location", async () => {
	const root = await fixture();
	await prepareExportAdapter(root);
	mocks.compileCourse.mockRejectedValue(
		new PracticeAdmissionError("practice-no-tracking", "HIDDEN-ID", "pages[0].blocks[1]"),
	);
	const session = await createStudioProjectSession(root, preview(root));
	sessions.push(session);
	const failure = (await session
		.invoke("canvasPreviewBuild", {})
		.catch((error) => error)) as StudioSessionError;
	expect(failure).toMatchObject({
		status: 422,
		code: "practice_refused",
		message:
			'Practice activities keep no result that a course can use. Remove the rule, condition, "required" or "deckGate" that depends on this activity or on a block that contains it.',
	});
	expect(failure.details).toEqual({ diagnostics: [{ code: "practice-no-tracking" }] });
	expect(JSON.stringify({ message: failure.message, details: failure.details })).not.toMatch(
		/HIDDEN|pages\[0\]/,
	);
	mocks.compileCourse.mockRejectedValue(new Error("HIDDEN upstream detail"));
	await expect(session.invoke("canvasPreviewBuild", {})).rejects.not.toHaveProperty("status");
});

it("canvas refusal text is French for French courses and keeps file names literal", () => {
	expect(
		canvasPracticeRefusalText(
			[
				{ code: "practice-no-tracking", file: "{line} $& {message}.prax", line: 4, column: 7 },
				{ code: "private-choice-practice-only" },
			],
			"fr",
		),
	).toBe(
		"{line} $& {message}.prax, ligne 4, colonne 7 : Les activités de pratique ne gardent aucun résultat que le cours peut utiliser. Retirez la règle, la condition, «\u00a0required\u00a0» ou «\u00a0deckGate\u00a0» qui dépend de cette activité ou d’un bloc qui la contient.\nUn choix privé doit être facultatif, sans score, hors des groupes d’évaluations et sans condition de progression.",
	);
});

it("practice-only violations block export and full preview; startup opens fenced", async () => {
	const root = await fixture();
	await writeFile(
		path.join(root, "lesson.prax"),
		`# Page\n${choice.replace("private name", "private required name")}`,
	);
	const expected = {
		code: "private-choice-practice-only",
		diagnostics: [
			expect.objectContaining({
				code: "private-choice-practice-only",
				file: "lesson.prax",
				line: 2,
				column: 1,
			}),
		],
	};
	for (const format of ["html", "scorm-1.2", "scorm-2004", "xapi", "pdf"] as const)
		await expect(exportProject({ ...options(root), format })).rejects.toMatchObject(expected);
	await expect(preview(root).buildCanvas()).rejects.toMatchObject(expected);
	const session = await createStudioProjectSession(root, preview(root));
	sessions.push(session);
	await expect(session.invoke("canvasPreviewBuild", {})).rejects.toMatchObject({
		status: 422,
		code: "practice_refused",
		message: expect.not.stringMatching(/HIDDEN/),
		details: {
			diagnostics: [
				{ code: "private-choice-practice-only", file: "lesson.prax", line: 2, column: 1 },
			],
		},
	});
	expect(mocks.compileCourse).not.toHaveBeenCalled();
});

it.each([
	[
		"a note",
		"::: note Tip {name=tip}\nText.\n:::\n",
		11,
		"Learners can’t complete @tip (note, lesson.prax:6)",
		"Les apprenants ne peuvent pas terminer @tip",
	],
	[
		"a question group inside tabs",
		"::: tabs\n:: One\n::: group Check {name=tip}\n::: choice Ready?\n(x) Yes\n( ) No\n:::\n:::\n:::\n",
		17,
		"The rule on line 17 requires @tip, a question group inside another block",
		"La règle de la ligne 17 rend obligatoire @tip",
	],
])(
	"a rule that requires %s stops every export, and Studio opens and says why",
	async (_, block, line, en, fr) => {
		const root = await fixture();
		await writeFile(
			path.join(root, "lesson.prax"),
			`---\nvariables:\n  ready: true\n---\n# Page\n${block}::: rule\nif: ready is true\nthen: require @tip\n:::\n`,
		);
		for (const format of ["html", "scorm-1.2", "scorm-2004", "xapi", "pdf"] as const)
			await expect(
				exportProject({ ...options(root), adviceLocale: "fr", format }),
			).rejects.toMatchObject({
				code: "require-not-completable",
				message: expect.stringContaining(fr),
			});
		const session = await createStudioProjectSession(root, preview(root));
		sessions.push(session);
		await expect(session.invoke("canvasPreviewBuild", {})).rejects.toMatchObject({
			status: 422,
			code: "practice_refused",
			message: expect.stringContaining(en),
			details: { diagnostics: [{ code: "require-not-completable", line }] },
		});
	},
);

it("a condition on a field that its block doesn't have stops every export and the preview", async () => {
	const root = await fixture();
	await writeFile(
		path.join(root, "lesson.prax"),
		"# Page\n::: group Check {name=both}\n::: choice Ready?\n(x) Yes\n( ) No\n:::\n:::\n::: rule\nif: block:both.isCompleted isNot true\nthen: disableCompletion\n:::\n",
	);
	for (const format of ["html", "scorm-1.2", "scorm-2004", "xapi", "pdf"] as const)
		await expect(
			exportProject({ ...options(root), adviceLocale: "fr", format }),
		).rejects.toMatchObject({
			code: "unknown-block-field",
			message: expect.stringContaining("dans @both, mais un groupe de questions n’a aucun champ"),
		});
	const session = await createStudioProjectSession(root, preview(root));
	sessions.push(session);
	await expect(session.invoke("canvasPreviewBuild", {})).rejects.toMatchObject({
		status: 422,
		code: "practice_refused",
		message: expect.stringContaining("from @both, but a question group has no fields"),
		details: { diagnostics: [{ code: "unknown-block-field", line: 9 }] },
	});
});

it("a mention nobody defined stops every export, and Studio opens and says where it is", async () => {
	const root = await fixture();
	await writeFile(path.join(root, "lesson.prax"), "# Page\n\nWear [PPE]{}.\n");
	await persistFixtureIdentity(root);
	for (const format of ["html", "scorm-1.2", "scorm-2004", "xapi", "pdf"] as const)
		await expect(
			exportProject({ ...options(root), adviceLocale: "fr", format }),
		).rejects.toMatchObject({
			code: "undefined-glossary-term",
			message: expect.stringContaining(
				"lesson.prax:3:6: undefined-glossary-term: Aucune leçon de ce cours ne définit « PPE »",
			),
		});
	const session = await createStudioProjectSession(root, preview(root));
	sessions.push(session);
	await expect(session.invoke("canvasPreviewBuild", {})).rejects.toMatchObject({
		status: 422,
		code: "practice_refused",
		message: expect.stringContaining('No lesson in this course defines "PPE"'),
		details: {
			diagnostics: [{ code: "undefined-glossary-term", file: "lesson.prax", line: 3, column: 6 }],
		},
	});
	expect(mocks.compileCourse).not.toHaveBeenCalled();
});

it("the real HTML CLI refuses a practice-only source violation", async () => {
	const root = await fixture();
	await writeFile(
		path.join(root, "lesson.prax"),
		`# Page\n${choice.replace("private name", "private required name")}`,
	);
	const result = await promisify(execFile)(
		process.execPath,
		[cliEntry, path.join(root, "lesson.prax"), path.join(root, "output")],
		{ cwd: path.resolve(import.meta.dirname, "../../../../..") },
	).then(
		() => {
			throw new Error("CLI unexpectedly published");
		},
		(error) => error,
	);
	expect(result.stderr).toContain("lesson.prax:2:1");
	expect(result.stderr).toContain("private-choice-practice-only");
	expect(result.stderr).not.toMatch(/HIDDEN/);
	expect(mocks.compileCourse).not.toHaveBeenCalled();
	await expect(stat(path.join(root, "output"))).rejects.toMatchObject({ code: "ENOENT" });
});

it.each([21, 22] as const)("real CLI build refuses %s:1 before creating output", async (line) => {
	const root = await fixture();
	await writeFile(path.join(root, "lesson.prax"), fixtureSource(line));
	const result = await promisify(execFile)(
		process.execPath,
		[cliEntry, path.join(root, "lesson.prax"), path.join(root, "output")],
		{ cwd: path.resolve(import.meta.dirname, "../../../../..") },
	).then(
		() => {
			throw new Error("CLI unexpectedly published");
		},
		(error) => error,
	);
	expect(result.stderr).toContain(`lesson.prax:${line}:1`);
	expect(result.stderr).toContain("practice-no-tracking");
	expect(result.stderr).not.toMatch(/HIDDEN QUESTION|HIDDEN ANSWER/);
	await expect(stat(path.join(root, "output"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("existing duplicate-logic-name stays non-blocking for export, full preview and session", async () => {
	const source = `${publicSource}# Other\n::: text {name=publicText}\nOther\n:::\n`;
	const root = await fixture(source);
	await mkdir(path.join(root, "export-assets"));
	await writeFile(path.join(root, "export-assets", "viewer.version.json"), '{"version":"test"}');
	const dispose = vi.fn();
	mocks.compileCourse.mockResolvedValue({
		manifest: { courseId: "test", revision: "r", pages: [{ id: "page", slug: "page" }] },
		missingAssets: [],
		hiddenPassMarkQuestions: [],
		dispose,
	});
	mocks.deployCourse.mockResolvedValue({
		zip: Buffer.from("published"),
		pageCount: 2,
		entryHtml: "index.html",
		directory: root,
		manifest: { revision: "r" },
	});
	const result = await exportProject({ ...options(root), format: "html" });
	expect(result.zip.toString()).toBe("published");
	expect(mocks.compileCourse).toHaveBeenCalledOnce();
	const session = await createStudioProjectSession(root);
	sessions.push(session);
	mocks.host.mockResolvedValue({ entryUrl: "http://localhost/course", release: async () => {} });
	const service = preview(root);
	const built = await service.buildCanvas();
	expect(built.entryUrl).toBe("http://localhost/course");
	await service.dispose();
	expect(mocks.compileCourse).toHaveBeenCalledTimes(2);
	expect(mocks.host).toHaveBeenCalledOnce();
});

it("startup fences cross-lesson violations and resumes preview after a repair", async () => {
	const root = await fixture(`${publicSource}${choice}`);
	await writeFile(
		path.join(root, "reader.prax"),
		"# Reader\n::: rule\nif: @priv.isCompleted is true\nthen: disableCompletion\n:::\n",
	);
	await writeFile(
		path.join(root, "course.yaml"),
		"title: Admission\nlessons:\n  - lesson.prax\n  - reader.prax\n",
	);
	await prepareExportAdapter(root);
	mocks.compileCourse.mockResolvedValue({
		manifest: { courseId: "test", revision: "r", pages: [{ id: "page", slug: "page" }] },
		dispose: vi.fn(),
	});
	mocks.host.mockResolvedValue({ entryUrl: "http://localhost/course", release: async () => {} });
	const session = await createStudioProjectSession(root, preview(root));
	sessions.push(session);
	await expect(session.invoke("canvasPreviewBuild", {})).rejects.toMatchObject({
		status: 422,
		code: "practice_refused",
		details: {
			diagnostics: [{ code: "practice-no-tracking", file: "reader.prax", line: 3, column: 1 }],
		},
	});
	expect(mocks.compileCourse).not.toHaveBeenCalled();
	await writeFile(path.join(root, "lesson.prax"), publicSource);
	await writeFile(path.join(root, "reader.prax"), "# Reader\nRepaired.\n");
	mocks.watcher?.emit("all", "change", path.join(root, "reader.prax"));
	expect(await session.invoke("canvasPreviewBuild", {})).toMatchObject({
		entryUrl: "http://localhost/course",
	});
});

it("compiled-only startup refusals open the session with every lesson fenced", async () => {
	const root = await fixture();
	mocks.createCourseContext.mockRejectedValueOnce(
		new PracticeAdmissionError(
			"private-choice-practice-only",
			"node",
			"moduleDeck.gates.node",
			"fr",
		),
	);
	sessions.push(await createStudioProjectSession(root));
	const inputs = mocks.createCourseContext.mock.calls.map(([input]) => JSON.stringify(input));
	expect(inputs).toHaveLength(2);
	expect(inputs[0]).toContain("publicText");
	expect(inputs[1]).not.toContain("publicText");
});

async function textEdit(root: string, text: string, type = "text") {
	const { createHash, randomUUID } = await import("node:crypto");
	const identity = await resolveLessonSources(root);
	const source = await readFile(path.join(root, "lesson.prax"), "utf8");
	const node = identity.lessons
		.get("lesson.prax")
		?.pages.flatMap((page) => page.blocks)
		.find((block) => block.type === type);
	const mapping = identity.identity.sourceMappings.find((entry) => entry.id === node?.id);
	if (!node || !mapping) throw Error("Missing source mapping");
	return {
		transactionId: randomUUID(),
		operation: "editSource",
		files: [
			{ path: "lesson.prax", baseRevision: createHash("sha256").update(source).digest("hex") },
		],
		targets: [
			{
				file: "lesson.prax",
				ref: {
					kind: "node",
					nodeId: node.id,
					path: mapping.path,
					fingerprint: mapping.fingerprint,
				},
				expectedText: source.slice(mapping.span.start, mapping.span.end),
			},
		],
		args: { text },
	};
}

it("an editor commit repairs a logic refusal and publishes the retained private choice", async () => {
	const root = await fixture(fixtureSource(21));
	await prepareExportAdapter(root);
	mocks.compileCourse.mockResolvedValue({
		manifest: { courseId: "test", revision: "r", pages: [{ id: "page", slug: "page" }] },
		dispose: vi.fn(),
	});
	mocks.host.mockResolvedValue({ entryUrl: "http://localhost/course", release: async () => {} });
	const session = await createStudioProjectSession(root, preview(root));
	sessions.push(session);
	await expect(session.invoke("canvasPreviewBuild", {})).rejects.toMatchObject({
		code: "practice_refused",
		details: {
			diagnostics: [{ code: "practice-no-tracking", file: "lesson.prax", line: 21, column: 1 }],
		},
	});
	const operation = await textEdit(root, "::: text\nRepaired.\n", "logic");
	expect(await new OperationService(root).apply(operation)).toMatchObject({ ok: true });
	mocks.watcher?.emit("all", "change", path.join(root, "lesson.prax"));
	expect(await session.invoke("canvasPreviewBuild", {})).toMatchObject({
		entryUrl: "http://localhost/course",
	});
	expect(await readFile(path.join(root, "lesson.prax"), "utf8")).toContain(choice);
	const remaining = (await resolveLessonSources(root)).lessons.get("lesson.prax");
	expect(remaining?.errors).toEqual([]);
});

it.each([
	["locale: french", "en", "The language code in course.yaml (locale) isn’t valid. Use fr."],
	[
		"locale: french",
		"fr",
		"Le code de langue dans course.yaml (locale) n’est pas valide. Utilisez fr.",
	],
	[
		"courseHomeUrl: http://example.org/",
		"en",
		"courseHomeUrl must be a relative URL or an absolute HTTPS URL.",
	],
	[
		"courseHomeUrl: http://example.org/",
		"fr",
		"courseHomeUrl doit être une URL relative ou une URL HTTPS absolue.",
	],
] as const)("explains %s in a running session in %s", async (setting, locale, message) => {
	const root = await fixture();
	const session = await createStudioProjectSession(root, preview(root), locale);
	sessions.push(session);
	await writeFile(
		path.join(root, "course.yaml"),
		`title: Test\n${setting}\nlessons: [lesson.prax]\n`,
	);
	await expect(session.invoke("canvasPreviewBuild", {})).rejects.toMatchObject({
		status: 422,
		message,
	});
});
