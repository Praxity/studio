import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { projectDiskSnapshot } from "../../test-utils/interrupted-project-write";
import { runPraxityCli } from "../cli";
import { resolveLessonSources } from "../lesson-source";

type Lessons = Record<string, string>;
const runtime = { appVersion: "test", exportAssetsDir: "unused" };
const roots: string[] = [];
afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true })));
});

const lesson = (title: string, body: string, question: string, right: string, wrong: string) =>
	`# ${title}\n\n${body}\n\n# Knowledge check\n\n::: choice ${question}\n(x) ${right}\n( ) ${wrong}\n:::\n`;
const welcome = lesson(
	"Welcome aboard",
	"Meet the team and collect your badge at reception.",
	"Where do you collect your badge?",
	"Reception",
	"The parking lot",
);
const lifting = lesson(
	"Lifting safely",
	"Bend your knees and keep the load close to your body.",
	"How should you hold a heavy box?",
	"Close to the body",
	"At arm's length",
);
const fire = lesson(
	"Fire drills",
	"Leave by the nearest marked exit and wait at the assembly point.",
	"When may you go back inside?",
	"Once a warden says so",
	"When the noise stops",
);
const hazards = lesson(
	"Reporting hazards",
	"Tell facilities about spills, broken lights and blocked corridors.",
	"Who receives a hazard report?",
	"Facilities",
	"Payroll",
);
const course: Lessons = { "01.prax": welcome, "02.prax": lifting, "03.prax": fire };
const questionOf = (source: string) => source.slice(source.indexOf("::: choice"));
const firstPageOf = (source: string) => source.slice(0, source.indexOf("# Knowledge check"));

async function newCourse(files: Lessons) {
	const root = await mkdtemp(join(tmpdir(), "identity-contested-"));
	roots.push(root);
	const write = async (next: Lessons) => {
		for (const name of await readdir(root)) if (name.endsWith(".prax")) await rm(join(root, name));
		for (const [name, text] of Object.entries(next)) await writeFile(join(root, name), text);
		await writeFile(
			join(root, "course.yaml"),
			`title: Safety\nlessons: [${Object.keys(next).sort().join(", ")}]\n`,
		);
	};
	const init = (...flags: string[]) => runPraxityCli(["identity", "init", root, ...flags], runtime);
	const step = async (next: Lessons) => {
		await write(next);
		return init();
	};
	const records = async () => {
		const { identity } = await resolveLessonSources(root);
		const nodes = Object.assign({}, ...identity.snapshots.map((snapshot) => snapshot.nodes));
		return identity.sourceMappings.map(({ id, file }) => ({
			id,
			file,
			kind: nodes[id].kind as string,
			type: nodes[id].type as string,
			text: nodes[id].matchText as string,
			parent: nodes[id].parent as string | null,
		}));
	};
	expect((await step(files)).exitCode).toBe(0);
	return { root, write, init, step, records };
}
const without = (text: string, part: string) => text.replace(part, "");

const copied = `${fire}\n${questionOf(lifting)}`;
const changes: [string, (source: string) => string][] = [
	["setting", (source) => source.replace("heavy box?", "heavy box? {attempts=3}")],
	["wording", (source) => source.replace("How should you hold", "How should you carry")],
	[
		"correct answer",
		(source) => source.replace("(x) Close", "( ) Close").replace("( ) At", "(x) At"),
	],
];

describe("a copied question whose original changed", () => {
	it.each([
		[
			"en",
			"Identity initialization refused: 03.prax:12 has the text of a page or block saved in 02.prax, and 02.prax:7 is new or changed where that text used to be.",
			["If you copied the text: ", "If you moved the text or renumbered lessons: "],
			"Export refused: 03.prax:12 has the text",
			"Then export again.",
		],
		[
			"fr",
			"Initialisation des identités refusée : 03.prax:12 contient le texte d'une page ou d'un bloc enregistré dans 02.prax, et 02.prax:7 est nouveau ou modifié à l'endroit où se trouvait ce texte.",
			[
				"Si vous avez copié le texte : ",
				"Si vous avez déplacé le texte ou renuméroté des leçons : ",
			],
			"Export refusé : 03.prax:12 contient le texte",
			"Relancez ensuite l'export.",
		],
	])(
		"is refused in %s with a way out for a copy and for a move",
		async (lang, first, ways, exported, again) => {
			const { root, write } = await newCourse(course);
			await write({ ...course, "02.prax": changes[1][1](lifting), "03.prax": copied });
			const before = await projectDiskSnapshot(root);
			const init = await runPraxityCli(["identity", "init", root, "--lang", lang], runtime);
			expect(init.exitCode).toBe(1);
			const text = init.stderr + init.stdout;
			expect(text).toContain(first);
			for (const way of ways) expect(text).toContain(way);
			const refused = await runPraxityCli(
				["export", root, "--format", "pdf", "--output", join(root, "course.pdf"), "--lang", lang],
				runtime,
			);
			expect(refused.exitCode).not.toBe(0);
			expect(refused.stderr + refused.stdout).toContain(exported);
			expect(refused.stderr + refused.stdout).toContain(again);
			expect(await projectDiskSnapshot(root)).toEqual(before);
		},
	);

	it.each(changes)(
		"keeps its page, question and option IDs after a new %s",
		async (name, change) => {
			const { root, write, step, records } = await newCourse(course);
			const original = await records();
			const copyOut = { ...course, "02.prax": change(lifting) };
			const wanted = { ...copyOut, "03.prax": copied };
			expect((await step(wanted)).exitCode).toBe(1);
			expect((await step(copyOut)).exitCode).toBe(name === "wording" ? 1 : 0);
			if (name === "wording") {
				await write(course);
				const edit = await runPraxityCli(
					[
						"edit",
						root,
						"setText",
						"--at",
						"02.prax#2.1",
						"--arg",
						"field=subject",
						"--arg",
						"text=How should you carry a heavy box?",
					],
					runtime,
				);
				expect(edit.exitCode).toBe(0);
				expect(await readFile(join(root, "02.prax"), "utf8")).toBe(wanted["02.prax"]);
			}
			expect((await step(wanted)).exitCode).toBe(0);
			const after = await records();
			const place = (all: typeof after, file: string) =>
				all
					.filter((node) => node.file === file && node.type !== "reader-role:stem")
					.map(({ id, kind }) => `${kind} ${id}`);
			expect(place(after, "02.prax")).toEqual(place(original, "02.prax"));
			const saved = new Set(original.filter(({ file }) => file === "02.prax").map(({ id }) => id));
			expect(after.filter(({ id, file }) => file === "03.prax" && saved.has(id))).toEqual([]);
		},
	);

	it("stops an edit to another lesson and leaves every file as it was", async () => {
		const { root, write } = await newCourse(course);
		await write({ ...course, "02.prax": changes[1][1](lifting), "03.prax": copied });
		const before = await projectDiskSnapshot(root);
		const edit = await runPraxityCli(
			[
				"edit",
				root,
				"setText",
				"--at",
				"01.prax#1",
				"--arg",
				"field=subject",
				"--arg",
				"text=Welcome to the team",
				"--json",
			],
			runtime,
		);
		expect(edit.exitCode).toBe(16);
		expect(edit.stdout + edit.stderr).toContain("identity-retirement-pending");
		expect(await projectDiskSnapshot(root)).toEqual(before);
	});

	it("can start again with new IDs in a course that was never published", async () => {
		const { write, init } = await newCourse(course);
		await write({ ...course, "02.prax": changes[1][1](lifting), "03.prax": copied });
		expect((await init("--rederive", "--confirm-unpublished")).exitCode).toBe(0);
		expect((await init()).exitCode).toBe(0);
	});
});

describe("grouping a saved block with a new one on its page keeps every ID", () => {
	const image = (file: string, alt: string) => `![${alt}](/assets/${file}.png)\n`;
	const page = (body: string) => `# Lifting safely\n\nBend your knees.\n\n${body}`;
	const [saved, added] = [questionOf(lifting), questionOf(hazards)];
	const [box, belt] = [image("box", "A heavy box"), image("belt", "A lifting belt")];
	it.each([
		["a question in an accordion", saved, `::: accordion\n:: One\n${saved}\n:: Two\n${added}:::\n`],
		["an image in columns", box, `::: columns\n::\n${box}\n::\n${belt}:::\n`],
	])("%s", async (_, before, grouped) => {
		const { step, records } = await newCourse({ "01.prax": page(before) });
		const original = await records();
		expect((await step({ "01.prax": page(grouped) })).exitCode).toBe(0);
		const after = new Map((await records()).map((node) => [node.id, node]));
		expect(after.size).toBeGreaterThan(original.length);
		for (const { id, kind, type } of original) expect(after.get(id)).toMatchObject({ kind, type });
	});
});

describe("changing the copy first, then the original with praxity edit, keeps the IDs", () => {
	const question = questionOf(lifting);
	const inNote = lifting.replace(question, `::: note\n${question}:::\n`);
	const warehouse = (source: string) =>
		source.replace("Lifting safely", "Lifting in the warehouse");
	const second = `\n# Practice\n\n${question}`;
	it.each<[string, Lessons, Lessons, string[], string, number]>([
		[
			"copied lesson, then the note round the original question is removed",
			{ "01.prax": inNote },
			{ "02.prax": warehouse(inNote) },
			["wrapIn", "--at", "01.prax#2.1", "--arg", "unwrap=true"],
			lifting,
			1,
		],
		[
			"copied lesson, then the original page heading is removed",
			{ "01.prax": lifting },
			{ "02.prax": warehouse(lifting) },
			["mergePage", "--at", "01.prax#2"],
			lifting.replace("# Knowledge check\n", ""),
			2,
		],
		[
			"duplicated page, then the original is retitled",
			{ "01.prax": lifting },
			{ "01.prax": lifting + second },
			["setText", "--at", "01.prax#2", "--arg", "field=subject", "--arg", "text=Check yourself"],
			lifting.replace("Knowledge check", "Check yourself") + second,
			0,
		],
	])("%s", async (_, files, copy, edit, expected, gone) => {
		const { root, init, step, records } = await newCourse(files);
		const original = await records();
		expect((await step({ ...files, ...copy })).exitCode).toBe(0);
		expect((await runPraxityCli(["edit", root, ...edit], runtime)).exitCode).toBe(0);
		expect(await readFile(join(root, "01.prax"), "utf8")).toBe(expected);
		expect((await init()).exitCode).toBe(0);
		const after = new Map((await records()).map((node) => [node.id, node]));
		const choice = original.find(({ type }) => type === "choice");
		const kept = (await records()).find(({ id }) => id === choice?.id);
		expect(kept?.file).toBe("01.prax");
		const owner = after.get(kept?.parent as string);
		expect(owner?.text).not.toContain("Practice");
		expect(original.filter(({ id }) => !after.has(id))).toHaveLength(gone);
		for (const { id } of original) expect([undefined, "01.prax"]).toContain(after.get(id)?.file);
	});
});

describe("the way out for moved text and renumbered lessons keeps every ID", () => {
	const more = "\nAsk your supervisor if anything is unclear.\n";
	const question = questionOf(lifting);
	const page = firstPageOf(lifting);
	it.each<[string, Lessons, Lessons[], string[]]>([
		[
			"renumbered lessons and a new one that repeats a paragraph",
			{
				"01.prax": welcome,
				"02.prax": `${hazards}\nBend your knees and keep the load close to your body.\n`,
				"03.prax": lifting + more,
				"04.prax": fire + more,
			},
			[{ "01.prax": welcome, "03.prax": lifting, "04.prax": fire }],
			[],
		],
		[
			"a question moved with a new one in its place",
			{
				...course,
				"02.prax": lifting.replace(question, questionOf(hazards)),
				"03.prax": `${fire}\n${question}`,
			},
			[{ ...course, "02.prax": without(lifting, question), "03.prax": `${fire}\n${question}` }],
			["How should you hold a heavy box? Close to the body At arm's length"],
		],
		[
			"a page moved with a new one in its place",
			{
				...course,
				"02.prax": lifting.replace(page, firstPageOf(hazards)),
				"03.prax": `${fire}\n${page}`,
			},
			[{ ...course, "02.prax": without(lifting, page), "03.prax": `${fire}\n${page}` }],
			["Lifting safely Bend your knees and keep the load close to your body."],
		],
	])("%s", async (_, wanted, moves, movedText) => {
		const { step, records } = await newCourse(course);
		const original = await records();
		expect((await step(wanted)).exitCode).toBe(1);
		for (const files of [course, ...moves, wanted]) expect((await step(files)).exitCode).toBe(0);
		const after = new Map((await records()).map((node) => [node.id, node]));
		for (const { id, kind, type, text } of original)
			expect(after.get(id)).toMatchObject(
				kind === "lesson" || kind === "page" ? { kind } : { kind, type, text },
			);
		expect(
			original.filter(({ id, parent }) => after.get(id)?.parent !== parent).map(({ text }) => text),
		).toEqual(movedText);
	});

	it("two swapped lessons, one with a reworded question", async () => {
		const { root, init, step, records } = await newCourse(course);
		const original = await records();
		const reworded = fire.replace("When may you", "When can you");
		const wanted = { "01.prax": welcome, "02.prax": reworded, "03.prax": lifting };
		expect((await step(wanted)).exitCode).toBe(1);
		for (const files of [course, { "01.prax": welcome, "02.prax": fire, "03.prax": lifting }])
			expect((await step(files)).exitCode).toBe(0);
		const edit = await runPraxityCli(
			[
				"edit",
				root,
				"setText",
				"--at",
				"02.prax#2.1",
				"--arg",
				"field=subject",
				"--arg",
				"text=When can you go back inside?",
			],
			runtime,
		);
		expect(edit.exitCode).toBe(0);
		expect(await readFile(join(root, "02.prax"), "utf8")).toBe(reworded);
		expect((await init()).exitCode).toBe(0);
		const after = new Map((await records()).map((node) => [node.id, node]));
		const moved: Record<string, string> = { "02.prax": "03.prax", "03.prax": "02.prax" };
		for (const { id, file, type } of original)
			if (type !== "reader-role:stem") expect(after.get(id)?.file).toBe(moved[file] ?? file);
	});
});

describe("lessons renamed or renumbered and edited before one identity init", () => {
	const end = "\n![Example Co-op](/assets/logo.png)\n\n---\n\nPress Next to continue.\n";
	const more = "\nAsk your supervisor if anything is unclear.\n";
	const [one, two, three, added] = [welcome, lifting, fire, hazards].map((text) => text + end);
	it.each<[string, Lessons, Record<string, string>]>([
		[
			"new lesson 2",
			{ "01.prax": one, "02.prax": added, "03.prax": two + more, "04.prax": three + more },
			{ "01.prax": "01.prax", "02.prax": "03.prax", "03.prax": "04.prax" },
		],
		[
			"two swapped",
			{ "01.prax": one, "02.prax": three + more, "03.prax": two },
			{ "01.prax": "01.prax", "02.prax": "03.prax", "03.prax": "02.prax" },
		],
		[
			"one renamed",
			{ "01.prax": one, "lifting.prax": two + more, "03.prax": three },
			{ "01.prax": "01.prax", "02.prax": "lifting.prax", "03.prax": "03.prax" },
		],
	])("%s: every saved ID follows its lesson", async (_, next, moves) => {
		const { step, init, records } = await newCourse({
			"01.prax": one,
			"02.prax": two,
			"03.prax": three,
		});
		const original = await records();
		expect((await step(next)).exitCode).toBe(0);
		const after = new Map((await records()).map((node) => [node.id, node]));
		for (const { id, file, kind, type } of original)
			expect(after.get(id)).toMatchObject({ kind, type, file: moves[file] });
		expect((await init()).stdout).toContain('"changed":false');
	});
});
