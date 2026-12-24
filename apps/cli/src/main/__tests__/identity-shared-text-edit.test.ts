import { afterEach, describe, expect, it } from "vitest";
import { type Lessons, newCourse, removeCourses } from "../../test-utils/identity-course";
import { projectDiskSnapshot } from "../../test-utils/interrupted-project-write";
import { runPraxityCli } from "../cli";

afterEach(removeCourses);

const runtime = { appVersion: "test", exportAssetsDir: "unused" };
const page = (title: string, body: string) => `# ${title}\n\n${body}\n`;
const choice = (question: string) => `::: choice ${question}\n(x) Yes\n( ) No\n:::\n`;
const exit = choice("Is the exit marked?");
const drum = choice("Is the drum labelled?");
const ask = "Ask your supervisor.\n";
const check = "Knowledge check";
const checks = page(check, exit) + page(check, drum);
const lessons = (first: string, leaving = "Close the door."): Lessons => ({
	"01.prax": first,
	"02.prax": page("Leaving", leaving),
});
const editOther = (root: string) =>
	runPraxityCli(
		[
			"edit",
			root,
			"setText",
			"--at",
			"02.prax#1.1",
			"--arg",
			"field=text",
			"--arg",
			"text=Lock it.",
		],
		runtime,
	);

describe("praxity edit after a change made by hand to content that shares its text", () => {
	it.each([
		["one of two pages renamed", checks, page("Check: fire", exit) + page(check, drum)],
		[
			"one of three pages renamed",
			checks + page(check, ask),
			page("Check: fire", exit) + page(check, drum) + page(check, ask),
		],
		["a third page added", checks, checks + page(check, ask)],
		[
			"a page moved from between them",
			page(check, exit) + page("Break", ask) + page(check, drum),
			checks + page("Break", ask),
		],
		[
			"one of two paragraphs reworded",
			page("Exits", `${ask}\n${exit}\n${ask}`),
			page("Exits", `${ask}\n${exit}\nTell a warden.\n`),
		],
		[
			"one of two questions removed",
			page("Exits", `${exit}\n${ask}\n${exit}`),
			page("Exits", `${exit}\n${ask}`),
		],
	])("refuses, changes no file and keeps every ID: %s", async (_, saved, changed) => {
		const course = await newCourse(lessons(saved));
		const before = await course.records();
		await course.write(lessons(changed));
		const disk = await projectDiskSnapshot(course.root);
		const refused = await editOther(course.root);
		expect(refused.exitCode).toBe(16);
		expect(refused.stderr).toContain("The course has unrecorded content removals.");
		expect(await projectDiskSnapshot(course.root)).toEqual(disk);
		expect(await course.step(lessons(saved))).toMatchObject({ exitCode: 0 });
		expect(await course.records()).toEqual(before);
	});

	it.each([
		["two pages with the same title swapped", checks, page(check, drum) + page(check, exit)],
		["a second copy of a question", page("Exits", exit), page("Exits", `${exit}\n${exit}`)],
	])("goes ahead and keeps every ID: %s", async (_, saved, changed) => {
		const course = await newCourse(lessons(saved));
		const before = (await course.records()).filter(({ file }) => file === "01.prax");
		await course.write(lessons(changed));
		expect(await editOther(course.root)).toMatchObject({ exitCode: 0 });
		expect(await course.step(lessons(saved, "Lock it."))).toMatchObject({ exitCode: 0 });
		expect((await course.records()).filter(({ file }) => file === "01.prax")).toEqual(before);
	});
});
