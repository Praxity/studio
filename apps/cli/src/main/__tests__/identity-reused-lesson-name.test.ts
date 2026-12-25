import { afterEach, describe, expect, it } from "vitest";
import { type Lessons, newCourse, removeCourses } from "../../test-utils/identity-course";

afterEach(removeCourses);

const lesson = (title: string, body: string, question: string, right: string) =>
	`# ${title}\n\n${body}\n\n# Knowledge check\n\n::: choice ${question}\n(x) ${right}\n( ) None of these\n:::\n`;
const welcome = lesson(
	"Welcome aboard",
	"Collect your badge at reception.",
	"Where is your badge?",
	"Reception",
);
const lifting = lesson(
	"Lifting safely",
	"Bend your knees and keep the load close.",
	"How do you hold a heavy box?",
	"Close to the body",
);
const fire = lesson(
	"Fire drills",
	"Leave by the nearest marked exit.",
	"When may you go back inside?",
	"Once a warden says so",
);
const hazards = lesson(
	"Reporting hazards",
	"Tell facilities about spills.",
	"Who receives a hazard report?",
	"Facilities",
);

type Course = Awaited<ReturnType<typeof newCourse>>;
type Records = Awaited<ReturnType<Course["records"]>>;
const idsIn = (records: Records, file: string) =>
	records.filter((record) => record.file === file).map(({ id }) => id);

async function deleteLesson(course: Course, remaining: Lessons) {
	expect((await course.step(remaining)).exitCode).toBe(1);
	expect((await course.init("--rederive", "--confirm-unpublished")).exitCode).toBe(0);
}

async function expectSaved(course: Course, next: Lessons) {
	const result = await course.step(next);
	expect(result).toMatchObject({ exitCode: 0 });
	const records = await course.records();
	expect((await course.init()).stdout).toContain('"changed":false');
	return records;
}

describe("a deleted lesson's file name can be used again", () => {
	it.each([
		["a new lesson", hazards],
		["the deleted lesson's own text", lifting],
		["the deleted lesson's text with an addition", `${lifting}\nAsk your supervisor.\n`],
	])("by %s, which gets new IDs", async (_, text) => {
		const course = await newCourse({
			"01.prax": welcome,
			"02.prax": lifting,
			"03.prax": fire,
		});
		const before = await course.records();
		const kept = { "01.prax": welcome, "03.prax": fire };
		await deleteLesson(course, kept);

		const after = await expectSaved(course, { ...kept, "02.prax": text });
		for (const file of Object.keys(kept)) expect(idsIn(after, file)).toEqual(idsIn(before, file));
		const added = idsIn(after, "02.prax");
		expect(added.length).toBeGreaterThan(0);
		for (const id of idsIn(before, "02.prax")) expect(added).not.toContain(id);

		const edited = await expectSaved(course, {
			...kept,
			"02.prax": `${text}\nBring your own gloves.\n`,
		});
		expect(idsIn(edited, "02.prax")).toEqual(expect.arrayContaining(added));
	});

	it("after a second lesson with that name is deleted too", async () => {
		const course = await newCourse({ "01.prax": welcome, "02.prax": lifting });
		const used = new Set((await course.records()).map(({ id }) => id));
		const first = await course.records();
		for (const text of [fire, hazards]) {
			await deleteLesson(course, { "01.prax": welcome });
			const records = await expectSaved(course, { "01.prax": welcome, "02.prax": text });
			expect(idsIn(records, "01.prax")).toEqual(idsIn(first, "01.prax"));
			const added = idsIn(records, "02.prax");
			expect(added.length).toBeGreaterThan(0);
			for (const id of added) {
				expect(used).not.toContain(id);
				used.add(id);
			}
		}
	});

	it("by the next lessons, renamed one at a time to close the gap", async () => {
		const course = await newCourse({
			"01.prax": welcome,
			"02.prax": lifting,
			"03.prax": fire,
			"04.prax": hazards,
		});
		const before = await course.records();
		await deleteLesson(course, { "01.prax": welcome, "03.prax": fire, "04.prax": hazards });
		await expectSaved(course, { "01.prax": welcome, "02.prax": fire, "04.prax": hazards });
		const after = await expectSaved(course, {
			"01.prax": welcome,
			"02.prax": fire,
			"03.prax": hazards,
		});
		expect(idsIn(after, "02.prax")).toEqual(idsIn(before, "03.prax"));
		expect(idsIn(after, "03.prax")).toEqual(idsIn(before, "04.prax"));
	});

	it("by the other of two identical lessons, which keeps its IDs", async () => {
		const course = await newCourse({
			"01.prax": welcome,
			"02.prax": hazards,
			"03.prax": fire,
			"04.prax": hazards,
		});
		const before = await course.records();
		await deleteLesson(course, { "01.prax": welcome, "03.prax": fire, "04.prax": hazards });
		const after = await expectSaved(course, {
			"01.prax": welcome,
			"02.prax": hazards,
			"03.prax": fire,
		});
		expect(idsIn(after, "02.prax")).toEqual(idsIn(before, "04.prax"));
	});

	it.each(["spill.prax", "unused.prax"])(
		"by an unchanged copy saved as %s, which never takes the changed original's IDs",
		async (copyName) => {
			const question = "::: choice Who lifts with you?\n(x) A colleague\n( ) Nobody\n:::";
			const original = `# Lifting\n\n:::: note Try this\n${question}\n::::\n`;
			const course = await newCourse({
				"fire.prax": fire,
				"lifting.prax": original,
				"spill.prax": hazards,
			});
			const before = await course.records();
			const questionId = before.find(
				({ file, type }) => file === "lifting.prax" && type === "choice",
			)?.id;
			expect(questionId).toBeDefined();
			await deleteLesson(course, { "fire.prax": fire, "lifting.prax": original });

			const copied = {
				"fire.prax": fire,
				"lifting.prax": `# Lifting\n\n${question}\n`,
				[copyName]: original,
			};
			const refused = await course.step(copied);
			expect(refused.exitCode).toBe(1);
			expect(refused.stderr).toContain(
				`${copyName}:1 has the text of a page or block saved in lifting.prax`,
			);
			expect((await course.init("--rederive", "--confirm-unpublished")).exitCode).toBe(0);

			const after = await course.records();
			expect(after.find(({ id }) => id === questionId)?.file).toBe("lifting.prax");
			const saved = new Set(before.map(({ id }) => id));
			expect(idsIn(after, copyName).length).toBeGreaterThan(0);
			expect(idsIn(after, copyName).filter((id) => saved.has(id))).toEqual([]);
		},
	);
});
