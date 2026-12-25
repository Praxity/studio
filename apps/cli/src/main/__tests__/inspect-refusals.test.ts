import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AnalysisDiagnosticCode, PracticeSourceDiagnostic } from "@praxity/grammar";
import { afterEach, describe, expect, it } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import { signalGif } from "../../test-utils/signal-gif";
import { RULE_METADATA } from "../accessibility/rule-metadata";
import { runPraxityCli } from "../cli";
import { exportProject } from "../export/export-project";
import { resolveLessonSources } from "../lesson-source";

type Code = AnalysisDiagnosticCode | PracticeSourceDiagnostic["code"];
type Refused = { line: number; source: string; publicationOnly?: true };
type Accepted = { accepted: string };
type Unreachable = { unreachable: string };

const runtime = {
	appVersion: "0.3.0",
	exportAssetsDir: resolve(import.meta.dirname, "../../../resources/export-assets"),
};
const roots: string[] = [];
afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const long = (length: number) => "a".repeat(length);
const page = (body: string) => `---\ntitle: Lesson\n---\n# Page\n\n${body}\n`;
const at = (line: number, body: string): Refused => ({ line, source: page(body) });
const note = (settings: string) => at(6, `::: note Title ${settings}\nText\n:::`);
const criterion = ":: City\nmissed: Name it.\nevidence: Paris";
const selfCheck = (body: string) => `::: self-check Task\n${body}\n:::`;
const distractors = (question: string, answer: string, items: string) =>
	`::: write-distractors ${question}\nanswer: ${answer}\n${items}\n:::`;
const libraryFallback: Unreachable = {
	unreachable: "raised only if the practice library refuses content the grammar accepts",
};

const lessons: Record<Code, Refused | Accepted | Unreachable> = {
	"spaces-around-equals": note("{tone = tip}"),
	"missing-settings-close": note("{tone=tip"),
	"unclosed-setting-quote": note('{tone="tip}'),
	"invalid-setting-quote": note("{tone=“tip”}"),
	"missing-setting-value": note("{tone=}"),
	"invalid-setting-key": note("{-tone=tip}"),
	"invalid-setting-value": note('{tone=a"b"}'),
	"missing-setting-separator": note('{tone="tip"hide}'),
	"duplicate-setting": note("{tone=tip tone=info}"),
	"multiple-settings-groups": note("{tone=tip} {hide}"),
	"settings-not-final": note("{tone=tip} more"),
	"unknown-setting": note("{nosuch=1}"),
	"bad-setting-value": note("{tone=loud}"),
	"setting-on-body-line": at(7, "::: note Title\ntone: tip\nText\n:::"),
	"unclosed-block": at(6, "::: note Title\nText"),
	"stray-closer": at(8, "Text\n\n:::"),
	"stray-item": at(6, ":: Item\nText"),
	"content-before-page": { line: 4, source: "---\ntitle: Lesson\n---\nText\n\n# Page\n\nText\n" },
	"unknown-type": at(6, "::: nosuch Title\nText\n:::"),
	"item-before-close": at(8, "::: accordion\n:: One\n::: note Title\nText\n:: Two\nText\n:::\n:::"),
	"mixed-option-markers": at(8, "::: choice Question?\n(x) Yes\n[ ] No\n:::"),
	"conflicting-glossary-definitions": {
		...at(6, "A [term]{one} and a [term]{two}."),
		publicationOnly: true,
	},
	"grammar-3": {
		line: 4,
		source: "# Old lesson\n\n## Question\nas: choice\n\n(x) Yes\n( ) No\n",
	},
	"detached-option-feedback": at(9, "::: choice Question?\n(x) Yes\n\nfeedback: Good\n( ) No\n:::"),
	"duplicate-option-feedback": at(
		9,
		"::: choice Question?\n(x) Yes\nfeedback: One\nfeedback: Two\n( ) No\n:::",
	),
	"nested-order-list": at(8, "::: order Question?\n1. First\n   1. Nested\n2. Second\n:::"),
	"missing-subject": at(6, "::: choice\n(x) Yes\n( ) No\n:::"),
	"bad-subject": at(6, "::: button Go\n:::"),
	"svg-data-url": at(6, "![Chart](data:image/svg+xml;base64,AAAA)"),
	"unsafe-media-url": at(6, "![Chart](javascript:alert)"),
	"root-relative-address": at(6, "Read the [guide](/other/page)."),
	"link-address-space": at(6, "Read the [guide](/assets/my guide.pdf)."),
	"unsafe-link-url": at(6, "::: button [Go](javascript:alert)\n:::"),
	"disallowed-child": at(7, "::: free-response Question?\n::: note\nText\n:::\n:::"),
	"child-count": at(6, "::: choice Question?\n(x) Yes\n:::"),
	"missing-part": at(6, selfCheck(criterion)),
	"empty-part": at(7, selfCheck(`model:\n${criterion}`)),
	"duplicate-part": at(8, selfCheck(`model: Paris.\nmodel: Paris.\n${criterion}`)),
	"model-after-criterion": at(10, selfCheck(`${criterion}\nmodel: Paris.`)),
	"self-check-in-group": at(
		11,
		`::: group Quiz\n::: choice Question?\n(x) Yes\n( ) No\n:::\n${selfCheck(`model: Paris.\n${criterion}`)}\n:::`,
	),
	"evidence-not-once": at(10, selfCheck(`model: Rome.\n${criterion}`)),
	"self-check-invalid": at(7, selfCheck(`model: Paris ${long(1500)}\n${criterion}`)),
	"practice-title-too-long": at(
		6,
		`::: retrieval-sheet ${long(500)}\n:: One\nanswer: A\n:: Two\nanswer: B\n:::`,
	),
	"practice-question-too-long": at(6, distractors(long(2000), "Right", ":: Label\noption: Wrong")),
	"practice-answer-too-long": at(
		8,
		`::: retrieval-sheet Title\n:: One\nanswer: ${long(5000)}\n:: Two\nanswer: B\n:::`,
	),
	"practice-right-answer-too-long": at(
		7,
		distractors("Question?", long(2000), ":: Label\noption: Wrong"),
	),
	"practice-misconception-too-long": at(
		8,
		distractors("Question?", "Right", `:: ${long(2000)}\noption: Wrong`),
	),
	"practice-option-too-long": at(
		9,
		distractors("Question?", "Right", `:: Label\noption: ${long(2000)}`),
	),
	"write-distractors-duplicate-label": at(
		10,
		distractors("Question?", "Right", ":: Label\noption: One\n:: Label\noption: Two"),
	),
	"highlight-chunk-too-long": at(7, `::: highlight Title\n:: ${long(5000)} {key=true}\n:::`),
	"highlight-note-too-long": at(
		8,
		`::: highlight Title\n:: Passage {key=true}\nnote: ${long(5000)}\n:: Other\n:::`,
	),
	"highlight-chunk-whitespace": at(
		7,
		"::: highlight Title\n:: \u00a0Passage {key=true}\n:: Other\n:::",
	),
	"highlight-no-target": at(6, "::: highlight Title\n:: Passage\n:: Other\n:::"),
	"missing-image-alt": at(6, "![](/assets/chart.png)"),
	"response-invariant": at(6, "::: choice Question?\n(x) Yes\n(x) No\n:::"),
	"blank-answer-glossary-term": at(
		7,
		"::: fill-blank Complete it\nWear [PPE]{Gear}, or {[PPE]{}|gear}.\n:::",
	),
	"invalid-course-metadata": { line: 2, source: "---\ntitle: [\n---\n# Page\n\nText\n" },
	"invalid-language": {
		line: 3,
		source: "---\ntitle: Lesson\nlang: francais\n---\n# Page\n\nText\n",
	},
	"private-choice-practice-only": at(
		6,
		"::: choice Question? {private required}\n(x) Yes\n( ) No\n:::",
	),
	"choice-invalid-attempts": at(6, "::: choice Question? {attempts=-1}\n(x) Yes\n( ) No\n:::"),
	"practice-no-tracking": {
		...at(
			11,
			"::: choice Question? {private name=ready}\n(x) Yes\n( ) No\n:::\n::: rule\nif: @ready.isCompleted is true\nthen: show @more\n:::\n::: text {name=more}\nText\n:::",
		),
		publicationOnly: true,
	},
	"require-not-completable": {
		...at(
			15,
			"::: checklist {name=list}\n- [ ] Read it\n:::\n::: note Title {name=tip}\nText\n:::\n\n::: rule\nif: @list.isCompleted is true\nthen: require @tip\n:::",
		),
		publicationOnly: true,
	},
	"item-visibility": {
		...at(9, "::: accordion\n:: First\nText\n:: Second {hide}\nText\n:::"),
		publicationOnly: true,
	},
	"heading-level-clamped": {
		accepted: page(
			"## Section\n::: tabs Title {level=6}\n:: One\n::: group Quiz\n::: free-response Question?\n:::\n:::\n:::",
		),
	},
	"write-distractors-author-right": {
		accepted: page(distractors("Question?", "Right", ":: Label\noption: Right")),
	},
	"unknown-page-style": { accepted: "---\ntitle: Lesson\n---\n# Page {style=nosuch}\n\nText\n" },
	"unknown-cast-speaker": { accepted: page("::: dialogue\n- Sam: Hello\n- Ana: Hi\n:::") },
	"undefined-glossary-term": { ...at(6, "The [term]{} is here."), publicationOnly: true },
	"unknown-logic-name": {
		accepted: page("::: rule\nif: @nosuch.isCompleted is true\nthen: show @other\n:::"),
	},
	"duplicate-logic-name": {
		accepted: page("::: note One {name=tip}\nText\n:::\n::: note Two {name=tip}\nText\n:::"),
	},
	"logic-block-other-page": {
		accepted: page(
			"::: choice Question? {name=ready}\n(x) Yes\n( ) No\n:::\n\n# Second\n\n::: rule\nif: @ready.isCompleted is true\nthen: show @more\n:::\n::: note Title {name=more}\nText\n:::",
		),
	},
	"unknown-block-field": {
		...at(
			16,
			`::: self-check Task {name=compare}\nmodel: Paris.\n${criterion}\n:::\n::: note Title {name=more}\nText\n:::\n::: rule\nif: @compare.isCorrect is true\nthen: show @more\n:::`,
		),
		publicationOnly: true,
	},
	"part-colon-spacing": at(7, "::: stats\ncaption : Results\n| 3 | Sites |\n:::"),
	"highlight-native-pdf-unsupported": {
		unreachable: "depends on the PDF format, which inspect isn't told",
	},
	"unsupported-runtime": { unreachable: "no current block raises it" },
	"write-distractors-invalid": libraryFallback,
	"retrieval-sheet-invalid": libraryFallback,
	"highlight-invalid": libraryFallback,
};

async function course(files: Record<string, string>, manifest = "") {
	const root = await mkdtemp(join(tmpdir(), "inspect-refusals-"));
	roots.push(root);
	const listed = Object.keys(files).filter((file) => !file.startsWith("unlisted"));
	await writeFile(
		join(root, "course.yaml"),
		`title: Course\nlessons: [${listed.join(", ")}]\n${manifest}`,
	);
	for (const [file, source] of Object.entries(files)) await writeFile(join(root, file), source);
	return root;
}
async function run(...args: string[]) {
	const result = await runPraxityCli(args, runtime);
	return { ...result, output: JSON.parse(result.stdout) };
}
const exported = (root: string, ...options: string[]) =>
	run("export", root, "--format", "html", "--output", join(root, "course.zip"), ...options);
const inspected = (root: string) =>
	Promise.all(["0", "1"].map((schema) => run("inspect", root, "--schema", schema)));
const cases = <Kind>(field: string) =>
	Object.entries(lessons).filter(([, sample]) => field in sample) as [string, Kind][];

describe("lessons that export refuses", () => {
	it.each(cases<Refused>("source"))("inspect reports %s", async (code, sample) => {
		const root = await course({ "lesson.prax": sample.source });
		const refusals = [await exported(root)];
		if (!sample.publicationOnly) refusals.push(await run("identity", "init", root));
		for (const refusal of refusals) {
			expect(refusal.exitCode).toBe(1);
			expect(refusal.output.ok).toBe(false);
		}
		for (const { exitCode, output, stderr } of await inspected(root)) {
			expect(exitCode).toBe(1);
			expect(output.ok).toBe(false);
			expect(output.error.diagnostics).toContainEqual(
				expect.objectContaining({ code, file: "lesson.prax", line: sample.line }),
			);
			expect(stderr).toContain(`lesson.prax:${sample.line}:`);
			expect(stderr).toContain(code);
		}
	});

	it.each(cases<Refused>("source"))("explains %s in both languages", async (code, sample) => {
		const root = await course({ "lesson.prax": sample.source });
		const explanations = [];
		for (const locale of ["en", "fr"]) {
			const refusals = await Promise.all([
				exported(root, "--lang", locale),
				run("inspect", root, "--lang", locale),
			]);
			const [first, second] = refusals.map(
				({ output }) =>
					output.error.diagnostics.find((entry: { code: string }) => entry.code === code).message,
			);
			expect(first).toBe(second);
			expect(first).toMatch(/^[A-ZÀÉ\d"«].* .*[.)]$/s);
			expect(first).not.toMatch(/grammar\.v4|undefined|null|NaN|\[object|\{(?!decorative\})\w+\}/);
			for (const { stderr } of refusals)
				expect(stderr).toMatch(new RegExp(`lesson\\.prax:${sample.line}:\\d+: ${code}: `));
			for (const { stderr } of refusals) expect(stderr).toContain(first);
			explanations.push(first);
		}
		expect(explanations[0]).not.toBe(explanations[1]);
	});

	it.each([
		{
			body: "::: note Title {nosuch=1}\nText\n:::",
			en: 'A "note" block has no "nosuch" setting. Check the spelling, or remove the setting.',
			fr: "Un bloc «\u00a0note\u00a0» n’a pas de réglage «\u00a0nosuch\u00a0». Vérifiez l’orthographe ou retirez le réglage.",
		},
		{
			body: "::: note Title\nText",
			en: 'The "note" block that starts here is not closed. Add a line with ":::" at its end.',
			fr: "Le bloc «\u00a0note\u00a0» qui commence ici n’est pas fermé. Ajoutez une ligne «\u00a0:::\u00a0» à la fin.",
		},
	])("says what to do about $en", async ({ body, ...expected }) => {
		const root = await course({ "lesson.prax": page(body) });
		for (const locale of ["en", "fr"] as const)
			for (const { stderr, exitCode } of [
				await exported(root, "--lang", locale),
				await run("inspect", root, "--lang", locale),
				await run("identity", "init", root, "--lang", locale),
			]) {
				expect(exitCode).toBe(1);
				expect(stderr).toContain("lesson.prax:6");
				expect(stderr).toContain(expected[locale]);
			}
	});

	it.each(["note", "quote", "text"])(
		"names a question in a %s, not the rule that waits for it",
		async (parent) => {
			const root = await course({
				"lesson.prax": page(
					`::: ${parent}\n::: choice Ready? {name=quiz}\n(x) Yes\n( ) No\n:::\n:::\n\n::: rule\nif: @quiz.isCompleted isNot true\nthen: disableCompletion because "Answer first."\n:::`,
				),
			});
			for (const { exitCode, output } of [await exported(root), await run("inspect", root)]) {
				expect(exitCode).toBe(1);
				expect(output.error.diagnostics).toEqual([
					expect.objectContaining({
						code: "disallowed-child",
						file: "lesson.prax",
						line: 7,
						message: `A "choice" block can’t go inside a "${parent}" block. Put it before or after the "${parent}" block.`,
					}),
				]);
			}
		},
	);

	it.each(cases<Accepted>("accepted"))("inspect and export accept %s", async (_code, sample) => {
		const root = await course({ "lesson.prax": sample.accepted });
		expect((await run("identity", "init", root)).exitCode).toBe(0);
		const published = await exported(root);
		expect(published.exitCode, published.stderr).toBe(0);
		for (const { exitCode, stderr } of await inspected(root)) expect(exitCode, stderr).toBe(0);
	});

	it.each([
		["typed", "Wear {the [PPE]{}|gear}."],
		["typed", "Wear {[PPE]{Protective gear}}."],
		["word-bank", "Wear {[PPE]{}}.\nbank: [PPE]{} | gloves"],
		["dropdown", "Wear {*gloves|[PPE]{}}."],
	])("names the line of a glossary term in a %s answer: %s", async (style, body) => {
		const root = await course({
			"lesson.prax": page(`::: fill-blank Complete it {style=${style}}\n${body}\n:::`),
		});
		for (const [language, message] of [
			["en", "A blank’s answer can’t contain a glossary term. Write the plain term"],
			["fr", "La réponse d’un blanc à remplir ne peut pas contenir un terme du glossaire."],
		]) {
			const refusals = [
				await run(
					"export",
					root,
					"--format",
					"html",
					"--output",
					join(root, "course.zip"),
					"--lang",
					language,
				),
				await run("inspect", root, "--lang", language),
			];
			for (const { output } of refusals) {
				expect(output.error.diagnostics).toMatchObject([
					{ code: "blank-answer-glossary-term", file: "lesson.prax", line: 7 },
				]);
				expect(output.error.message).toContain("lesson.prax:7:");
				expect(output.error.message).toContain(message);
			}
		}
	});

	it("refuses a glossary term in an answer below display math with braces", async () => {
		const root = await course({
			"lesson.prax": page(
				"::: fill-blank Complete it\n$$\nD = \\frac{A}{r^{2}}\n$$\n\nWear {[PPE]{}|gear}.\n:::",
			),
		});
		for (const { output } of [await exported(root), ...(await inspected(root))])
			expect(output.error.diagnostics).toMatchObject([
				{ code: "blank-answer-glossary-term", file: "lesson.prax", line: 11 },
			]);
	});

	it("accepts a glossary term beside a blank or only in the word bank", async () => {
		const root = await course({
			"lesson.prax": page(
				"::: fill-blank Complete it {style=word-bank}\nWear [PPE]{Protective gear} and {gloves}.\nbank: gloves | [PPE]{}\n:::",
			),
		});
		expect((await run("identity", "init", root)).exitCode).toBe(0);
		const published = await exported(root);
		expect(published.exitCode, published.stderr).toBe(0);
	});

	it("lists every error with its lesson, line and block", async () => {
		const root = await course({
			"first.prax": page(
				"::: note Title {nosuch=1}\nText\n:::\n\n::: choice Question?\n(x) Yes\n:::",
			),
			"second.prax": page(
				"::: accordion\n:: One\n::: note Title\ntone: tip\n:::\n:::\n\n::: choice Again? {attempts=-1}\n(x) Yes\n( ) No\n:::",
			),
		});
		for (const { output } of await inspected(root)) {
			expect(output.error.code).toBe("choice-invalid-attempts");
			expect(
				output.error.diagnostics.map(({ code, file, line, block }: Record<string, unknown>) => ({
					code,
					file,
					line,
					block,
				})),
			).toEqual([
				{
					code: "unknown-setting",
					file: "first.prax",
					line: 6,
					block: { type: "note", line: 6 },
				},
				{ code: "child-count", file: "first.prax", line: 10, block: { type: "choice", line: 10 } },
				{
					code: "setting-on-body-line",
					file: "second.prax",
					line: 9,
					block: { type: "note", line: 8 },
				},
				{
					code: "choice-invalid-attempts",
					file: "second.prax",
					line: 13,
					block: { type: "choice", line: 13 },
				},
			]);
		}
	});

	it("reports a lesson that course.yaml doesn't list", async () => {
		const root = await course({
			"lesson.prax": page("Text"),
			"unlisted.prax": page("::: note Title\nText"),
		});
		expect((await exported(root)).exitCode).toBe(1);
		for (const { exitCode, output } of await inspected(root)) {
			expect(exitCode).toBe(1);
			expect(output.error.diagnostics).toMatchObject([
				{ code: "unclosed-block", file: "unlisted.prax", line: 6 },
			]);
		}
	});

	it("reports frontmatter that never closes", async () => {
		const root = await course({ "lesson.prax": "---\ntitle: Lesson\n\n# Page\n\nText\n" });
		expect((await run("identity", "init", root)).exitCode).toBe(1);
		for (const { exitCode, output } of await inspected(root)) {
			expect(exitCode).toBe(1);
			expect(output.error.diagnostics).toContainEqual(
				expect.objectContaining({ code: "invalid-course-metadata", file: "lesson.prax", line: 1 }),
			);
		}
	});

	it("reports a broken lesson whose saved block moved to another lesson", async () => {
		const moved = "::: note Moved\nA sentence that only this note has.\n:::";
		const root = await course({ "first.prax": page(moved), "second.prax": page("Text") });
		await persistFixtureIdentity(root);
		await writeFile(join(root, "first.prax"), page("::: nosuch Title\n:::"));
		await writeFile(join(root, "second.prax"), page(`Text\n\n${moved}`));
		for (const { exitCode, output } of await inspected(root)) {
			expect(exitCode).toBe(1);
			expect(output.error.diagnostics).toMatchObject([
				{ code: "unknown-type", file: "first.prax", line: 6 },
			]);
		}
	});

	it("keeps answers out of the errors", async () => {
		const root = await course({
			"lesson.prax": page(
				selfCheck(
					"model: SECRET-ANSWER Rome.\n:: City\nmissed: SECRET-HINT\nevidence: SECRET-EVIDENCE",
				),
			),
		});
		for (const { stdout, stderr } of await inspected(root))
			expect(`${stdout}${stderr}`).not.toContain("SECRET");
	});

	it("keeps an answer written in the wrong braces out of every refusal", async () => {
		const root = await course({
			"lesson.prax": page("::: fill-blank The capital is {SECRET}\nIt is {x}.\n:::"),
		});
		for (const { exitCode, stdout, stderr } of [
			await exported(root),
			await run("identity", "init", root),
			...(await inspected(root)),
		]) {
			expect(exitCode).toBe(1);
			expect(`${stdout}${stderr}`).toContain("lesson.prax:6");
			expect(`${stdout}${stderr}`).not.toContain("SECRET");
		}
	});
});

const refusedAsSource = "refused as a lesson error, covered above";
const noBlock = "no current block has this image";
const accessibility: Record<string, { line: number; body: string } | string> = {
	"empty-link": { line: 8, body: "Text\n\nRead [](https://example.org/)." },
	"gif-flash-threshold": { line: 6, body: "![Signal](/assets/my%20signal.gif)" },
	"image-alt": refusedAsSource,
	"hotspot-image-alt": refusedAsSource,
	"labeled-graphic-alt": noBlock,
	"hotgraphic-alt": noBlock,
	"narrative-image-alt": noBlock,
	"gmcq-image-alt": noBlock,
	"write-distractors-duplicate-label": refusedAsSource,
	"practice-question-too-long": refusedAsSource,
	"practice-right-answer-too-long": refusedAsSource,
	"practice-misconception-too-long": refusedAsSource,
	"practice-option-too-long": refusedAsSource,
};

const publication: {
	name: string;
	body: string;
	manifest?: string;
	config?: string;
	expected: { code: string; line: number }[];
	message: string;
}[] = [
	{
		name: "a hidden block in a slide deck",
		body: "::: checklist {name=list}\n- [ ] Read it\n:::\n::: rule\nif: @list.isCompleted is true\nthen: show @more\n:::\n::: note Title {name=more}\nText\n:::",
		manifest: "moduleDeck: true\n",
		expected: [{ code: "project_invalid", line: 9 }],
		message: "Guided slides can’t use rules",
	},
	{
		name: "a hidden question that the course requires",
		body: "::: choice Question? {hide scored required}\n(x) Yes\n( ) No\n:::",
		config: '{"export":{"requireKnowledgeChecks":true}}',
		expected: [{ code: "project_invalid", line: 6 }],
		message: "is hidden or conditional",
	},
	{
		name: "a pass mark without a scored question",
		body: "Text",
		config: '{"export":{"passingScore":0.8}}',
		expected: [],
		message: "pass mark",
	},
];

describe("rules that hide a question the pass mark needs", () => {
	const rating = "::: rating Sure? {name=sure}\n1. Low\n2. High\n:::\n";
	const question = (name: string, settings = "scored") =>
		`::: choice Question? {name=${name} ${settings}}\n(x) Yes\n( ) No\n:::\n`;
	const rule = (action: string) => `::: rule\nif: @sure.value is 1\nthen: ${action}\n:::\n`;
	const group = `::: group Check {name=check}\n${question("first")}${question("second")}${question("third", "")}:::\n`;
	const save = async (root: string, body: string, passingScore?: number) => {
		await writeFile(join(root, "lesson.prax"), page(body));
		await writeFile(join(root, "praxity.json"), JSON.stringify({ export: { passingScore } }));
		await persistFixtureIdentity(root);
	};
	const hiding = async (root: string, ...options: string[]) => {
		const results = [await exported(root, ...options), ...(await inspected(root))];
		return results.map(({ exitCode, output }) => {
			expect(exitCode).toBe(0);
			return (output.warnings ?? []).filter(
				({ code }: { code: string }) => code === "scored-question-hidden",
			);
		});
	};

	it.each([
		["the question", rating + question("quiz") + rule("hide @quiz"), [1]],
		[
			"its section",
			`${rating}## Part {name=part}\n\n${question("quiz")}${rule("hide @part")}`,
			[1],
		],
		[
			"the accordion around it",
			`${rating}::: accordion {name=panels}\n:: Panel\n${question("quiz")}:::\n${rule("hide @panels")}`,
			[1],
		],
		[
			"two questions, in one rule",
			rating + question("quiz") + question("other") + rule("hide @quiz, @other"),
			[1],
		],
		[
			"the question, in two rules",
			rating + question("quiz") + rule("hide @quiz") + rule("hide @quiz"),
			[1, 2],
		],
		[
			"the question, when a rule can show the heading above it",
			`${rating}## Part {name=part}\n\n${question("quiz")}${rule("hide @quiz")}${rule("show @part")}`,
			[1],
		],
		[
			"its section, but not when a rule can show the question or its heading again",
			`${rating}## Part {name=part}\n\n${question("quiz")}${rule("hide @part")}${rule("show @quiz")}\n## More {name=more}\n\n${question("other")}${rule("hide @more")}${rule("show @more")}`,
			[],
		],
		["every scored question of a group", rating + group + rule("hide @first, @second"), [1]],
		[
			"every scored question of a group, in two rules",
			rating + group + rule("hide @first") + rule("hide @second"),
			[1],
		],
		["one scored question of a group", rating + group + rule("hide @first"), []],
		["a group's heading, not its questions", rating + group + rule("hide @check"), []],
		[
			"an optional question and one without a score",
			rating +
				question("quiz") +
				question("extra", "scored required=false") +
				question("poll", "") +
				rule("hide @extra, @poll"),
			[],
		],
	])(
		"export and inspect warn once per rule, and once per group, about %s",
		async (_name, body, expected) => {
			const root = await course({ "lesson.prax": "" });
			await save(root, body, 0.8);
			const rules = page(body)
				.split("\n")
				.flatMap((text, index) => (text === "::: rule" ? [index + 1] : []));
			for (const warnings of await hiding(root))
				expect(warnings.map(({ line }: { line: number }) => line)).toEqual(
					expected.map((number) => rules[number - 1]),
				);
		},
	);

	it.each([
		[
			"question",
			question("quiz"),
			"hide @quiz",
			"show @quiz",
			"The rule on line 14 can hide the question at lesson.prax:10, which the pass mark needs",
			"La règle de la ligne 14 peut masquer la question à lesson.prax:10, dont le seuil de réussite a besoin",
		],
		[
			"question in an accordion",
			`::: accordion {name=panels}\n:: Panel\n${question("quiz")}:::\n`,
			"hide @panels",
			"show @panels",
			"The rule on line 17 can hide the question at lesson.prax:12, which the pass mark needs",
			"La règle de la ligne 17 peut masquer la question à lesson.prax:12, dont le seuil de réussite a besoin",
		],
		[
			"group",
			group,
			"hide @first, @second",
			"show @first, @second",
			"The rule on line 24, alone or with other rules on its page, can hide every scored question in the group at lesson.prax:10. The pass mark needs an answer to one of them",
			"La règle de la ligne 24, seule ou avec d’autres règles de sa page, peut masquer toutes les questions notées du groupe à lesson.prax:10. Le seuil de réussite a besoin d’une réponse à l’une d’elles",
		],
	])(
		"each way out in the warning about a %s clears it",
		async (_name, body, hide, show, en, fr) => {
			const root = await course({ "lesson.prax": "" });
			const hidden = rating + body + rule(hide);
			await save(root, hidden, 0.8);
			for (const [language, message] of [
				["en", en],
				["fr", fr],
			]) {
				const [[warning]] = await hiding(root, "--lang", language);
				expect(warning).toMatchObject({ severity: "warning", file: "lesson.prax", message });
			}
			await save(root, hidden + rule(show), 0.8);
			expect(await hiding(root)).toEqual([[], [], []]);
			await save(root, hidden);
			expect(await hiding(root)).toEqual([[], [], []]);
		},
	);
});

describe("gates that no answer can open", () => {
	const gate = (condition: string) =>
		page(`::: rule\nif: ${condition}\nthen: disableCompletion\n:::`);
	const first = page("::: choice Question? {name=ready}\n(x) Yes\n( ) No\n:::");

	it.each([
		["unknown-logic-name", "@nosuch.isCompleted isNot true"],
		["logic-block-other-page", "@ready.isCompleted isNot true"],
	])("refuses a course with %s, and exports one of its lessons", async (code, condition) => {
		const root = await course({ "first.prax": first, "second.prax": gate(condition) });
		for (const { exitCode, output } of [await exported(root), ...(await inspected(root))]) {
			expect(exitCode).toBe(1);
			expect(output.error).toMatchObject({
				code,
				diagnostics: [{ code, file: "second.prax", line: 7 }],
			});
		}
		const single = exportProject({
			manifestPolicy: "write",
			projectDir: root,
			format: "html",
			exportAssetsDir: runtime.exportAssetsDir,
			scope: "lesson",
			lessonFilename: "second.prax",
			fallbackCompletionThreshold: 0.8,
			enforceAccessibility: true,
		});
		expect((await single).authorWarnings).toMatchObject([{ code: "unknown-logic-name" }]);
	});

	it("doesn't check gates in a lesson that course.yaml doesn't list", async () => {
		const root = await course({
			"first.prax": first,
			"unlisted.prax": gate("@ready.isCompleted isNot true"),
		});
		expect((await run("identity", "init", root)).exitCode).toBe(0);
		for (const { exitCode, stderr } of [await exported(root), ...(await inspected(root))])
			expect(exitCode, stderr).toBe(0);
	});

	const note = "::: note Tip {name=tips}\nText\n:::\n";
	const mistakes = page(
		`${note}::: rule\nif: @tips.isCompleted isNot true\nthen: disableCompletion because "Wait."\n:::\n::: rule\nif: go is 1\nthen: require @tips\n:::`,
	);
	const checklist = page("::: checklist {name=tips}\n- [ ] Task\n:::");

	it.each([
		[
			"en",
			"unlisted.prax isn’t listed in course.yaml, so this doesn’t stop the export. Fix it before you add the lesson to the course.",
		],
		[
			"fr",
			"unlisted.prax n’est pas dans la liste de course.yaml : ce problème n’empêche donc pas l’exportation. Corrigez-le avant d’ajouter la leçon au cours.",
		],
	])(
		"exports a course with rule mistakes in an unlisted lesson, and inspect warns in %s",
		async (lang, hint) => {
			const root = await course({ "first.prax": checklist, "unlisted.prax": mistakes });
			expect((await run("identity", "init", root)).exitCode).toBe(0);
			const refusal = await exported(root, "--lang", lang);
			expect(refusal.exitCode, refusal.stderr).toBe(0);
			for (const schema of ["0", "1"]) {
				const { exitCode, output, stderr } = await run(
					"inspect",
					root,
					"--schema",
					schema,
					"--lang",
					lang,
				);
				expect(exitCode, stderr).toBe(0);
				const warnings = output.warnings.filter(
					({ file }: { file?: string }) => file === "unlisted.prax",
				);
				expect(warnings).toMatchObject([
					{ code: "unknown-block-field", severity: "warning", line: 10, hint },
					{ code: "require-not-completable", severity: "warning", line: 15, hint },
				]);
			}
		},
	);

	it("refuses rule mistakes in a listed lesson when an unlisted one has a block of that name", async () => {
		const root = await course({ "first.prax": mistakes, "unlisted.prax": checklist });
		for (const { exitCode, output } of [await exported(root), ...(await inspected(root))]) {
			expect(exitCode).toBe(1);
			expect(output.error.diagnostics).toMatchObject([
				{ code: "unknown-block-field", file: "first.prax" },
				{ code: "require-not-completable", file: "first.prax" },
			]);
		}
	});

	it("only warns about a missing name while a listed lesson is missing", async () => {
		const root = await course({
			"first.prax": first,
			"second.prax": gate("@nosuch.isCompleted isNot true"),
		});
		await rm(join(root, "first.prax"));
		for (const { exitCode, output, stderr } of await inspected(root)) {
			expect(exitCode, stderr).toBe(0);
			expect(output.warnings).toContainEqual(
				expect.objectContaining({ code: "unknown-logic-name", file: "second.prax" }),
			);
		}
	});
});

describe("other reasons export refuses a lesson", () => {
	it.each(publication)("inspect reports $name", async (sample) => {
		const root = await course({ "lesson.prax": page(sample.body) }, sample.manifest);
		if (sample.config) {
			await writeFile(join(root, "praxity.json"), sample.config);
		}
		await persistFixtureIdentity(root);
		const refusal = await exported(root);
		expect(refusal.exitCode).toBe(1);
		expect(refusal.output.error.message).toContain(sample.message);
		for (const { exitCode, output } of await inspected(root)) {
			expect(exitCode).toBe(1);
			expect(output.error.message).toContain(sample.message);
			expect(
				(output.error.diagnostics ?? []).map(({ code, line }: { code: string; line: number }) => ({
					code,
					line,
				})),
			).toEqual(sample.expected);
		}
	});

	it.each([
		[
			"en",
			(name: string) =>
				`Guided slides can’t use variables. Remove "${name}" from the lesson’s variables, or remove moduleDeck from course.yaml to publish the course as pages.`,
			(title: string) =>
				`Guided slides can’t use rules, conditions or buttons with an action other than a link. Remove them from the page "${title}", or remove moduleDeck from course.yaml to publish the course as pages.`,
		],
		[
			"fr",
			(name: string) =>
				`Les diapositives guidées n’acceptent pas les variables. Retirez «\u00a0${name}\u00a0» des variables de la leçon, ou retirez moduleDeck de course.yaml pour publier le cours en pages.`,
			(title: string) =>
				`Les diapositives guidées n’acceptent ni les règles, ni les conditions, ni les boutons dont l’action n’est pas un lien. Retirez-les de la page «\u00a0${title}\u00a0», ou retirez moduleDeck de course.yaml pour publier le cours en pages.`,
		],
	] as const)(
		"names in %s every variable, rule and condition that guided slides can't use, and accepts them on pages",
		async (locale, variable, logic) => {
			const rule = "::: rule\nif: score > 1\nthen: set tries = 2\n:::\n";
			const source = `---\ntitle: Lesson\nvariables:\n  score: 0\n  tries: 1\n---\n# One\n\n${rule}\n${rule}\n# Two\n\n::: accordion\n:: Item\n::: note Tip {visible="score > 1"}\nText.\n:::\n:::\n`;
			const deck = `locale: ${locale}\nmoduleDeck: true\n`;
			const root = await course({ "lesson.prax": source }, deck);
			await persistFixtureIdentity(root);
			const { output } = await exported(root);
			expect(output.error.message.split("\n")).toEqual([
				variable("score"),
				variable("tries"),
				logic("One"),
				logic("Two"),
			]);
			for (const { output } of await inspected(root))
				expect(
					output.error.diagnostics.map(({ line, message }: { line: number; message: string }) => ({
						line,
						message,
					})),
				).toEqual([
					{ line: 1, message: variable("score") },
					{ line: 1, message: variable("tries") },
					{ line: 9, message: logic("One") },
					{ line: 14, message: logic("One") },
					{ line: 23, message: logic("Two") },
				]);
			const manifest = join(root, "course.yaml");
			await writeFile(
				manifest,
				(await readFile(manifest, "utf8")).replace("moduleDeck: true\n", ""),
			);
			expect((await exported(root)).exitCode).toBe(0);
		},
	);

	it.each([
		["a variable nobody declares", "ready isNot true"],
		["a block nobody published", "@absent.isCompleted isNot true"],
		["a block on another page", "@list.isCompleted isNot true"],
	])(
		"refuses guided slides with one message when a rule blocks Next until %s",
		async (_, condition) => {
			const source = `# One\n\n::: rule\nif: ${condition}\nthen: disableCompletion because "Wait."\n:::\n\n# Two\n\n::: checklist {name=list}\n- [ ] Read it\n:::\n`;
			const root = await course({ "lesson.prax": source }, "moduleDeck: true\n");
			await persistFixtureIdentity(root);
			const message =
				'Guided slides can’t use rules, conditions or buttons with an action other than a link. Remove them from the page "One", or remove moduleDeck from course.yaml to publish the course as pages.';
			const html = await exported(root);
			expect(html.exitCode).toBe(1);
			expect(html.output.error.message).toBe(message);
			const pdf = ["--format", "pdf", "--output", join(root, "course.pdf")];
			expect((await run("export", root, ...pdf)).exitCode).toBe(1);
			for (const { exitCode, output } of await inspected(root)) {
				expect(exitCode).toBe(1);
				expect(output.error.diagnostics).toMatchObject([{ line: 3, message }]);
			}
		},
	);

	it("refuses a hidden item in web exports only, and warns about it in an unlisted lesson", async () => {
		const hidden = page("::: tabs\n:: First\nText\n:: Second {hide}\nText\n:::");
		const root = await course({ "lesson.prax": hidden });
		await persistFixtureIdentity(root);
		const as = (format: string) =>
			run(
				"export",
				root,
				"--format",
				format,
				"--output",
				join(root, `${format}.${format === "pdf" ? "pdf" : "zip"}`),
			);
		for (const format of ["html", "scorm-1.2", "scorm-2004"])
			expect((await as(format)).output.error.code).toBe("item-visibility");
		expect((await as("pdf")).output.error?.code).not.toBe("item-visibility");
		const draft = await course({ "lesson.prax": page("Text"), "unlisted.prax": hidden });
		await persistFixtureIdentity(draft);
		expect((await exported(draft)).exitCode).toBe(0);
		for (const { exitCode, output } of await inspected(draft)) {
			expect(exitCode).toBe(0);
			expect(output.warnings).toContainEqual(
				expect.objectContaining({ code: "item-visibility", file: "unlisted.prax", line: 9 }),
			);
		}
	});

	it("refuses a hidden float in PDF exports too", async () => {
		const root = await course({
			"lesson.prax": page("::: float {side=left hide}\n![Boat](/assets/boat.png)\n\nText\n:::"),
		});
		await persistFixtureIdentity(root);
		const pdf = await run("export", root, "--format", "pdf", "--output", join(root, "course.pdf"));
		expect(pdf.output.error).toMatchObject({
			code: "item-visibility",
			diagnostics: [{ file: "lesson.prax", line: 6 }],
		});
	});

	it("inspect names each missing file and the file that asks for it", async () => {
		const video = "::: video /assets/tour.mp4 {captions=/assets/tour.vtt}\ntranscript: Tour\n:::";
		const root = await course(
			{
				"first.prax": page(`${video}\n\n::: dialogue\n- Ana: Hello\n:::`),
				"second.prax": page("Open assets/tour.vtt, /assets/tour.vtt or assets/ana.png."),
				"third.prax": page(
					`::: accordion\n:: One\n${video}\n:::\n\n::: video /assets/lab.mp4 {captions=/assets/my%20lab.vtt}\ntranscript: Lab\n:::`,
				),
			},
			"cast:\n  ana:\n    name: Ana\n    avatar: assets/ana.png\n",
		);
		await mkdir(join(root, "assets"));
		await writeFile(join(root, "assets/my lab.vtt"), "WEBVTT\n");
		await persistFixtureIdentity(root);
		const refusal = await exported(root);
		expect(refusal.exitCode).toBe(1);
		expect(refusal.output.error.message).toBe("Missing caption asset: /assets/tour.vtt");
		for (const [locale, hint] of [
			["en", "Export stops until you add the file"],
			["fr", "L’exportation s’arrête tant que"],
		])
			for (const schema of ["0", "1"]) {
				const { exitCode, output } = await run(
					"inspect",
					root,
					"--schema",
					schema,
					"--lang",
					locale,
				);
				expect(exitCode).toBe(0);
				const missing = output.warnings.filter(
					({ code }: { code: string }) => code === "required-asset-missing",
				);
				expect(missing).toMatchObject([
					{ file: "first.prax", message: expect.stringContaining("/assets/tour.vtt") },
					{ file: "third.prax", message: expect.stringContaining("/assets/tour.vtt") },
					{ file: "course.yaml", message: expect.stringContaining("assets/ana.png") },
				]);
				for (const warning of missing) {
					expect(warning).not.toHaveProperty("line");
					expect(warning.hint).toContain(hint);
				}
			}
	});

	it.each([
		{ name: "course.yaml", lesson: "", manifest: "logo.png", file: "course.yaml" },
		{ name: "the first lesson", lesson: "logo.png", manifest: "", file: "first.prax" },
	])("inspect names $name when it asks for a missing logo", async ({ lesson, manifest, file }) => {
		const brand = (logo: string) =>
			logo ? `design:\n  brand:\n    logoUrl: ${logo}\n    logoDarkUrl: dark.png\n` : "";
		const root = await course(
			{
				"first.prax": `---\ntitle: Lesson\n${brand(lesson)}---\n# Page\n\n![Our logo](/assets/logo.png)\n`,
				"second.prax": page("![Our logo](/assets/logo.png)"),
			},
			brand(manifest),
		);
		await mkdir(join(root, "assets"));
		await writeFile(join(root, "assets/logo.png"), "image");
		await persistFixtureIdentity(root);
		expect((await exported(root)).output.error.message).toContain("logo asset: logo.png");
		for (const { exitCode, output } of await inspected(root)) {
			expect(exitCode).toBe(0);
			expect(output.warnings).toMatchObject([
				{ code: "required-asset-missing", file, message: expect.stringContaining(" logo.png") },
				{ code: "required-asset-missing", file, message: expect.stringContaining(" dark.png") },
			]);
		}
	});

	it("inspect names the lesson when its own cast asks for a missing avatar", async () => {
		const dialogue = "::: dialogue\n- Ana: Hello\n:::";
		const cast = (file: string) => `cast:\n  ana:\n    name: Ana\n    avatar: assets/${file}\n`;
		const root = await course(
			{
				"first.prax": page(dialogue),
				"second.prax": `---\ntitle: Lesson\n${cast("local.png")}---\n# Page\n\n${dialogue}\n`,
			},
			cast("ana.png"),
		);
		await persistFixtureIdentity(root);
		expect((await exported(root)).exitCode).toBe(1);
		for (const { output } of await inspected(root))
			expect(
				output.warnings.sort((a: { file: string }, b: { file: string }) =>
					a.file.localeCompare(b.file),
				),
			).toMatchObject([
				{ file: "course.yaml", message: expect.stringContaining("assets/ana.png") },
				{ file: "second.prax", message: expect.stringContaining("assets/local.png") },
			]);
	});

	it("inspect warns when export can't read the assets folder", async () => {
		const root = await course({ "lesson.prax": page("Text") });
		await mkdir(join(root, "assets"));
		await symlink("gone.png", join(root, "assets/link.png"));
		await persistFixtureIdentity(root);
		expect((await exported(root)).exitCode).toBe(1);
		for (const { exitCode, output, stderr } of await inspected(root)) {
			expect(exitCode).toBe(0);
			expect(output.warnings).toMatchObject([{ code: "assets-unreadable", file: "assets" }]);
			expect(stderr).toContain("Look for a broken link");
		}
	});

	it.each([
		["avatar", "cast:\n  ana:\n    name: Ana\n    avatar: images/ana.png\n", "images/ana.png"],
		["logo", "design:\n  brand:\n    logoUrl: images/logo.png\n", "images/logo.png"],
		[
			"encoded logo",
			"design:\n  brand:\n    logoUrl: /assets/my%20logo.png\n",
			"/assets/my%20logo.png",
		],
		[
			"remote logo",
			"design:\n  brand:\n    logoUrl: https://example.org/logo.png\n",
			"https://example.org/logo.png",
		],
	])("inspect warns about a file export can't use: %s", async (_name, manifest, asset) => {
		const root = await course({ "lesson.prax": page("::: dialogue\n- Ana: Hello\n:::") }, manifest);
		for (const folder of ["images", "assets"]) await mkdir(join(root, folder));
		for (const file of ["images/ana.png", "images/logo.png", "assets/my logo.png"])
			await writeFile(join(root, file), "image");
		await persistFixtureIdentity(root);
		expect((await exported(root)).output.error.message).toContain(asset);
		for (const { exitCode, output, stderr } of await inspected(root)) {
			expect(exitCode).toBe(0);
			expect(output.warnings).toContainEqual(
				expect.objectContaining({
					code: "required-asset-missing",
					file: "course.yaml",
					message: expect.stringContaining(asset),
				}),
			);
			expect(stderr).toContain(asset);
		}
	});

	it("inspect names a missing lesson instead of blaming the pass mark", async () => {
		const root = await course({ "lesson.prax": page("Text") });
		await writeFile(
			join(root, "course.yaml"),
			"title: Course\nlessons: [lesson.prax, quiz.prax]\n",
		);
		await writeFile(join(root, "praxity.json"), '{"export":{"passingScore":0.8}}');
		for (const { exitCode, output } of await inspected(root)) {
			expect(exitCode).toBe(0);
			expect(output.warnings).toMatchObject([
				{ code: "lesson-missing", message: expect.stringContaining("quiz.prax") },
			]);
		}
	});

	it("inspect names a missing lesson instead of calling its glossary term undefined", async () => {
		const root = await course({ "lesson.prax": page("Wear [PPE]{}.") });
		await writeFile(
			join(root, "course.yaml"),
			"title: Course\nlessons: [lesson.prax, rule.prax]\n",
		);
		await writeFile(join(root, "rules.prax"), page("[PPE]{Protective gear}."));
		for (const { exitCode, output } of await inspected(root)) {
			expect(exitCode).toBe(0);
			expect(output.warnings).toMatchObject([
				{ code: "lesson-missing", message: expect.stringContaining("rule.prax") },
			]);
		}
	});

	it("export keeps the practice code when another lesson uses the old format", async () => {
		const root = await course({
			"old.prax": "# Old lesson\n\n## Question\nas: choice\n\n(x) Yes\n( ) No\n",
			"lesson.prax": page("::: choice Question? {attempts=-1}\n(x) Yes\n( ) No\n:::"),
		});
		expect((await exported(root)).output.error.code).toBe("choice-invalid-attempts");
	});

	it("inspect reports narration on a highlight activity, and warns about narration without a block", async () => {
		const root = await course(
			{
				"lesson.prax": page(
					"::: highlight Title\n:: Passage {key=true}\n:: Other\n:::\n\nA closing paragraph.",
				),
			},
			"narrationEnabled: true\n",
		);
		await persistFixtureIdentity(root);
		const { identity, lessons } = await resolveLessonSources(root);
		const read = lessons.get("lesson.prax");
		const highlight = [...(read?.spans ?? [])].find(([, span]) => span.startLine === 5)?.[0];
		const narrate = (target: { id?: string; role: string }) =>
			writeFile(
				join(root, "narration.yaml"),
				JSON.stringify({
					version: 2,
					courseId: identity.course.courseId,
					lessons: { [identity.snapshots[0].lessonId]: { segments: [{ target, script: "Hi" }] } },
				}),
			);
		await narrate({ id: highlight, role: "body" });
		expect((await exported(root)).output.error.code).toBe("highlight-narration-unsupported");
		for (const { exitCode, output } of await inspected(root)) {
			expect(exitCode).toBe(1);
			expect(output.error).toMatchObject({
				code: "highlight-narration-unsupported",
				diagnostics: [{ file: "lesson.prax", line: 6, block: { type: "highlight", line: 6 } }],
			});
		}
		await narrate({ id: "00000000-0000-4000-8000-000000000000", role: "body" });
		expect((await exported(root)).exitCode).toBe(1);
		for (const { exitCode, output } of await inspected(root)) {
			expect(exitCode).toBe(0);
			expect(output.warnings).toContainEqual(
				expect.objectContaining({ code: "ENARRATIONUNLINKED", file: "lesson.prax" }),
			);
		}
	});

	it("accounts for every accessibility rule that blocks export", () => {
		expect(Object.keys(accessibility).sort()).toEqual(
			Object.entries(RULE_METADATA)
				.filter(([, { exportPolicy }]) => exportPolicy === "block")
				.map(([rule]) => rule)
				.sort(),
		);
	});

	it.each(
		Object.entries(accessibility).flatMap(([rule, sample]) =>
			typeof sample === "string" ? [] : [{ rule, ...sample }],
		),
	)("inspect warns about $rule in both languages", async ({ rule, line, body }) => {
		const root = await course({ "lesson.prax": page(body) });
		await mkdir(join(root, "assets"));
		await writeFile(join(root, "assets/my signal.gif"), signalGif(5));
		await persistFixtureIdentity(root);
		const refusal = await exported(root);
		expect(refusal.exitCode).toBe(1);
		expect(refusal.output.error.details.issues).toMatchObject([{ rule }]);
		for (const locale of ["en", "fr"] as const) {
			const messages = JSON.parse(
				await readFile(
					resolve(import.meta.dirname, `../../shared/messages/${locale}.json`),
					"utf8",
				),
			).a11yAudit.rules[rule];
			const stopped = await exported(root, "--lang", locale);
			expect(stopped.output.error.details.issues).toMatchObject([
				{ rule, file: "lesson.prax", line, message: expect.stringContaining(messages.description) },
			]);
			expect(stopped.stderr).toContain(`lesson.prax:${line}: `);
			expect(stopped.stderr).toContain(messages.description);
			for (const schema of ["0", "1"]) {
				const { exitCode, output } = await run(
					"inspect",
					root,
					"--schema",
					schema,
					"--lang",
					locale,
				);
				expect(exitCode).toBe(0);
				expect(output.warnings).toEqual([
					{
						code: rule,
						severity: "warning",
						file: "lesson.prax",
						line,
						message: messages.title,
						hint: messages.description,
					},
				]);
			}
		}
	});
});
