import { afterEach, describe, expect, it } from "vitest";
import { type Lessons, newCourse, removeCourses } from "../../test-utils/identity-course";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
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
		["setPageTitle", "title=Leaving"],
		["movePage", "direction=down"],
	])("refuses %s on the page itself", async (operation, argument) => {
		const saved = page("Exits", `${exit}\n${ask}\n${exit}`) + page("Drums", drum);
		const changed = page("Exits", `${exit}\n${ask}\nTell a warden.\n`) + page("Drums", drum);
		const course = await newCourse(lessons(saved));
		const before = await course.records();
		await course.write(lessons(changed));
		const edit = ["edit", course.root, operation, "--at", "01.prax#1", "--arg", argument];
		expect((await runPraxityCli(edit, runtime)).exitCode).toBe(16);
		expect(await course.step(lessons(saved))).toMatchObject({ exitCode: 0 });
		expect(await course.records()).toEqual(before);
	});

	it("deletes a page that holds a hand-made copy of one of its own blocks", async () => {
		const saved = page("Exits", `Close it.\n\n${ask}`) + page("Drums", drum);
		const course = await newCourse(lessons(saved));
		const before = await course.records();
		await course.write(
			lessons(page("Exits", `Close it.\n\n${ask}\nClose it.\n`) + page("Drums", drum)),
		);
		const edit = ["edit", course.root, "deletePage", "--at", "01.prax#1"];
		expect(await runPraxityCli(edit, runtime)).toMatchObject({ exitCode: 0 });
		expect(await course.init()).toMatchObject({ exitCode: 0 });
		const after = new Set((await course.records()).map(({ id }) => id));
		const lost = before.filter(({ id, kind }) => kind === "block" && !after.has(id));
		expect(lost.map(({ text }) => text)).toEqual(["Close it.", "Ask your supervisor."]);
	});

	it("still repairs a course whose IDs an older version saved as pending", async () => {
		const course = await newCourse(lessons(checks));
		const before = await course.records();
		await course.write(lessons(checks + page(check, ask)));
		await persistFixtureIdentity(course.root);
		const retitle = (at: string, title: string) =>
			runPraxityCli(
				["edit", course.root, "setPageTitle", "--at", at, "--arg", `title=${title}`],
				runtime,
			);
		expect(await retitle("01.prax#3", "Help")).toMatchObject({ exitCode: 0 });
		expect(await retitle("01.prax#2", "Drums")).toMatchObject({ exitCode: 0 });
		expect(await course.init()).toMatchObject({ exitCode: 0 });
		expect(await retitle("01.prax#2", check)).toMatchObject({ exitCode: 0 });
		expect(await course.init()).toMatchObject({ exitCode: 0 });
		const after = new Set((await course.records()).map(({ id }) => id));
		expect(before.filter(({ id }) => !after.has(id))).toEqual([]);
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
