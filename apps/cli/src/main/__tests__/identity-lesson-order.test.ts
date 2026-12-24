import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Lessons, newCourse, removeCourses } from "../../test-utils/identity-course";
import { projectDiskSnapshot } from "../../test-utils/interrupted-project-write";
import { runPraxityCli } from "../cli";

afterEach(removeCourses);

const runtime = { appVersion: "test", exportAssetsDir: "unused" };
const topics = {
	badges: ["Collect your badge at reception.", "Where is your badge?", "Reception"],
	lifting: ["Bend your knees first.", "How do you hold a box?", "Close to the body"],
	fire: ["Leave by the nearest exit.", "When may you go back?", "Once a warden says so"],
	hazards: ["Report spills right away.", "Who hears about spills?", "Facilities"],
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
};
const renumbered = {
	"week-3.prax": week(4, "fire", "lifting"),
	"week-4.prax": week(5, "hazards", "fire"),
};
const { "week-1.prax": week1, ...laterWeeks } = course;
const start = { "week-2.prax": course["week-2.prax"] };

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
	const pages = (first: string, second: string, nav = "") =>
		`# ${first}\n${nav}\nWait at the assembly point.\n\n# ${second}\n\nLabel every drum.\n`;
	const check = "Knowledge check";
	const nav = (label: string) => `nav: ${label}\n`;
	it.each<[string, string, string, string[], string[]]>([
		["one page", pages("Day 1", "Tools"), pages("Fire", "Tools"), ["Fire"], []],
		[
			"two pages with the same title",
			pages(check, check),
			pages("Check: fire", "Check: drums"),
			["Check: fire", "Check: drums"],
			[],
		],
		[
			"one of two pages with the same title",
			pages(check, check),
			pages("Check: fire", check),
			["Check: fire"],
			[],
		],
		[
			"a page whose nav label changed too",
			pages("Day 1", "Tools", nav("Start")),
			pages("Fire", "Tools", nav("Exits")),
			["Fire"],
			["Exits"],
		],
	])(
		"%s: undo, then the printed commands, keeps every ID",
		async (_, old, wanted, titles, navs) => {
			const current = await newCourse({ "01.prax": old });
			const before = await placeOf(current);
			const refused = await current.step({ "01.prax": wanted });
			expect(refused.exitCode).toBe(1);
			const message = JSON.parse(refused.stdout).error.message as string;
			expect(message).toContain(`run praxity inspect '${current.root}' --blocks`);
			const form = message.split("\n").find((line) => line.startsWith("praxity edit "));
			expect(form).toBe(
				`praxity edit '${current.root}' setPageTitle --at '<page address>' --arg 'title=<new title>'`,
			);
			await current.write({ "01.prax": old });
			const listed = await runPraxityCli(["inspect", current.root, "--blocks"], runtime);
			const addresses = JSON.parse(listed.stdout)
				.blocks.filter(({ kind }: { kind: string }) => kind === "page")
				.map(({ address }: { address: string }) => address);
			const edits = [
				...titles.map((title, index) => [
					"setPageTitle",
					"--at",
					addresses[index],
					"--arg",
					`title=${title}`,
				]),
				...navs.map((label) => [
					"setText",
					"--at",
					`${addresses[0]}.1`,
					"--arg",
					"field=value",
					"--arg",
					`text=${label}`,
				]),
			];
			for (const edit of edits)
				expect(await runPraxityCli(["edit", current.root, ...edit], runtime)).toMatchObject({
					exitCode: 0,
				});
			expect(await current.init()).toMatchObject({ exitCode: 0 });
			expect(await readLessons(current, { "01.prax": "" })).toEqual({ "01.prax": wanted });
			expect(await placeOf(current)).toEqual(before);
		},
	);

	it.each([
		["en", "1. In the lesson files, undo your changes", "'title=<new title>'"],
		["fr", "1. Dans les fichiers de leçon, annulez vos modifications", "'title=<nouveau titre>'"],
	])("export prints the same steps in %s", async (lang, undo, title) => {
		const current = await newCourse({ "01.prax": pages("Day 1", "Tools") });
		await current.write({ "01.prax": pages("Fire", "Tools") });
		const output = join(current.root, "course.pdf");
		const refused = await runPraxityCli(
			["export", current.root, "--format", "pdf", "--output", output, "--lang", lang],
			runtime,
		);
		expect(refused.exitCode).toBe(1);
		const { message } = JSON.parse(refused.stdout).error;
		expect(message).toContain(undo);
		expect(message).toContain(title);
		expect(message).not.toMatch(/\{\w+\}/u);
	});
});

describe("a week inserted in the middle keeps every ID", () => {
	const inserted = week(3, "drums", "lifting");
	it("when the files are renamed one at a time and the titles set with setPageTitle", async () => {
		const saved = await newCourse(laterWeeks);
		const before = await placeOf(saved);
		const finished = {
			...start,
			"week-3.prax": inserted,
			"week-4.prax": renumbered["week-3.prax"],
			"week-5.prax": renumbered["week-4.prax"],
		};
		expect((await saved.step(finished)).exitCode).toBe(1);
		const front = (text: string, number: number) =>
			text.replace(/title: Week \d/u, `title: Week ${number}`);
		const third = front(course["week-3.prax"], 4);
		const fourth = front(course["week-4.prax"], 5);
		await expectSteps(saved, [
			{ ...start, "week-3.prax": third, "week-4.prax": fourth },
			{ ...start, "week-3.prax": third, "week-5.prax": fourth },
			{ ...start, "week-4.prax": third, "week-5.prax": fourth },
		]);
		for (const [number, topic] of [
			[4, "fire"],
			[5, "hazards"],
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
		const moves: Record<string, string> = { "3": "4", "4": "5" };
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
			"title: Safety\nlessons: [week-1.prax, week-2.prax, drums.prax, week-3.prax, week-4.prax]\n",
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
			"title: Safety\nlessons: [week-1.prax, week-3.prax, week-4.prax]\n",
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

describe("renumbered lesson files", () => {
	const lesson = (topic: keyof typeof topics) => {
		const [text, question, right] = topics[topic];
		return `# About ${topic}\n\n${text}\n\n${choice(question, right)}`;
	};
	const saved = {
		"01.prax": lesson("badges"),
		"02.prax": lesson("lifting"),
		"03.prax": lesson("fire"),
	};
	const titled = (title: string) => `---\ntitle: ${title}\n---\n${lesson("lifting")}`;
	const swapped = { ...saved, "02.prax": saved["03.prax"], "03.prax": saved["02.prax"] };
	const inserted = {
		"01.prax": saved["01.prax"],
		"02.prax": lesson("hazards"),
		"03.prax": saved["02.prax"],
		"04.prax": saved["03.prax"],
	};

	it.each([
		["swapped", "en", swapped, "03.prax:1 has the text of a page or block saved in 02.prax"],
		[
			"swapped",
			"fr",
			swapped,
			"03.prax:1 contient le texte d'une page ou d'un bloc enregistré dans 02.prax",
		],
		["inserted", "en", inserted, "03.prax:1 has the text of a page or block saved in 02.prax"],
		[
			"inserted",
			"fr",
			inserted,
			"03.prax:1 contient le texte d'une page ou d'un bloc enregistré dans 02.prax",
		],
	] as const)("%s in one go are refused by every command (%s)", async (_, lang, files, text) => {
		const current = await newCourse(saved);
		await current.write(files);
		const before = await projectDiskSnapshot(current.root);
		const output = join(current.root, "course.pdf");
		const commands = [
			["identity", "init", current.root, "--lang", lang],
			["export", current.root, "--format", "pdf", "--output", output, "--lang", lang],
		];
		for (const command of commands) {
			const refused = await runPraxityCli(command, runtime);
			expect(refused.exitCode).toBe(1);
			const { message } = JSON.parse(refused.stdout).error;
			expect(message).toContain(text);
			expect(message).not.toMatch(/\{\w+\}/u);
		}
		const edit = ["edit", current.root, "setPageTitle", "--at", "01.prax#1", "--arg", "title=New"];
		expect((await runPraxityCli(edit, runtime)).exitCode).not.toBe(0);
		expect(await projectDiskSnapshot(current.root)).toEqual(before);
	});

	it("are refused with the renaming steps when one is renamed and edited in one go", async () => {
		const current = await newCourse(saved);
		const { "03.prax": third, ...others } = saved;
		const refused = await current.step({ ...others, "fire.prax": `${third}\nAsk a warden.\n` });
		expect(refused.exitCode).toBe(1);
		const { message } = JSON.parse(refused.stdout).error;
		expect(message).toContain("If you renamed or renumbered lesson files: ");
		expect(message).not.toContain("saved in 03.prax");
	});

	it("are refused with the renaming steps when one is renamed and edited beside a new one", async () => {
		const long = `${lesson("fire")}\n${Object.values(topics)
			.map(([text]) => `Read this twice. ${text}\n`)
			.join("\n")}`;
		const others = { "01.prax": saved["01.prax"], "02.prax": saved["02.prax"] };
		const current = await newCourse({ ...others, "03.prax": long });
		const refused = await current.step({
			...others,
			"05.prax": `${long}\nAsk a warden.\n`,
			"06.prax": lesson("hazards"),
		});
		expect(refused.exitCode).toBe(1);
		const { message } = JSON.parse(refused.stdout).error;
		expect(message).toContain("If you renamed or renumbered lesson files: ");
		expect(message).not.toContain("repeats a block that already has an ID");
	});

	it.each<[string, Lessons, Lessons, Lessons]>([
		[
			"two lessons with the same pages get new titles",
			{ "01.prax": titled("Boxes"), "02.prax": titled("Barrels") },
			{ "01.prax": titled("Small boxes"), "02.prax": titled("Barrels") },
			{ "01.prax": titled("Small boxes"), "02.prax": titled("Large barrels") },
		],
		[
			"two lessons exchange a page",
			{
				"01.prax": `${lesson("badges")}\n${lesson("lifting")}`,
				"02.prax": `${lesson("fire")}\n${lesson("drums")}`,
			},
			{
				"01.prax": lesson("badges"),
				"02.prax": `${lesson("lifting")}\n${lesson("fire")}\n${lesson("drums")}`,
			},
			{
				"01.prax": `${lesson("badges")}\n${lesson("fire")}`,
				"02.prax": `${lesson("lifting")}\n${lesson("drums")}`,
			},
		],
	])("keep every ID when %s one change at a time", async (_, old, first, both) => {
		const current = await newCourse(old);
		const before = await current.records();
		const refused = await current.step(both);
		expect(refused.exitCode).toBe(1);
		expect(refused.stderr).toContain("undo your changes, make them again one at a time");
		await expectSteps(current, [old, first, both]);
		const after = new Map((await current.records()).map((node) => [node.id, node]));
		for (const { id, file, kind, type, text } of before) {
			if (kind === "lesson") expect(after.get(id)).toMatchObject({ file });
			else expect(after.get(id)).toMatchObject({ type, text });
			if (kind === "block" && both[file].includes(text))
				expect(after.get(id)).toMatchObject({ file });
		}
	});

	it("keep every ID when they are renamed one at a time", async () => {
		const current = await newCourse(saved);
		const before = await placeOf(current);
		const { "01.prax": first, "02.prax": second, "03.prax": third } = saved;
		await expectSteps(current, [
			{ "01.prax": first, "02.prax": second, "04.prax": third },
			{ "01.prax": first, "03.prax": second, "04.prax": third },
			inserted,
		]);
		const after = await placeOf(current);
		const moves: Record<string, string> = { "02": "03", "03": "04" };
		for (const [id, place] of before)
			expect(after.get(id)).toBe(place.replace(/^\d\d/u, (name) => moves[name] ?? name));
	});

	it("keep every ID when pages move into a new file that already has a page", async () => {
		const page = (topic: keyof typeof topics) => `${lesson(topic)}\n`;
		const whole = `${page("lifting")}${page("fire")}${page("drums")}`;
		const current = await newCourse({ "01.prax": saved["01.prax"], "02.prax": whole });
		const before = await placeOf(current);
		const moved = `${page("hazards")}${page("fire")}${page("drums")}`;
		const split = { "01.prax": saved["01.prax"], "02.prax": page("lifting"), "03.prax": moved };
		const refused = await current.step(split);
		expect(refused.exitCode).toBe(1);
		expect(refused.stderr).toContain("If you moved pages into a new lesson file: put them back");
		await expectSteps(current, [
			{ "01.prax": saved["01.prax"], "02.prax": whole, "03.prax": page("hazards") },
			split,
		]);
		const after = await placeOf(current);
		for (const id of before.keys()) expect(after.has(id)).toBe(true);
	});
});
