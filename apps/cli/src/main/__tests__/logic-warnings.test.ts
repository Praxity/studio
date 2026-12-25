import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import { runPraxityCli } from "../cli";
import { buildCourseExportInput } from "../export/build-export-input-from-project";

let projectDir: string;

beforeEach(async () => {
	projectDir = await mkdtemp(path.join(os.tmpdir(), "praxity-logic-warnings-"));
	await writeFile(path.join(projectDir, "viewer-version.json"), JSON.stringify({ version: "t" }));
});

afterEach(() => rm(projectDir, { recursive: true, force: true }));

const lesson = (title: string, ...lines: string[]) =>
	["---", `title: ${title}`, "---", ...lines, ""].join("\n");
const rule = (condition: string, action: string) => [
	"::: rule",
	`if: ${condition}`,
	`then: ${action}`,
	":::",
];

async function course(locale: string, lessons: Record<string, string>, settings = "") {
	await writeFile(
		path.join(projectDir, "course.yaml"),
		`title: Course\nlocale: ${locale}\nlessons: [${Object.keys(lessons).join(", ")}]\n${settings}`,
	);
	for (const [file, source] of Object.entries(lessons))
		await writeFile(path.join(projectDir, file), source);
	await persistFixtureIdentity(projectDir);
}

async function inspected(schema: string) {
	const result = await runPraxityCli(["inspect", projectDir, "--schema", schema], {
		appVersion: "0.2.0",
		exportAssetsDir: "/studio/export-assets",
	});
	expect(result.exitCode, result.stderr).toBe(0);
	return JSON.parse(result.stdout).warnings;
}

async function exported(scope: "course" | "lesson") {
	const input = await buildCourseExportInput({
		projectDir,
		scope,
		completionThreshold: 0,
		viewerVersionPath: path.join(projectDir, "viewer-version.json"),
	});
	return input.authorWarnings;
}

const warning = (code: string, file: string, message: string, hint: string) => ({
	code,
	severity: "warning",
	file,
	message,
	hint,
});

const jumps = {
	"start.prax": lesson(
		"Start",
		"# Start",
		"::: checklist Here {name=here}",
		"- [ ] Task",
		":::",
		...rule("block:here.isCompleted is true", "jump @help"),
		...rule("block:here.isCompleted is true", "jump @here"),
		...rule("block:here.isCompleted is true", "jump @secret"),
		...rule("block:here.isCompleted is true", "jump @nowhere"),
		...rule("block:absent.isCompleted is true", "show @here"),
		"# Hidden {hide}",
		"::: checklist Secret {name=secret}",
		"- [ ] Task",
		":::",
		...rule("block:secret.isCompleted is true", "jump @secret"),
	),
	"second.prax": lesson("Second", "# Second", "## Help {name=help}", "Text."),
};

it.each([
	[
		"en",
		(line: number, name: string) =>
			`Line ${line}: jump @${name} finds no block or heading with that name on another published page, so Next opens the following page`,
		"Name a block or heading on the page you want to open, then use that name after jump.",
		'Line 25: no published block has the name "absent"',
		"Check the spelling and capital letters, or add the name to the block.",
	],
	[
		"fr",
		(line: number, name: string) =>
			`Ligne ${line} : jump @${name} ne trouve aucun bloc ni titre de ce nom sur une autre page publiée. Suivant ouvre donc la page qui suit`,
		"Nommez un bloc ou un titre de la page à ouvrir, puis utilisez ce nom après jump.",
		"Ligne 25 : aucun bloc publié ne porte le nom « absent »",
		"Vérifiez l'orthographe et les majuscules, ou ajoutez ce nom au bloc.",
	],
] as const)(
	"warns in %s about rule targets that can't be found",
	async (locale, jump, jumpHint, unknown, unknownHint) => {
		await course(locale, jumps);
		const expected = [
			warning("unknown-logic-name", "start.prax", jump(14, "here"), jumpHint),
			warning("unknown-logic-name", "start.prax", jump(18, "secret"), jumpHint),
			warning("unknown-logic-name", "start.prax", jump(22, "nowhere"), jumpHint),
			warning("unknown-logic-name", "start.prax", unknown, unknownHint),
		];
		expect(await inspected("0")).toEqual(expected);
		expect(await inspected("1")).toEqual(expected);
		expect(await exported("course")).toEqual(expected);
	},
);

it.each([
	[
		"en",
		"Learners can’t complete @tip (note, start.prax:5), so a rule can’t require it. Require a question, a group of questions, a self-check, a checklist, a signature or cards with a back, or a block that contains one of these.",
	],
	[
		"fr",
		"Les apprenants ne peuvent pas terminer @tip (note, start.prax:5). Une règle ne peut donc pas l’exiger. Exigez une question, un groupe de questions, une autoévaluation, une liste de vérification, une signature ou des cartes avec un verso, ou un bloc qui contient l’un de ces éléments.",
	],
])("inspect refuses in %s a rule that would block Next for good", async (locale, message) => {
	const source = lesson(
		"Start",
		"# Start",
		"::: note Tip {name=tip}",
		"Text.",
		":::",
		"::: checklist {name=list}",
		"- [ ] Task",
		":::",
		...rule("block:list.isCompleted is true", "require @tip"),
	);
	await course(locale, { "start.prax": source });
	const runtime = { appVersion: "0.2.0", exportAssetsDir: "/studio/export-assets" };
	for (const args of [
		["inspect", projectDir],
		["inspect", projectDir, "--schema", "1"],
	]) {
		const result = await runPraxityCli([...args, "--lang", locale], runtime);
		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain(`start.prax:13:1: require-not-completable: ${message}`);
		expect(JSON.parse(result.stdout).error).toMatchObject({
			code: "require-not-completable",
			diagnostics: [{ file: "start.prax", line: 13, message }],
		});
	}
	await course(locale, { "start.prax": source.replace("require @tip", "require @list") });
	expect(await inspected("0")).toEqual([]);
	expect(await inspected("1")).toEqual([]);
});

it("checks a single exported lesson against its own pages", async () => {
	await course("en", jumps);
	const messages = (await exported("lesson"))?.map((entry) => entry.message.split(" finds")[0]);
	expect(messages).toEqual([
		"Line 10: jump @help",
		"Line 14: jump @here",
		"Line 18: jump @secret",
		"Line 22: jump @nowhere",
		'Line 25: no published block has the name "absent"',
	]);
});

const readers = {
	"start.prax": lesson(
		"Start",
		"# First page",
		"::: choice Ready? {name=ready}",
		"(x) Yes",
		"( ) No",
		":::",
		"::: self-check Compare {name=compare}",
		"model: The data arrived late. Tuesday works.",
		":: Reason",
		"missed: Explain the delay.",
		"evidence: The data arrived late.",
		":: Date",
		"missed: Propose a date.",
		"evidence: Tuesday",
		":::",
	),
	"second.prax": lesson(
		"Second",
		"# Second page",
		"::: checklist Local {name=local}",
		"- [ ] Task",
		":::",
		...rule('block:ready.result is "correct"', "show @local"),
		...rule("block:compare.isCompleted is true", "show @local"),
		...rule("block:local.isCompleted is true", "show @local"),
		'::: note Shown {visible="block:ready.isAttempted is true"}',
		"Text.",
		":::",
	),
};

it.each([
	[
		"en",
		(line: number, condition: string) =>
			`Line ${line}: the condition ${condition} can't read the block "ready", because that block is on another page ("First page", start.prax line 4). The condition always treats it as unanswered`,
		'Under "variables:" at the top of the lesson, add a variable, for example "ready: false". On that other page, add a rule that reads "ready" and sets the variable. Then test the variable in this condition.',
	],
	[
		"fr",
		(line: number, condition: string) =>
			`Ligne ${line} : la condition ${condition} ne peut pas lire le bloc « ready », car il se trouve sur une autre page (« First page », start.prax, ligne 4). La condition le traite toujours comme sans réponse`,
		"Sous « variables: », en haut de la leçon, ajoutez une variable, par exemple « ready: false ». Sur cette autre page, ajoutez une règle qui lit « ready » et définit la variable. Testez ensuite la variable dans cette condition.",
	],
] as const)(
	"warns in %s when a condition reads a block on another page",
	async (locale, message, hint) => {
		await course(locale, readers);
		const expected = [
			warning(
				"logic-block-other-page",
				"second.prax",
				message(9, 'block:ready.result is "correct"'),
				hint,
			),
			warning(
				"logic-block-other-page",
				"second.prax",
				message(20, "block:ready.isAttempted is true"),
				hint,
			),
		];
		expect(await inspected("0")).toEqual(expected);
		expect(await inspected("1")).toEqual(expected);
		expect(await exported("course")).toEqual(expected);
	},
);

const crossPageActions = {
	"start.prax": lesson(
		"Start",
		"# Start",
		"::: checklist Here {name=here}",
		"- [ ] Task",
		":::",
		...rule("block:here.isCompleted is true", "show @list, @here"),
		...rule("block:here.isCompleted is true", "hide @list"),
		...rule("block:here.isCompleted is true", "require @list"),
	),
	"second.prax": lesson("Second", "# Second", "::: checklist {name=list}", "- [ ] Task", ":::"),
};

it.each([
	[
		"en",
		(line: number, action: string) =>
			`Line ${line}: ${action} @list does nothing, because that block is on another page ("Second", second.prax line 4)`,
		(action: string) =>
			`Under "variables:" at the top of the lesson, add a variable, for example "ready: false". In this rule, set the variable instead of using @list, for example "then: set ready = true". On that other page, add a rule that tests the variable and has "then: ${action} @list".`,
	],
	[
		"fr",
		(line: number, action: string) =>
			`Ligne ${line}\u00a0: ${action} @list ne fait rien, car ce bloc se trouve sur une autre page («\u00a0Second\u00a0», second.prax, ligne 4)`,
		(action: string) =>
			`Sous «\u00a0variables:\u00a0», en haut de la leçon, ajoutez une variable, par exemple «\u00a0ready: false\u00a0». Dans cette règle, définissez la variable au lieu d’utiliser @list, par exemple «\u00a0then: set ready = true\u00a0». Sur cette autre page, ajoutez une règle qui teste la variable et contient «\u00a0then: ${action} @list\u00a0».`,
	],
] as const)(
	"warns in %s when a rule shows, hides or requires a block on another page",
	async (locale, message, hint) => {
		await course(locale, crossPageActions);
		const expected = [
			[10, "show"],
			[14, "hide"],
			[18, "require"],
		].map(([line, action]) =>
			warning(
				"logic-block-other-page",
				"start.prax",
				message(Number(line), String(action)),
				hint(String(action)),
			),
		);
		expect(await inspected("0")).toEqual(expected);
		expect(await inspected("1")).toEqual(expected);
		expect(await exported("course")).toEqual(expected);
	},
);

it("accepts the way out that the warning gives", async () => {
	await course("en", {
		"start.prax": lesson(
			"Start",
			"# Start",
			"::: checklist Here {name=here}",
			"- [ ] Task",
			":::",
			...rule("block:here.isCompleted is true", "set ready = true"),
		).replace("\n---\n", "\nvariables:\n  ready: false\n---\n"),
		"second.prax": lesson(
			"Second",
			"# Second",
			"::: checklist {name=list}",
			"- [ ] Task",
			":::",
			...rule("ready is true", "require @list"),
		),
	});
	expect(await inspected("1")).toEqual([]);
});

it("says a condition's block isn't published when only a hidden page holds it", async () => {
	await course("en", {
		"start.prax": lesson(
			"Start",
			"# Start",
			"::: checklist Here {name=here}",
			"- [ ] Task",
			":::",
			...rule("block:secret.isCompleted is true", "show @here"),
			"# Hidden {hide}",
			"::: checklist Secret {name=secret}",
			"- [ ] Task",
			":::",
		),
	});
	expect(await inspected("1")).toMatchObject([
		{
			code: "unknown-logic-name",
			message: expect.stringContaining('no published block has the name "secret"'),
		},
	]);
});

it("gives a French Canadian course its warnings in French", async () => {
	await course("fr-ca", jumps);
	expect((await inspected("1"))[0].message).toMatch(/^Ligne \d+ : jump @/u);
});

it.each([
	[
		"en",
		`Line 5: no published lesson declares the variable "score", so the course doesn't keep its value when the learner leaves the page`,
		'Check the spelling and capital letters. If the name is right, add it with a starting value under "variables:" at the top of the lesson, for example "attempts: 0" or "ready: false".',
	],
	[
		"fr",
		"Ligne 5 : aucune leçon publiée ne déclare la variable « score ». Le cours ne garde donc pas sa valeur quand l'apprenant quitte la page",
		"Vérifiez l'orthographe et les majuscules. Si le nom est exact, ajoutez-le avec une valeur de départ sous « variables: », en haut de la leçon, par exemple « attempts: 0 » ou « ready: false ».",
	],
] as const)(
	"warns once in %s when no published lesson declares a variable",
	async (locale, message, hint) => {
		const user = lesson(
			"Start",
			"# Start",
			"Score: {{score}}",
			...rule("score > 2", "set score = 0"),
		);
		await course(locale, { "start.prax": user, "end.prax": lesson("End", "# End", "Text.") });
		const expected = [warning("unknown-logic-name", "start.prax", message, hint)];
		expect(await inspected("0")).toEqual(expected);
		expect(await inspected("1")).toEqual(expected);
		expect(await exported("course")).toEqual(expected);
		const declared = lesson("End", "# End", "Text.").replace(
			"\n---\n",
			"\nvariables:\n  score: 0\n---\n",
		);
		await course(locale, { "start.prax": user, "end.prax": declared });
		expect(await inspected("0")).toEqual([]);
	},
);

it.each([
	[
		"en",
		"Guided slides can't use variables. Remove {{score}} from the text, or remove moduleDeck from course.yaml to publish the course as pages, then declare the variable at the top of the lesson.",
	],
	[
		"fr",
		"Les diapositives guidées n'acceptent pas les variables. Retirez {{score}} du texte, ou retirez moduleDeck de course.yaml pour publier le cours en pages, puis déclarez la variable en haut de la leçon.",
	],
] as const)(
	"tells the author of guided slides in %s to remove a variable from the text",
	async (locale, hint) => {
		const text = lesson("Start", "# Start", "Score: {{score}}");
		await course(locale, { "start.prax": text }, "moduleDeck: true\n");
		const expected = [expect.objectContaining({ code: "unknown-logic-name", hint })];
		expect(await inspected("0")).toEqual(expected);
		expect(await inspected("1")).toEqual(expected);
		expect(await exported("course")).toEqual(expected);
		expect(await exported("lesson")).toEqual(expected);
	},
);
