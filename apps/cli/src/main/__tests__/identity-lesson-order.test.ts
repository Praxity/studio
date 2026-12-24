import { writeFile } from "node:fs/promises";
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
	new Map((await course.records()).map(({ id, file, type }) => [id, `${file} ${type}`]));
async function expectSteps(course: Course, steps: Lessons[]) {
	for (const files of steps) expect(await course.step(files)).toMatchObject({ exitCode: 0 });
}

describe("a week inserted in the middle, with the later weeks renumbered, keeps every ID", () => {
	const inserted = week(3, "drums", "lifting");
	it("when the files and page titles are renumbered one lesson at a time", async () => {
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
		const { "week-3.prax": third, "week-4.prax": fourth, "week-5.prax": fifth } = course;
		await expectSteps(
			saved,
			[
				course,
				{ ...start, "week-3.prax": third, "week-4.prax": fourth, "week-6.prax": fifth },
				{ ...start, "week-3.prax": third, "week-5.prax": fourth, "week-6.prax": fifth },
				{ ...start, "week-4.prax": third, "week-5.prax": fourth, "week-6.prax": fifth },
				{
					...start,
					"week-4.prax": third,
					"week-5.prax": fourth,
					"week-6.prax": finished["week-6.prax"],
				},
				{ ...finished, "week-3.prax": "", "week-4.prax": third },
				{ ...finished, "week-3.prax": "" },
				finished,
			].map((files) => Object.fromEntries(Object.entries(files).filter(([, text]) => text))),
		);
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
			"week-4.prax": course["week-4.prax"].replace(
				"# Quick recall from week 3",
				"# Fire drill recall",
			),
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

	it("with praxity edit setPageTitle for a page that has no content", async () => {
		const saved = await newCourse({ "01.prax": "# Start\n\nWelcome.\n\n# Break\n" });
		const before = await placeOf(saved);
		const changed = await saved.step({ "01.prax": "# Start\n\nWelcome.\n\n# Pause\n" });
		expect(changed.stderr).toContain("setPageTitle for a page title");
		await saved.write({ "01.prax": "# Start\n\nWelcome.\n\n# Break\n" });
		const edit = await runPraxityCli(
			["edit", saved.root, "setPageTitle", "--at", "01.prax#2", "--arg", "title=Pause"],
			runtime,
		);
		expect(edit.exitCode, edit.stderr).toBe(0);
		expect(await placeOf(saved)).toEqual(before);
	});
});
