import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { compilePage, createCourseContext } from "@praxity/export-pipeline";
import { collectGlossaryTerms } from "@praxity/export-pipeline/glossary-page";
import { buildCoursePdfSource } from "@praxity/format-renderers/pipelines/course-pdf";
import {
	choiceContentSignature,
	choiceInteractionReport,
} from "@praxity/shared-blocks/assessment-choice";
import { optionReport } from "@praxity/shared-blocks/assessment-content";
import { categorizeItems } from "@praxity/shared-blocks/assessment-saved-state";
import { preparePageFootnotes } from "@praxity/shared-blocks/page-footnotes";
import type {
	AssessmentBlockData,
	ChoiceResponse,
	PraxityBlock,
} from "@praxity/shared-blocks/types";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import { runPraxityCli } from "../cli";
import { buildCourseExportInput } from "../export/build-export-input-from-project";
import { resolveLessonSources } from "../lesson-source";

let root: string;
beforeEach(async () => {
	root = await mkdtemp(path.join(os.tmpdir(), "praxity-glossary-mentions-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

const definingLesson = "# Rules\n\nWear [PPE]{Protective gear} on site.\n";
const questions = `::: choice Which [PPE]{} fits? {scored}
Pick your [PPE]{}.
(x) Use [PPE]{} always
feedback: Yes, [PPE]{} fits.
( ) **Bold** [PPE]{}
( ) None
:::

::: order Put in order
1. Wear [PPE]{}
2. Start
:::

::: match Match them
- Hold [PPE]{} -> Uses [PPE]{}
- Tools -> Uses hands
:::

::: categorize Sort them
:: Safe [PPE]{}
- Item [PPE]{}
:: Unsafe
- Bare hands
:::

::: matrix Rate them
1. Low [PPE]{}
2. High
- Row [PPE]{}
:::

::: fill-blank Complete it
Wear [PPE]{} in the {lab}.
:::

::: rating Rate your [PPE]{}
1. Poor [PPE]{}
2. Good
:::
`;
const slider = `
::: comparison {layout=slider}
:: Before [PPE]{}
![Photo [PPE]{}](https://example.com/a.png)
:: After
![Photo](https://example.com/b.png)
:::
`;
const mentioningLesson = `# Practice [PPE]{}

Body [PPE]{} and code \`[PPE]{}\`.

- List [PPE]{}

| Head [PPE]{} | Other |
| --- | --- |
| Cell [PPE]{} | x |

::: note Note [PPE]{}
Text.
:::

::: accordion
:: Panel [PPE]{}
Text.
:::

::: columns
:: Column [PPE]{}
Text.
:: Other
Text.
:::

::: cards Deck [PPE]{}
:: Card [PPE]{}
Text.
:: Second
Text.
:::

::: dialogue
caption: Caption [PPE]{}
- ann: Said [PPE]{}
:::

::: checklist Tasks [PPE]{}
- [ ] Task [PPE]{}
:::

::: button [Go [PPE]{}](https://example.com)
:::

::: quote
Quoted.
speaker: Speaker [PPE]{}
:::

${questions}`;

async function course(lessons: Record<string, string>, locale = "en") {
	await writeFile(
		path.join(root, "course.yaml"),
		`title: Course\nlocale: ${locale}\ncast:\n  ann: {name: Ann}\nlessons: [${Object.keys(lessons).join(", ")}]\n`,
	);
	for (const [file, source] of Object.entries(lessons))
		await writeFile(path.join(root, file), source);
	await persistFixtureIdentity(root);
}

const input = (patch: Partial<Parameters<typeof buildCourseExportInput>[0]> = {}) =>
	buildCourseExportInput({
		projectDir: root,
		scope: "course",
		completionThreshold: 0,
		inheritWorkspaceSettings: false,
		viewerVersionPath: path.join(root, "viewer-version.json"),
		...patch,
	});

async function pageDocument(index: number) {
	const context = await createCourseContext(await input());
	const page = context.pages[index];
	return new JSDOM(compilePage(context, page.id).html).window.document;
}

const definition = " (Protective gear)";
const definedText = [
	"Practice PPE",
	"Body PPE",
	"List PPE",
	"Head PPE",
	"Cell PPE",
	"Note PPE",
	"Deck PPE",
	"Card PPE",
	"Column PPE",
	"Caption PPE",
	"Said PPE",
	"Tasks PPE",
	"Which PPE",
	"Pick your PPE",
	"Rate your PPE",
];
const labels = [
	"Panel PPE",
	"Task PPE",
	"Go PPE",
	"Speaker PPE",
	"Use PPE",
	"Bold PPE",
	"Wear PPE",
	"Hold PPE",
	"Uses PPE",
	"Safe PPE",
	"Item PPE",
	"Low PPE",
	"Row PPE",
	"Poor PPE",
	"Before PPE",
];

it("defines a term from another lesson in page text and shows only the term in labels", async () => {
	await course({ "practice.prax": mentioningLesson + slider, "rules.prax": definingLesson });
	const { body } = await pageDocument(0);
	const text = body.textContent ?? "";
	expect(definedText.filter((entry) => !text.includes(entry + definition))).toEqual([]);
	expect(labels.filter((entry) => !text.includes(entry))).toEqual([]);
	expect(labels.filter((entry) => text.includes(entry + definition))).toEqual([]);
	expect(body.innerHTML).toContain('alt="Photo PPE"');
	const { pages } = await createCourseContext(await input());
	expect(pages[0]).toMatchObject({ title: "Practice PPE", slug: "practice-ppe" });
	expect(text.split("[PPE]{}")).toHaveLength(2);
	expect(text).toContain("code [PPE]{}");
	expect(
		body.querySelectorAll(
			'[aria-label*="]{"], [alt*="]{"], [title*="]{"], [aria-label*="Protective"]',
		),
	).toHaveLength(0);
});

it("prints the definition in page text and only the term in labels", async () => {
	await course({ "practice.prax": mentioningLesson, "rules.prax": definingLesson });
	const { preparedLessons, locale } = await input({ preparePdf: true, loadAssets: false });
	const { typstSource } = buildCoursePdfSource({
		title: "Course",
		locale,
		lessons: preparedLessons ?? [],
	});
	const plain = typstSource
		.replaceAll(/#(?:text|strong|emph)\[|\\/g, "")
		.replaceAll(/#"([^"]*)"/g, "$1");
	const following = (entry: string) =>
		[...plain.matchAll(new RegExp(`${entry}(.{0,30})`, "gs"))].map(([, after]) => after);
	for (const entry of ["Body PPE", "Cell PPE", "Note PPE", "Which PPE", "Rate your PPE"])
		expect(following(entry).join()).toContain("Protective gear");
	for (const entry of ["Use PPE", "Uses PPE", "Item PPE", "Row PPE", "Panel PPE", "Safe PPE"]) {
		expect(following(entry)).not.toEqual([]);
		expect(following(entry).join()).not.toContain("Protective gear");
	}
	expect(plain.split("[PPE]{}")).toHaveLength(2);
});

const reportOption = (option: ChoiceResponse["options"][number]) => ({
	id: option.id,
	...optionReport(option as unknown as Record<string, unknown>),
});
function assessments(blocks: PraxityBlock[]) {
	return blocks
		.filter((block) => block.type === "assessment")
		.map((block) => block.data as unknown as AssessmentBlockData);
}

it("keeps what learners saved and what the LMS receives", async () => {
	await course({ "practice.prax": mentioningLesson, "rules.prax": definingLesson });
	const read = await input();
	const context = await createCourseContext(read);
	const [choice] = assessments(context.normalizedCourse.content.flatMap((page) => page.blocks));
	if (choice.response.type !== "choice") throw new Error("Expected a choice");
	for (const [index, option] of choice.response.options.entries()) option.id = `option-${index}`;
	expect(choiceContentSignature(choice, false)).toBe("s96:Nl67_ZKR7BNtodmQ");
	expect(
		choiceInteractionReport(
			choice.response.options.map(reportOption),
			new Set(["option-0", "option-1"]),
			"en",
		).responseText,
	).toBe("use-ppe-always[,]bold-ppe");
	const [, , match, categorize] = assessments(read.blocks);
	expect(match.response.type === "matching" && match.response.pairs[0].correctMatch).toBe(
		"Uses PPE",
	);
	expect(
		categorize.response.type === "categorize" &&
			categorizeItems(categorize.response.categories).map(({ key }) => key),
	).toEqual(['["Item PPE",0]', '["Bare hands",0]']);
	const [boundary] = read.blocks;
	expect(JSON.stringify(boundary.data._narrationSegments)).not.toContain("Protective gear");
});

it("keeps the identity of every block and answer when a mention gains its definition", async () => {
	await course({ "practice.prax": mentioningLesson, "rules.prax": definingLesson });
	const { lessons } = await resolveLessonSources(root);
	const ids = (blocks: unknown) =>
		[...JSON.stringify(blocks).matchAll(/"(?:id|matchId|itemIds)":(\[[^\]]*\]|"[^"]*")/g)].map(
			([entry]) => entry,
		);
	const expected = [...lessons.values()].flatMap((read) => ids(read.blocks));
	expect(expected.length).toBeGreaterThan(40);
	const { blocks } = await input();
	expect(
		ids(
			blocks.map(({ data, ...block }) => ({ ...block, data: { ...data, _narrationSegments: [] } })),
		).filter((id) => expected.includes(id)),
	).toEqual(expected);
});

it("keeps the footnote numbers inside saved answers", async () => {
	const lesson = (term: string) => `# Practice

::: note Note ${term} @source{Title note.}
Text @source{Body note.}
:::

::: choice Which one?
(x) Use \\*mask\\* ${term} @source{Option note.}
( ) Take ${term} @source{Literal note.}
:::

::: match Pair
- ${term} -> Uses hands @source{Match note.}
- Tools -> Uses gloves
:::

::: categorize Sort
:: Safe
- Clean ${term}
- Helmet @source{Helmet note.}
:: Unsafe
- Bare hands
:::
`;
	for (const [term, name] of [
		["[PPE]{}", "ppe"],
		["[PPE]{Protective gear}", "ppe-protective-gear"],
	]) {
		await course({ "practice.prax": lesson(term), "rules.prax": definingLesson });
		const { blocks } = await input();
		const prepared = preparePageFootnotes(blocks, "page", {
			footnote: "Footnote",
			footnotes: "Footnotes",
		});
		const [choice, match, categorize] = assessments(prepared);
		const number = (index: number) =>
			`<sup class="praxity-footnote-ref"><span class="praxity-sr-only">Footnote </span>[${index}]</sup>`;
		if (
			choice.response.type !== "choice" ||
			match.response.type !== "matching" ||
			categorize.response.type !== "categorize"
		)
			throw new Error("Expected a choice, a match and a categorize question");
		expect(match.response.pairs[0].correctMatch).toBe(`Uses hands ${number(3)}`);
		expect(categorizeItems(categorize.response.categories)[1].key).toBe(
			JSON.stringify([`Helmet ${number(4)}`, 0]),
		);
		expect(
			choiceInteractionReport(
				choice.response.options.map(reportOption),
				new Set([choice.response.options[0].id]),
				"en",
			).responseText,
		).toBe(`use-mask-${name}-footnote-2`);
		expect(JSON.stringify(prepared.at(-1)?.data.content).match(/<li>/g)).toHaveLength(4);
	}
});

const runtime = { appVersion: "0.2.0", exportAssetsDir: "/studio/export-assets" };
it.each([
	[
		"en",
		"undefined-glossary-term",
		"practice.prax:3:11",
		'No lesson in this course defines "ppe". Define it once as [ppe]{its definition}, or remove the braces after it. Spelling and capital letters must match.',
		"Wear [PPE]{Protective gear}.",
	],
	[
		"fr",
		"undefined-glossary-term",
		"practice.prax:3:11",
		"Aucune leçon de ce cours ne définit « ppe ». Définissez ce terme une fois avec [ppe]{sa définition}, ou retirez les accolades qui le suivent. L’orthographe et les majuscules doivent correspondre.",
		"Wear [PPE]{Protective gear}.",
	],
	[
		"en",
		"conflicting-glossary-definitions",
		"rules.prax:3:6",
		'"ppe" already has a different definition at practice.prax:5. Keep one definition and write [ppe]{} everywhere else.',
		"Wear [ppe]{Other gear}.",
	],
	[
		"fr",
		"conflicting-glossary-definitions",
		"rules.prax:3:6",
		"« ppe » a déjà une définition différente à practice.prax:5. Gardez une seule définition et écrivez [ppe]{} partout ailleurs.",
		"Wear [ppe]{Other gear}.",
	],
] as const)(
	"refuses in %s with %s, naming the lesson, line and term",
	async (locale, code, location, message, rules) => {
		const conflict = code === "conflicting-glossary-definitions";
		await course(
			{
				"practice.prax": `# Practice\n\nBring the [ppe]{}.\n${conflict ? "\nMy [ppe]{Protective gear}.\n" : ""}`,
				"rules.prax": `# Rules\n\n${rules}\n`,
			},
			locale,
		);
		const error = `${location}: ${code}: ${message}`;
		for (const scope of ["course", "lesson"] as const)
			await expect(input({ scope, adviceLocale: locale })).rejects.toMatchObject({
				code,
				message: error,
			});
		for (const args of [
			["inspect", root],
			["inspect", root, "--schema", "1"],
		]) {
			const result = await runPraxityCli([...args, "--lang", locale], runtime);
			expect(result.exitCode).toBe(1);
			expect(result.stderr).toContain(error);
			expect(JSON.parse(result.stdout).error).toMatchObject({ code, diagnostics: [{ message }] });
		}
	},
);

it("refuses two definitions in one lesson, naming the line and term", async () => {
	await course({
		"rules.prax": "# Rules\n\nWear [PPE]{Protective gear}.\n\nClean [PPE]{Other gear}.\n",
	});
	const message =
		'rules.prax:5:7: conflicting-glossary-definitions: "PPE" already has a different definition at rules.prax:3. Keep one definition and write [PPE]{} everywhere else.';
	await expect(input()).rejects.toMatchObject({ message });
	const result = await runPraxityCli(["inspect", root], runtime);
	expect(result.exitCode).toBe(1);
	expect(result.stderr).toContain(message);
});

it("resolves a mention beside an HTML tag, in page text and in an option", async () => {
	const lesson = (term: string) =>
		`# Practice\n\n| Use <em>only</em> ${term} | x |\n| --- | --- |\n| a | b |\n\n::: choice Which one?\n(x) Use <em>all</em> ${term}\n( ) None\n:::\n`;
	await course({ "practice.prax": lesson("[PPE]{}"), "rules.prax": definingLesson });
	const { body } = await pageDocument(0);
	expect(body.querySelector("th")?.textContent).toBe(`Use only PPE${definition}`);
	expect(body.textContent).toContain("Use all PPE");
	expect(body.textContent).not.toContain(`Use all PPE${definition}`);
	const context = await createCourseContext(await input());
	const [choice] = assessments(context.normalizedCourse.content.flatMap((page) => page.blocks));
	if (choice.response.type !== "choice") throw new Error("Expected a choice");
	for (const [index, option] of choice.response.options.entries()) option.id = `option-${index}`;
	expect(choiceContentSignature(choice, false)).toBe("s96:IOhYSOfrBySvwvJE");
});

it("keeps page names and LMS identifiers when text touches a mention", async () => {
	await course({
		"practice.prax":
			"# Read the [PPE]{}s ([PPE]{})?\n\n::: choice Which one?\n(x) Read the [PPE]{}s first\n( ) \\*Star\\* [PPE]{}s\n:::\n",
		"rules.prax": definingLesson,
	});
	const context = await createCourseContext(await input());
	expect(context.normalizedCourse.content[0].title).toBe("Read the PPEs (PPE)?");
	expect(context.documents[0].slug).toBe("read-the-ppes-ppe");
	const [choice] = assessments(context.normalizedCourse.content.flatMap((page) => page.blocks));
	if (choice.response.type !== "choice") throw new Error("Expected a choice");
	const { choiceDefinition } = choiceInteractionReport(
		choice.response.options.map(reportOption),
		new Set(),
		"en",
	);
	expect(choiceDefinition.choices).toEqual([
		{ id: "read-the-ppe-s-first", description: { en: "Read the PPEs first" } },
		{ id: "star-ppes", description: { en: "*Star* PPEs" } },
	]);
});

it("shows only the term in menus for a page with its own menu label", async () => {
	await course({
		"practice.prax":
			"# One\nnav: What is [PPE]{}?\n\nText.\n\n# More [PPE]{} {hideTitle}\n\nText.\n\n# Two\nnav: Our [PPE]{}s\n\nText.\n",
		"rules.prax": definingLesson,
	});
	const { documents, normalizedCourse } = await createCourseContext(await input());
	expect(normalizedCourse.content.slice(0, 3).map(({ title }) => title)).toEqual([
		"What is PPE?",
		"More PPE",
		"Our [PPE]{}s",
	]);
	expect(documents.slice(0, 3).map(({ slug }) => slug)).toEqual([
		"what-is-ppe",
		"more-ppe",
		"our-ppe-s",
	]);
});

it("prints the same contents list when text touches a mention in a page title", async () => {
	await course({
		"practice.prax":
			"---\ntitle: Safety\n---\n# Welcome\n\nText.\n\n# What is [PPE]{}?\n\nText.\n\n# Next\nnav: More [PPE]{}s\n\nText.\n",
		"rules.prax": definingLesson,
	});
	const { preparedLessons, locale } = await input({ preparePdf: true, loadAssets: false });
	const { typstSource } = buildCoursePdfSource({
		title: "Course",
		locale,
		lessons: preparedLessons ?? [],
	});
	const contents = [...typstSource.matchAll(/#px-toc\(<[^>]*>\)\[([^\]]*)\]/g)].map(
		([, title]) => title,
	);
	expect(contents).toEqual(["Safety", "More PPEs", "Lesson 2"]);
});

it("keeps the definition out of the names that screen readers announce", async () => {
	await course({
		"practice.prax":
			"# Practice\n\n::: free-response Why wear ([PPE]{})?\n:::\n\n::: sequence\n:: Step [PPE]{}\nText.\n:: Last\nText.\n:::\n\n::: audio https://example.com/a.mp3\ntitle: About [PPE]{}\n:::\n",
		"rules.prax": definingLesson,
	});
	const { body } = await pageDocument(0);
	const names = [...body.querySelectorAll("[aria-label]")]
		.map((element) => element.getAttribute("aria-label") ?? "")
		.filter((name) => name.includes("PPE"));
	expect(names).toEqual(expect.arrayContaining(["Why wear (PPE)?", "About PPE"]));
	expect(names.some((name) => name.includes("Step PPE"))).toBe(true);
	expect(names.join()).not.toMatch(/Protective|\[PPE/);
});

it("shows special characters in match and order questions as written", async () => {
	await course({
		"practice.prax":
			"# Practice\n\n::: match Pair\n- R&D \\*budget\\* -> Finance\n- Hats -> Stores\n:::\n\n::: order Sort\n1. Check R&D\n2. Stop\n:::\n",
	});
	const { body } = await pageDocument(0);
	expect(body.querySelector(".praxity-matching-prompt")?.textContent).toBe("R&D *budget*");
	expect(body.querySelector(".praxity-order-label")?.textContent).toBe("Check R&D");
});

it("keeps a code example out of the glossary page", async () => {
	await course({
		"practice.prax":
			"# Practice\n\n::: choice Which one?\n(x) Write `[word]{meaning}` for [PPE]{}\n( ) None\n:::\n",
		"rules.prax": definingLesson,
	});
	const { normalizedCourse } = await createCourseContext(await input());
	const entries = collectGlossaryTerms([...normalizedCourse.content]);
	expect(entries.map(({ term }) => term)).toEqual(["PPE"]);
});

it("does not count a definition in a lesson the course leaves out", async () => {
	await course({ "practice.prax": "# Practice\n\nBring [PPE]{}.\n" });
	await writeFile(path.join(root, "draft.prax"), definingLesson);
	await persistFixtureIdentity(root);
	await expect(input()).rejects.toMatchObject({ code: "undefined-glossary-term" });
});

it("does not read brackets inside a formula as a definition", async () => {
	await course({
		"practice.prax":
			"# Practice\n\nRoots $\\sqrt[3]{8}$, $\\sqrt [3]{27}$ and $E[X]{y}$, at $5 for [PPE]{} and $6.\n",
		"rules.prax": `${definingLesson}\nAlso $$ \\sqrt[3]{64} $$, $E[X]{z}$ and $x\n+ F[Z]{}$.\n`,
	});
	await expect(input()).resolves.toMatchObject({ locale: "en" });
	const { body } = await pageDocument(0);
	expect(body.textContent).toContain(`at $5 for PPE${definition} and $6`);
});

it.each([
	"Pay $5 and [kit]{Tools} $6.",
	"Pay 5$, [kit]{Tools} 10$.",
	"Pay US$5, [kit]{Tools}, or US$.",
	"Pay $5 for [kit]{Tools}, where $x$ is the price.",
	"Pay $5.\n\nBring [kit]{Tools} for 5$.",
	"Run `$(a)`, [kit]{Tools}, `$(b)` and `$c`.",
	"| Item | Total ($) | [kit]{Tools} ($) |\n| --- | --- | --- |\n| Van | 5 | 6 |",
	"Open Shared\\Temp[kit]{Tools}.",
])("reads the definition in %j", async (text) => {
	await course({
		"practice.prax": "# Practice\n\nBring [kit]{}.\n",
		"rules.prax": `# Rules\n\n${text}\n`,
	});
	await expect(input()).resolves.toMatchObject({ locale: "en" });
});

it("ignores an undefined mention in a lesson the course leaves out", async () => {
	await course({ "rules.prax": definingLesson });
	await writeFile(path.join(root, "draft.prax"), "# Draft\n\nBring [gloves]{}.\n");
	await persistFixtureIdentity(root);
	await expect(input()).resolves.toMatchObject({ locale: "en" });
});
