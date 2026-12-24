import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Lessons, newCourse, removeCourses } from "../../test-utils/identity-course";
import { runPraxityCli } from "../cli";

afterEach(removeCourses);

const runtime = { appVersion: "test", exportAssetsDir: "unused" };
const topics = {
	badges: ["Collect your badge at reception.", "Where is your badge?", "Reception"],
	lifting: ["Bend your knees first.", "How do you hold a box?", "Close to the body"],
	fire: ["Leave by the nearest exit.", "When may you go back?", "Once a warden says so"],
	hazards: ["Report spills right away.", "Who hears about spills?", "Facilities"],
	ladders: ["Use a ladder on level ground.", "Where does a ladder stand?", "On level ground"],
	drums: ["Label every drum.", "What goes on a drum?", "A label"],
};
const choice = (question: string, right: string) =>
	`::: choice ${question}\n(x) ${right}\n( ) Anywhere\n( ) None of these\n:::\n`;
function week(number: number, topic: keyof typeof topics, previous?: keyof typeof topics) {
	const [text, question, right] = topics[topic];
	const recall = previous
		? `# Quick recall from week ${number - 1}\n\n${choice(`Recall: ${topics[previous][1]}`, topics[previous][2])}\n`
		: "";
	return `---\ntitle: Week ${number}\n---\n# Week ${number}: ${topic}\n\n${text}\n\n${recall}# Knowledge check\n\n${choice(question, right)}`;
}
const course: Lessons = {
	"week-1.prax": week(1, "badges"),
	"week-2.prax": week(2, "lifting", "badges"),
	"week-3.prax": week(3, "fire", "lifting"),
	"week-4.prax": week(4, "hazards", "fire"),
	"week-5.prax": week(5, "ladders", "hazards"),
};
const renumbered = {
	"week-3.prax": week(4, "fire", "lifting"),
	"week-4.prax": week(5, "hazards", "fire"),
	"week-5.prax": week(6, "ladders", "hazards"),
};
const { "week-1.prax": week1, "week-2.prax": week2 } = course;
const start = { "week-1.prax": week1, "week-2.prax": week2 };

type Course = Awaited<ReturnType<typeof newCourse>>;
const placeOf = async (course: Course) =>
	new Map(
		(await course.records()).map(({ id, file, type, kind, text, parent }) => [
			id,
			`${file} ${type} ${parent} ${kind === "block" ? text.slice(0, 20) : ""}`,
		]),
	);
async function expectSteps(course: Course, steps: Lessons[]) {
	for (const files of steps) expect(await course.step(files)).toMatchObject({ exitCode: 0 });
}

async function follow(course: Course, message: string, written: Lessons) {
	const files = { ...written };
	for (const [, file, line, title] of message.matchAll(/^(\S+\.prax):(\d+): (# .*)$/gmu)) {
		const lines = files[file].split("\n");
		lines[Number(line) - 1] = title;
		files[file] = lines.join("\n");
	}
	await course.write(files);
	const commands = message.split("\n").filter((line) => line.startsWith("praxity edit "));
	for (const command of commands) {
		const args = [...command.matchAll(/(?:'[^']*'|"[^"]*"|[^\s'"])+/gu)].map(([word]) =>
			word.replace(/'([^']*)'|"([^"]*)"/gu, (_, single, double) => single ?? double),
		);
		const edit = await runPraxityCli(args.slice(1), runtime);
		expect(edit.exitCode, `${command}\n${edit.stderr}`).toBe(0);
	}
	return commands.length;
}
const readLessons = async (course: Course, files: Lessons): Promise<Lessons> =>
	Object.fromEntries(
		await Promise.all(
			Object.keys(files).map(async (file) => [
				file,
				await readFile(join(course.root, file), "utf8"),
			]),
		),
	);

describe("page titles edited by hand", () => {
	const days = (...numbers: number[]) =>
		numbers
			.map((day) => `# Day ${day}\n\n${choice("Did you check your harness?", "Yes")}`)
			.join("\n");
	const text = "Wait at the assembly point.";
	it.each<[string, Lessons, Lessons, number]>([
		["every numbered title in three lessons", course, { ...start, ...renumbered }, 6],
		[
			"a page without content, beside another edit",
			{ "01.prax": `# Start\n\n${text}\n\n# Break\n` },
			{ "01.prax": `# Start\n\n${text}\n\nAsk a warden.\n\n# Pause\n` },
			1,
		],
		[
			"a page without content",
			{ "01.prax": `# Start\n\n${text}\n\n# Break\n` },
			{ "01.prax": `# Start\n\n${text}\n\n# Pause\n` },
			1,
		],
		[
			"a page with a setting that also gained a paragraph",
			{ "01.prax": `# Start {hideTitle}\n\n${text}\n` },
			{ "01.prax": `# Evacuation {hideTitle}\n\n${text}\n\nAsk a warden.\n` },
			1,
		],
		[
			"a year, quotes and an apostrophe",
			{ "01.prax": `# Plan\n\n${text}\n\n# Goals\n\n${topics.drums[0]}\n` },
			{ "01.prax": `# 2027\n\n${text}\n\n# What's "done"?\n\n${topics.drums[0]}\n` },
			2,
		],
		[
			"no-break spaces, and an old title with replacement signs",
			{ "01.prax": `# Semaine 1\u00a0: $& et $1\n\n${text}\n` },
			{ "01.prax": `# Mardi\u00a0: gants\u202f!\n\n${text}\n` },
			1,
		],
		[
			"a retitled page that also moved",
			{ "01.prax": `# Start\n\n${text}\n\n# Break\n\n${topics.drums[0]}\n` },
			{ "01.prax": `# Pause\n\n${topics.drums[0]}\n\n# Start\n\n${text}\n` },
			1,
		],
	])(
		"%s: the printed steps set them and keep every ID",
		async (_, saved, wanted, count) => {
			const current = await newCourse(saved);
			const before = await placeOf(current);
			const refused = await current.step(wanted);
			expect(refused.exitCode).toBe(1);
			const steps = JSON.parse(refused.stdout).error.message as string;
			expect(await follow(current, steps, wanted)).toBe(count);
			expect(await readLessons(current, wanted)).toEqual(wanted);
			expect(await current.init()).toMatchObject({ exitCode: 0 });
			const after = await placeOf(current);
			for (const [id, place] of before) expect(after.get(id)).toBe(place);
		},
		30_000,
	);

	it.each([
		["en", "1. Put these old titles back", "3. Export again."],
		["fr", "1. Remettez ces anciens titres", "3. Relancez l'export."],
	])("export prints the same steps in %s", async (lang, first, last) => {
		const current = await newCourse({ "01.prax": `# Break\n` });
		await current.write({ "01.prax": `# Pause\n` });
		const refused = await runPraxityCli(
			[
				"export",
				current.root,
				"--format",
				"pdf",
				"--output",
				join(current.root, "course.pdf"),
				"--lang",
				lang,
			],
			runtime,
		);
		expect(refused.exitCode).toBe(1);
		const steps = JSON.parse(refused.stdout).error.message as string;
		expect(steps).toContain(first);
		expect(steps).toContain(last);
		expect(steps).toContain("\n01.prax:1: # Break\n");
		expect(steps).toContain("setPageTitle --at '01.prax#1' --arg 'title=Pause'\n");
	});

	const page = (title: string, right: string) =>
		`# ${title}\n\n${choice("Who lifts with you?", right)}\n`;
	it.each<[string, Lessons, Lessons]>([
		[
			"a page was duplicated",
			{ "01.prax": page("Lifting", "A colleague") },
			{ "01.prax": page("At the dock", "A trained colleague") + page("Upstairs", "A colleague") },
		],
		[
			"one of two pages with the same question got another one",
			{ "01.prax": days(1, 2) },
			{ "01.prax": `${days(2)}\n${page("Day 3", "A colleague")}` },
		],
		[
			"a page took its neighbour's old title and the neighbour isn't the only one of its kind",
			{ "01.prax": `${days(1)}\n# Day 2\n\n${text}\n`, "02.prax": `# Start\n\n${text}\n` },
			{ "01.prax": `${days(2)}\n# Day 3\n\n${text}\n`, "02.prax": `# Start\n\n${text}\n` },
		],
		[
			"pages with the same question could be retitled or moved",
			{ "01.prax": days(1, 2, 3) },
			{ "01.prax": days(2, 3, 4) },
		],
		[
			"one of two pages with the same question went to another lesson",
			{ "01.prax": days(1), "02.prax": `# Tools\n\n${text}\n` },
			{ "01.prax": days(2), "02.prax": `# Tools\n\n${text}\n\n${days(1)}` },
		],
		[
			"a retitled page's settings changed too",
			{ "01.prax": "# Break\n" },
			{ "01.prax": "# Pause {hideTitle}\n" },
		],
		["a title has braces", { "01.prax": "# Break\n" }, { "01.prax": "# Pause \\{short\\}\n" }],
		[
			"an empty page made way for one with content",
			{ "01.prax": "# Break\n" },
			{ "01.prax": `# Evacuation\n\n${text}\n` },
		],
		[
			"a page made way for another",
			{ "01.prax": `# Start\n\n${text}\n` },
			{ "01.prax": `# Ladders\n\n${topics.ladders[0]}\n` },
		],
		[
			"another lesson lost a paragraph too",
			{ "01.prax": "# Break\n", "02.prax": `# Start\n\n${text}\n\n${topics.ladders[0]}\n` },
			{ "01.prax": "# Pause\n", "02.prax": `# Start\n\n${text}\n` },
		],
	])("prints no commands when %s", async (_, saved, wanted) => {
		const refused = await (await newCourse(saved)).step(wanted);
		expect(refused.exitCode).toBe(1);
		expect(refused.stdout).toContain("--rederive --confirm-unpublished");
		expect(refused.stdout).not.toContain("setPageTitle --at '");
	});
});

describe("a week inserted in the middle keeps every ID", () => {
	const inserted = week(3, "drums", "lifting");
	it("when the files are renamed one at a time and the titles set with setPageTitle", async () => {
		const saved = await newCourse(course);
		const before = await placeOf(saved);
		const finished = {
			...start,
			"week-3.prax": inserted,
			"week-4.prax": renumbered["week-3.prax"],
			"week-5.prax": renumbered["week-4.prax"],
			"week-6.prax": renumbered["week-5.prax"],
		};
		expect((await saved.step(finished)).exitCode).toBe(1);
		const front = (text: string, number: number) =>
			text.replace(/title: Week \d/u, `title: Week ${number}`);
		const third = front(course["week-3.prax"], 4);
		const fourth = front(course["week-4.prax"], 5);
		const fifth = front(course["week-5.prax"], 6);
		await expectSteps(saved, [
			{ ...start, "week-3.prax": third, "week-4.prax": fourth, "week-5.prax": fifth },
			{ ...start, "week-3.prax": third, "week-4.prax": fourth, "week-6.prax": fifth },
			{ ...start, "week-3.prax": third, "week-5.prax": fourth, "week-6.prax": fifth },
			{ ...start, "week-4.prax": third, "week-5.prax": fourth, "week-6.prax": fifth },
		]);
		for (const [number, topic] of [
			[4, "fire"],
			[5, "hazards"],
			[6, "ladders"],
		] as const)
			for (const [address, title] of [
				[2, `Week ${number}: ${topic}`],
				[3, `Quick recall from week ${number - 1}`],
			]) {
				const edit = await runPraxityCli(
					[
						"edit",
						saved.root,
						"setPageTitle",
						"--at",
						`week-${number}.prax#${address}`,
						"--arg",
						`title=${title}`,
					],
					runtime,
				);
				expect(edit.exitCode, edit.stderr).toBe(0);
			}
		const { "week-3.prax": _, ...others } = finished;
		expect(await readLessons(saved, others)).toEqual(others);
		await expectSteps(saved, [finished]);
		const after = await placeOf(saved);
		const moves: Record<string, string> = { "3": "4", "4": "5", "5": "6" };
		for (const [id, place] of before)
			expect(after.get(id)).toBe(place.replace(/(?<=^week-)\d/u, (digit) => moves[digit] ?? digit));
	});

	it("when the files keep their names and the lessons list sets the order", async () => {
		const saved = await newCourse(course);
		const before = await placeOf(saved);
		await saved.write({
			...course,
			"drums.prax": week(3, "drums", "lifting")
				.replace("# Week 3", "# New week")
				.replace("week 2", "lifting"),
			"week-1.prax": `${week1}\nAsk at the front desk.\n`,
			"week-4.prax": `${course["week-4.prax"]}\nReport it on the form too.\n`,
		});
		await writeFile(
			join(saved.root, "course.yaml"),
			"title: Safety\nlessons: [week-1.prax, week-2.prax, drums.prax, week-3.prax, week-4.prax, week-5.prax]\n",
		);
		expect(await saved.init()).toMatchObject({ exitCode: 0 });
		const after = await placeOf(saved);
		for (const [id, place] of before) expect(after.get(id)).toBe(place);
	});
});

describe("content can leave a published course without changing other IDs", () => {
	it("by taking a lesson off the lessons list and keeping its file", async () => {
		const saved = await newCourse(course);
		const before = await placeOf(saved);
		await writeFile(
			join(saved.root, "course.yaml"),
			"title: Safety\nlessons: [week-1.prax, week-3.prax, week-4.prax, week-5.prax]\n",
		);
		expect(await saved.init()).toMatchObject({ exitCode: 0 });
		expect(await placeOf(saved)).toEqual(before);
	});

	it.each([
		["deletePage", "week-2.prax#4", 7],
		["deleteBlocks", "week-2.prax#4.1", 5],
		["deleteBlocks", "week-2.prax#4.1.2", 1],
	])("with praxity edit %s at %s", async (operation, address, gone) => {
		const saved = await newCourse(course);
		const before = await placeOf(saved);
		const edit = await runPraxityCli(["edit", saved.root, operation, "--at", address], runtime);
		expect(edit.exitCode, edit.stderr).toBe(0);
		expect(await saved.init()).toMatchObject({ exitCode: 0 });
		const after = await placeOf(saved);
		expect([...before].filter(([id]) => !after.has(id))).toHaveLength(gone);
		for (const [id, place] of after) expect(place).toBe(before.get(id));
	});
});
