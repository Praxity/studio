import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import { runPraxityCli } from "../cli";

const roots: string[] = [];
const runtime = { appVersion: "test", exportAssetsDir: "unused" };
afterEach(async () => {
	vi.unstubAllGlobals();
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const lesson = `# Safety check

::: choice Which action comes first? {scored}
(x) Stop and check
( ) Keep going
:::

::: choice Which action comes first? {private scored=false required=false}
(x) Isolate the hazard
( ) Carry on
:::

::: choice Which shift suits you?
( ) Morning
( ) Evening
:::

::: choice Pick two
[x] Gloves
[x] Goggles
[ ] Sandals
:::

::: group Check
::: choice Inside a group
(x) Yes
( ) No
:::
:::
`;

async function course(
	source = lesson,
	persist = true,
	manifest = 'title: Test\nlessons: ["lesson.prax"]\n',
	extra: Record<string, string> = {},
) {
	const root = await mkdtemp(join(tmpdir(), "inspect-reporting-"));
	roots.push(root);
	await writeFile(join(root, "lesson.prax"), source);
	for (const [file, text] of Object.entries(extra)) await writeFile(join(root, file), text);
	await writeFile(join(root, "course.yaml"), manifest);
	if (persist) await persistFixtureIdentity(root);
	return root;
}

async function snapshot(root: string): Promise<Record<string, string>> {
	const entries = await readdir(root, { recursive: true });
	const files: Record<string, string> = {};
	for (const entry of entries.sort()) {
		const path = join(root, entry);
		const info = await stat(path);
		files[entry] = info.isFile()
			? createHash("sha256")
					.update(await readFile(path))
					.digest("hex")
			: `dir ${info.mtimeMs}`;
	}
	return files;
}

async function inspect(root: string, ...args: string[]) {
	return runPraxityCli(["inspect", root, "--reporting", ...args], runtime);
}

it("simulates the first option as a clearly marked example of the xAPI answered statement", async () => {
	const root = await course();
	const courseId = JSON.parse(await readFile(join(root, ".praxity/identity/course.json"), "utf8"))
		.courseId as string;
	const result = await inspect(root, "--page", "Safety check", "--block", "1", "--json");
	expect(result.exitCode, result.stderr || result.stdout).toBe(0);
	const report = JSON.parse(result.stdout);
	expect(report).toMatchObject({
		schema: "praxity-inspect-reporting/1",
		ok: true,
		simulation: true,
		format: "xapi",
		experimental: true,
		reporting: "xapi",
		courseIdentity: "saved",
		interactionIdentity: "saved",
		block: { address: "lesson.prax#1.1", file: "lesson.prax", pageNumber: 1, blockNumber: 1 },
		answer: { source: "first-option", option: 1, label: "Stop and check", result: "correct" },
	});
	expect(report.statement).toEqual({
		id: "00000000-0000-4000-8000-000000000000",
		actor: { name: "Example learner", mbox: "mailto:learner@example.invalid" },
		verb: { id: "http://adlnet.gov/expapi/verbs/answered", display: { "en-US": "answered" } },
		object: {
			id: `https://praxity.io/courses/${courseId}/interaction/${report.block.nodeId}`,
			definition: {
				name: { "en-US": `Interaction ${report.block.nodeId}` },
				description: { en: "Which action comes first?" },
				type: "http://adlnet.gov/expapi/activities/cmi.interaction",
				interactionType: "choice",
				choices: [
					{ id: "stop-and-check", description: { en: "Stop and check" } },
					{ id: "keep-going", description: { en: "Keep going" } },
				],
			},
		},
		result: { response: "stop-and-check", success: true, score: { raw: 100 } },
		timestamp: "2026-01-01T09:00:00.000Z",
	});
	expect(Object.keys(report.explanations)).toEqual([
		"simulation",
		"answer",
		"device",
		"withActor",
		"withoutActor",
	]);
	expect(report.explanations.answer).toBe(
		'Example answer: the first option, "Stop and check" (correct). Use --option to try another answer.',
	);
	expect(report.explanations.withoutActor).toMatch(/sends no statements and saves nothing/);
	expect(report.explanations.withoutActor).toContain("LMS mode");
	expect(report.explanations.withoutActor).toContain("without xAPI settings");
	expect(report.explanations.withActor).toContain("manually");
	expect(report.explanations.withoutActor).toMatch(
		/A private choice can save the answer locally .*other people using that browser may see it/,
	);
	for (const field of [
		"email address (actor.mbox)",
		"the question, the option labels",
		"selected option's ID (result.response)",
		"result.success",
		"result.score appears only when the question is scored",
	])
		expect(report.explanations.withActor).toContain(field);
	expect(report.explanations.device).toMatch(/remains after the page closes/);
});

it("simulates a selected option, including a poll and the reserved I don't know answer", async () => {
	const root = await course();
	const incorrect = JSON.parse(
		(await inspect(root, "--at", "lesson.prax#1.1", "--option", "2", "--json")).stdout,
	);
	expect(incorrect.answer).toEqual({
		source: "selected",
		option: 2,
		label: "Keep going",
		result: "incorrect",
	});
	expect(incorrect.statement.result).toEqual({
		response: "keep-going",
		success: false,
		score: { raw: 0 },
	});
	const poll = await inspect(root, "--find", "Which shift", "--option", "dont-know");
	expect(poll.exitCode, poll.stderr).toBe(0);
	expect(poll.stdout).toContain(
		'Simulated answer: "I don\'t know" (not scored, reported as "I don\'t know").',
	);
	expect(poll.stdout).not.toContain("counted as incorrect");
	expect(poll.stdout).toContain('"response": "dont-know"');
	expect(poll.stdout).toContain("Simulation: Studio built this example from the course source.");
	const evening = JSON.parse(
		(await inspect(root, "--find", "Which shift", "--option", "2", "--json")).stdout,
	);
	expect(evening.answer.result).toBe("no-correct-answer");
	expect(evening.statement.result).toEqual({ response: "evening" });
});

it("reports a private choice as device-only without any prompt, option or statement", async () => {
	const root = await course();
	for (const option of [[], ["--option", "1"], ["--option", "9"]]) {
		const result = await inspect(root, "--page", "1", "--block", "2", ...option, "--json");
		expect(result.exitCode, result.stderr || result.stdout).toBe(0);
		const report = JSON.parse(result.stdout);
		expect(report).toMatchObject({
			reporting: "device-only",
			reason: "private-choice",
			answer: null,
			statement: null,
		});
		expect(report.explanations.device).toMatch(/never sent to the LMS or a learning record store/);
		expect(report.explanations.device).toMatch(/other people using the same browser may see it/);
		for (const authored of ["Which action", "Isolate", "Carry on"])
			expect(result.stdout).not.toContain(authored);
	}
	const french = await inspect(root, "--page", "1", "--block", "2", "--lang", "fr");
	expect(french.stdout).toContain("Ce choix est un exercice privé.");
	expect(french.stdout).not.toContain("Isolate");
});

it("refuses unsupported blocks and options with the edit command's codes", async () => {
	const root = await course();
	for (const selector of [
		["--find", "Pick two"],
		["--at", "lesson.prax#1.5.1"],
		["--at", "lesson.prax#1.5"],
		["--at", "lesson.prax#1.1.1"],
		["--at", "lesson.prax#1"],
	]) {
		const result = await inspect(root, ...selector, "--json");
		expect(result.exitCode, selector.join(" ")).toBe(6);
		expect(JSON.parse(result.stdout)).toMatchObject({
			ok: false,
			code: "not-allowed",
			message:
				"Run praxity inspect <course> --blocks. Find a single-answer choice outside an assessment group. Check that its slug isn't null. Copy its address and pass it to --at.",
		});
	}
	const missing = await inspect(root, "--at", "lesson.prax#1.1", "--option", "3");
	expect(missing.exitCode).toBe(2);
	expect(missing.stderr).toBe(
		"This question has 2 options. Use --option with a number from 1 to 2.\n",
	);
	const scored = await inspect(
		root,
		"--at",
		"lesson.prax#1.1",
		"--option",
		"dont-know",
		"--lang",
		"fr",
	);
	expect(scored.exitCode).toBe(2);
	expect(scored.stderr).toContain("ne propose pas « Je ne sais pas »");
	expect((await inspect(root, "--at", "lesson.prax#9")).exitCode).toBe(3);
});

it("refuses freeform answers, credentials and endpoints before reading the course", async () => {
	const root = await course();
	for (const args of [
		["--at", "lesson.prax#1.1", "--option", "Stop and check"],
		["--at", "lesson.prax#1.1", "--option", "0"],
		["--at", "lesson.prax#1.1", "--answer", "Stop"],
		["--at", "lesson.prax#1.1", "--endpoint", "https://lrs.example.invalid"],
		["--at", "lesson.prax#1.1", "--auth", "Basic eA=="],
		["--at", "lesson.prax#1.1", "--actor", "mailto:someone@example.invalid"],
		["--at", "lesson.prax#1.1", "--find", "Which"],
		["--page", "1"],
		[],
	]) {
		const result = await inspect(root, ...args, "--json");
		expect(result.exitCode, args.join(" ")).toBe(2);
		expect(JSON.parse(result.stdout).message).toMatch(
			/^Usage: praxity inspect <course> --reporting/,
		);
	}
});

it("explains French output with localized answer labels", async () => {
	const root = await course(
		"---\nlang: fr\n---\n# Pratique\n\n::: choice Que faire en premier ?\n(x) Arrêter et vérifier\n( ) Continuer\n:::\n",
	);
	const result = await inspect(
		root,
		"--page",
		"1",
		"--block",
		"1",
		"--option",
		"dont-know",
		"--lang",
		"fr",
		"--json",
	);
	expect(result.exitCode, result.stderr || result.stdout).toBe(0);
	const report = JSON.parse(result.stdout);
	expect(report.answer).toMatchObject({ label: "Je ne sais pas", result: "dont-know" });
	expect(report.statement.object.definition.description).toEqual({ fr: "Que faire en premier ?" });
	expect(report.statement.actor.name).toBe("Personne apprenante fictive");
	expect(report.explanations.withoutActor).toContain("mode LMS");
	expect(report.explanations.withoutActor).toContain("sans configuration xAPI");
	expect(report.explanations.withActor).toContain("manuellement");
	expect(report.explanations.answer).toBe(
		"Réponse simulée : « Je ne sais pas » (non notée, transmise comme « Je ne sais pas »).",
	);
	expect(report.explanations.simulation).toMatch(/^Simulation : Studio a construit cet exemple/);
});

it("writes nothing, uses no network and leaves inspect --blocks unchanged", async () => {
	const network = vi.fn(() => {
		throw new Error("network used");
	});
	vi.stubGlobal("fetch", network);
	const root = await course(lesson, false);
	const before = await snapshot(root);
	const blocks = await runPraxityCli(["inspect", root, "--blocks", "--json"], runtime);
	const report = await inspect(root, "--page", "1", "--block", "1", "--json");
	expect(report.exitCode, report.stderr || report.stdout).toBe(0);
	expect(JSON.parse(report.stdout).courseIdentity).toBe("provisional");
	expect(JSON.parse(report.stdout).explanations.identity).toMatch(/provisional/);
	expect(await snapshot(root)).toEqual(before);
	expect(network).not.toHaveBeenCalled();
	const again = await runPraxityCli(["inspect", root, "--blocks", "--json"], runtime);
	expect(
		JSON.parse(again.stdout).blocks.map((block: { address: string }) => block.address),
	).toEqual(JSON.parse(blocks.stdout).blocks.map((block: { address: string }) => block.address));
	expect(Object.keys(JSON.parse(blocks.stdout)).sort()).toEqual([
		"blocks",
		"schema",
		"textFields",
		"transientIdentity",
	]);
});

it("refuses choices on a hidden page or in an unlisted lesson, which the course never publishes", async () => {
	const root = await course(
		"# Visible\n\nIntro.\n\n# Hidden page {hide}\n\n::: choice Hidden question?\n(x) Hidden yes\n( ) Hidden no\n:::\n",
		true,
		'title: Test\nlessons: ["lesson.prax"]\n',
		{
			"extra.prax": "# Extra\n\n::: choice Unlisted question?\n(x) Extra yes\n( ) Extra no\n:::\n",
		},
	);
	const inventory = JSON.parse(
		(await runPraxityCli(["inspect", root, "--blocks", "--json"], runtime)).stdout,
	);
	const choices = inventory.blocks.filter(
		(block: { type: string }) => block.type === "choice",
	) as Array<{ address: string; slug: string | null }>;
	expect(choices.map(({ address, slug }) => [address, slug]).sort()).toEqual([
		["extra.prax#1.1", null],
		["lesson.prax#2.1", null],
	]);
	for (const { address } of choices)
		for (const language of ["en", "fr"]) {
			const result = await inspect(root, "--at", address, "--lang", language, "--json");
			expect(result.exitCode, address).toBe(6);
			const report = JSON.parse(result.stdout);
			expect(report).toMatchObject({ ok: false, code: "not-allowed" });
			expect(report).not.toHaveProperty("statement");
			expect(report).not.toHaveProperty("answer");
			expect(report.message).toContain("praxity inspect <course> --blocks");
			expect(report.message).toMatch(/address .*--at/);
			expect(report.message).toMatch(
				language === "en" ? /hidden page or in a lesson/ : /page masquée ou dans une leçon/,
			);
			for (const authored of [
				"Hidden question",
				"Hidden yes",
				"Hidden no",
				"Unlisted",
				"Extra yes",
				"Extra no",
			])
				expect(result.stdout).not.toContain(authored);
		}
});

it("flags a provisional question ID separately from a saved course identity, without writing", async () => {
	const root = await course();
	const courseId = JSON.parse(await readFile(join(root, ".praxity/identity/course.json"), "utf8"))
		.courseId as string;
	await writeFile(
		join(root, "lesson.prax"),
		`${lesson}\n# Added later\n\n::: choice Added by hand?\n(x) Added yes\n( ) Added no\n:::\n`,
	);
	const before = await snapshot(root);
	const runs = [];
	for (let run = 0; run < 2; run++) {
		const result = await inspect(root, "--find", "Added by hand", "--json");
		expect(result.exitCode, result.stderr || result.stdout).toBe(0);
		runs.push(JSON.parse(result.stdout));
	}
	for (const report of runs) {
		expect(report).toMatchObject({ courseIdentity: "saved", interactionIdentity: "provisional" });
		expect(report.statement.object.id).toBe(
			`https://praxity.io/courses/${courseId}/interaction/${report.block.nodeId}`,
		);
		expect(report.explanations.identity).toBe(
			"The course ID is saved, but this question has no saved identity yet, so its activity ID below is provisional and can change on the next run. Run praxity identity init <course> before you publish.",
		);
	}
	const human = await inspect(root, "--find", "Added by hand", "--lang", "fr");
	expect(human.stdout).toContain(
		"L'identifiant du cours est enregistré, mais cette question n'a pas encore d'identité enregistrée",
	);
	expect(await snapshot(root)).toEqual(before);
	const saved = JSON.parse(
		(await inspect(root, "--find", "Which action comes first? {scored}", "--json")).stdout,
	);
	expect(saved).toMatchObject({ courseIdentity: "saved", interactionIdentity: "saved" });
	expect(saved.explanations).not.toHaveProperty("identity");
});

it("uses the published lesson language when lang is blank or padded and keeps literal braces in labels", async () => {
	const choice =
		"::: choice Que faire en premier ?\n(x) Garder {result} tel quel\n( ) Continuer\n:::\n\n::: choice Question privée ? {private scored=false required=false}\n(x) Option privée\n( ) Autre option privée\n:::\n";
	for (const [lang, manifest] of [
		['""', 'title: Test\nlocale: fr\nlessons: ["lesson.prax"]\n'],
		['"   "', 'title: Test\nlocale: fr\nlessons: ["lesson.prax"]\n'],
		['" fr "', 'title: Test\nlessons: ["lesson.prax"]\n'],
	]) {
		const root = await course(`---\nlang: ${lang}\n---\n# Pratique\n\n${choice}`, true, manifest);
		for (const language of ["en", "fr"]) {
			const result = await inspect(
				root,
				"--page",
				"1",
				"--block",
				"1",
				"--lang",
				language,
				"--json",
			);
			expect(result.exitCode, result.stderr || result.stdout).toBe(0);
			const report = JSON.parse(result.stdout);
			expect(report.statement.object.definition.description, lang).toEqual({
				fr: "Que faire en premier ?",
			});
			expect(report.statement.object.definition.choices[0].description).toEqual({
				fr: "Garder {result} tel quel",
			});
			expect(report.answer.label).toBe("Garder {result} tel quel");
			expect(report.explanations.answer).toContain("Garder {result} tel quel");
			const human = await inspect(root, "--page", "1", "--block", "1", "--lang", language);
			expect(human.stdout).toContain("Garder {result} tel quel");
			const dontKnow = JSON.parse(
				(await inspect(root, "--page", "1", "--block", "1", "--option", "dont-know", "--json"))
					.stdout,
			);
			expect(dontKnow.answer.label).toBe("Je ne sais pas");
			const privateChoice = await inspect(
				root,
				"--page",
				"1",
				"--block",
				"2",
				"--lang",
				language,
				"--json",
			);
			expect(privateChoice.exitCode).toBe(0);
			expect(JSON.parse(privateChoice.stdout)).toMatchObject({ answer: null, statement: null });
			for (const authored of ["Question privée", "Option privée", "Autre option"])
				expect(privateChoice.stdout).not.toContain(authored);
		}
	}
});
