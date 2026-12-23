import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
	projectConfigWarnings,
	readProjectConfig,
	resolveCompletionSettings,
} from "../project-config";

let root: string;
beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "praxity-config-policy-"));
});
afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

const defaults = {
	version: 1,
	export: { format: "scorm-1.2", completionThreshold: 1, requireKnowledgeChecks: false },
};
const fallback = {
	completionThreshold: 0.65,
	requireKnowledgeChecks: false,
	passingScore: undefined,
};
const completion = () =>
	resolveCompletionSettings({ projectDir: root, fallbackCompletionThreshold: 0.65 });

it("keeps config defaults distinct from the caller's completion fallback without creating files", async () => {
	expect(await readProjectConfig(root)).toEqual(defaults);
	expect(await completion()).toEqual(fallback);
	expect(await readdir(root)).toEqual([]);
});

it.each([
	["{}", {}],
	['{"version":1}', {}],
	['{"export":{}}', {}],
	['{"export":{"passingScore":0.8}}', { passingScore: 0.8 }],
	['{"export":{"completionThreshold":0.9}}', { completionThreshold: 0.9 }],
	['{"export":{"requireKnowledgeChecks":true}}', { requireKnowledgeChecks: true }],
	['{"export":{"format":"html"}}', {}],
	['{"cloud":[]}', {}],
	['\uFEFF{"export":{"passingScore":0.8}}', { passingScore: 0.8 }],
])("reads %s and defaults every field it leaves out", async (source, saved) => {
	await writeFile(join(root, "praxity.json"), source);
	expect(await completion()).toEqual({ ...fallback, ...saved });
	expect((await readProjectConfig(root)).export).toEqual({
		...defaults.export,
		...JSON.parse(source.replace("\uFEFF", "")).export,
	});
	expect((await readProjectConfig(root)).version).toBe(1);
});

it.each([
	[
		'{"export":{"passingScore":0.8,}}',
		"praxity.json is not valid JSON",
		"praxity.json n’est pas un",
	],
	["", "praxity.json is not valid JSON", "praxity.json n’est pas un"],
	["[]", "praxity.json must be an object", "praxity.json doit être un objet"],
	["null", "praxity.json must be an object", "praxity.json doit être un objet"],
	['{"version":0}', "version must be a whole number", "version doit être un nombre entier"],
	['{"export":null}', "export must be an object", "export doit être un objet"],
	['{"export":{"format":"pdf"}}', "export.format must be", "export.format doit être"],
	[
		'{"export":{"completionThreshold":80}}',
		"export.completionThreshold must be a fraction from 0 through 1",
		"export.completionThreshold doit être une fraction de 0 à 1",
	],
	[
		'{"export":{"requireKnowledgeChecks":"yes"}}',
		"export.requireKnowledgeChecks must be true or false",
		"export.requireKnowledgeChecks doit être true ou false",
	],
	[
		'{"export":{"passingScore":null}}',
		"export.passingScore must be a fraction above 0",
		"export.passingScore doit être une fraction supérieure à 0",
	],
])("refuses %s for every reader and names what to write", async (source, english, french) => {
	await writeFile(join(root, "praxity.json"), source);
	for (const [locale, message] of [
		["en", english],
		["fr", french],
	] as const) {
		await expect(readProjectConfig(root, locale)).rejects.toThrow(message);
		await expect(
			resolveCompletionSettings({
				projectDir: root,
				fallbackCompletionThreshold: 0.65,
				adviceLocale: locale,
			}),
		).rejects.toThrow(message);
	}
	expect(await readFile(join(root, "praxity.json"), "utf8")).toBe(source);
});

it.each([
	['{"export.passingScore":0.8}', "export.passingScore", "passingScore", true],
	['{"passingScore":0.8}', "passingScore", "passingScore", true],
	['{"requireknowledgechecks":true}', "requireknowledgechecks", "requireKnowledgeChecks", true],
	['{"Export":{"passingScore":0.8}}', "Export", "export", false],
	['{"export":{"passingscore":0.8}}', "export.passingscore", "passingScore", true],
	['{"export":{"Version":1}}', "export.Version", "version", false],
	['{"export":{"passMark":0.8}}', "export.passMark", undefined, false],
	['{"title":"Safety"}', "title", undefined, false],
])("warns about the unknown field in %s", async (source, field, suggestion, insideExport) => {
	await writeFile(join(root, "praxity.json"), source);
	expect(await completion()).toEqual(fallback);
	expect(await projectConfigWarnings(root, "en")).toEqual([
		{
			code: "praxity-json-unknown-field",
			severity: "warning",
			file: "praxity.json",
			message: `Studio doesn't know the field "${field}", so it has no effect`,
			hint: !suggestion
				? "Check the spelling, or remove the field."
				: insideExport
					? `Use ${suggestion} inside export instead.`
					: `Use ${suggestion} instead.`,
		},
	]);
	expect((await projectConfigWarnings(root, "fr"))[0].hint).toBe(
		!suggestion
			? "Vérifiez l’orthographe ou retirez ce champ."
			: insideExport
				? `Utilisez plutôt ${suggestion} à l’intérieur de export.`
				: `Utilisez plutôt ${suggestion}.`,
	);
});

it.each([
	undefined,
	"{}",
	'{"version":1,"export":{"format":"html","completionThreshold":1,"requireKnowledgeChecks":true,"passingScore":0.8}}',
	'{"version":1,"badge":true,"cloud":{"projectId":"p"}}',
	'{"cloud":[]}',
])("gives no warning for %s", async (source) => {
	if (source !== undefined) await writeFile(join(root, "praxity.json"), source);
	expect(await projectConfigWarnings(root, "en")).toEqual([]);
});

it("names every unusable field at once", async () => {
	await writeFile(
		join(root, "praxity.json"),
		'{"export":{"format":"pdf","completionThreshold":0.9,"passingScore":80}}',
	);
	await expect(completion()).rejects.toThrow(
		/export\.format must be[\s\S]*export\.passingScore must be/,
	);
});

it("reads saved rules and lets explicit zero, false and pass mark overrides win", async () => {
	const saved =
		'{"version":1,"export":{"format":"scorm-2004","completionThreshold":0.9,"requireKnowledgeChecks":true,"passingScore":0.8}}';
	await writeFile(join(root, "praxity.json"), saved);
	expect(await readProjectConfig(root)).toEqual({
		version: 1,
		export: {
			format: "scorm-2004",
			completionThreshold: 0.9,
			requireKnowledgeChecks: true,
			passingScore: 0.8,
		},
	});
	expect(await completion()).toEqual({
		completionThreshold: 0.9,
		requireKnowledgeChecks: true,
		passingScore: 0.8,
	});
	expect(
		await resolveCompletionSettings({
			projectDir: root,
			fallbackCompletionThreshold: 0.65,
			completionThreshold: 0,
			requireKnowledgeChecks: false,
			passingScore: 1,
		}),
	).toEqual({ completionThreshold: 0, requireKnowledgeChecks: false, passingScore: 1 });
	expect(await readFile(join(root, "praxity.json"), "utf8")).toBe(saved);
});

it.each([0, 1.5, "0.8", -1])(
	"refuses saved pass mark %s even when an override replaces it",
	async (passingScore) => {
		await writeFile(
			join(root, "praxity.json"),
			JSON.stringify({
				version: 1,
				export: {
					format: "scorm-1.2",
					completionThreshold: 0.9,
					requireKnowledgeChecks: true,
					passingScore,
				},
			}),
		);
		const message =
			"praxity.json export.passingScore must be a fraction above 0 through 1, such as 0.8. Fix or remove it.";
		await expect(readProjectConfig(root)).rejects.toThrow(message);
		await expect(completion()).rejects.toThrow(message);
		await expect(
			resolveCompletionSettings({
				projectDir: root,
				fallbackCompletionThreshold: 0.65,
				passingScore: 0.5,
			}),
		).rejects.toThrow(message);
	},
);
