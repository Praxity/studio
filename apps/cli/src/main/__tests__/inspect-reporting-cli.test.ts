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

async function course(source = lesson, persist = true) {
	const root = await mkdtemp(join(tmpdir(), "inspect-reporting-"));
	roots.push(root);
	await writeFile(join(root, "lesson.prax"), source);
	await writeFile(join(root, "course.yaml"), 'title: Test\nlessons: ["lesson.prax"]\n');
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
		'Simulated answer: "I don\'t know" (counted as incorrect, reported as "I don\'t know").',
	);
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
				"Reporting examples cover one single-answer choice that isn't in a group. Select another block from inspect --blocks.",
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
	expect(report.explanations.answer).toBe(
		"Réponse simulée : « Je ne sais pas » (comptée comme mauvaise réponse, transmise comme « Je ne sais pas »).",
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
