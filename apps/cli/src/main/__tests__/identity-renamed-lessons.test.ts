import { afterEach, describe, expect, it } from "vitest";
import { type Lessons, newCourse, removeCourses } from "../../test-utils/identity-course";
import { projectDiskSnapshot } from "../../test-utils/interrupted-project-write";

afterEach(removeCourses);

const numbered = (...lessons: string[]): Lessons =>
	Object.fromEntries(lessons.map((text, index) => [`0${index + 1}.prax`, text]));
const page = (title: string, ...body: string[]) => `# ${title}\n\n${body.join("\n\n")}\n`;
const choice = (question: string, right: string) =>
	`::: choice ${question}\n(x) ${right}\n( ) None of these\n:::`;
const logo = "![Example Co-op](/assets/logo.png)";
const more = "\nAsk your supervisor if anything is unclear.\n";
const lesson = (title: string, body: string, question: string, right: string) =>
	`${page(title, body)}\n${page("Knowledge check", choice(question, right), logo, "---", "Press Next to continue.")}`;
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
async function expectMoved(
	course: Course,
	before: Awaited<ReturnType<Course["records"]>>,
	moves: Record<string, string>,
) {
	const after = new Map((await course.records()).map((node) => [node.id, node]));
	for (const { id, file, kind, type } of before)
		if (moves[file]) expect(after.get(id)).toMatchObject({ kind, type, file: moves[file] });
	expect((await course.init()).stdout).toContain('"changed":false');
}

describe("one identity init after renaming and editing keeps every ID with its lesson", () => {
	const survey = choice("How confident do you feel?", "Very");
	const feedback = (module: number) =>
		`---\ntitle: Module ${module} feedback\n---\n${page("How was this module?", "Your answers help us improve.", survey)}`;
	it.each<[string, Lessons, Lessons, Record<string, string>]>([
		[
			"new lesson 2, others edited",
			numbered(welcome, lifting, fire),
			numbered(welcome, hazards, lifting + more, fire + more),
			{ "01.prax": "01.prax", "02.prax": "03.prax", "03.prax": "04.prax" },
		],
		[
			"two swapped, one edited",
			numbered(welcome, lifting, fire),
			numbered(welcome, fire + more, lifting),
			{ "01.prax": "01.prax", "02.prax": "03.prax", "03.prax": "02.prax" },
		],
		[
			"one renamed and edited",
			numbered(welcome, lifting, fire),
			{ "01.prax": welcome, "lifting.prax": lifting + more, "03.prax": fire },
			{ "01.prax": "01.prax", "02.prax": "lifting.prax", "03.prax": "03.prax" },
		],
		[
			"two modules swapped, feedback lessons differ only in their title",
			numbered(lifting, feedback(1), fire, feedback(2)),
			numbered(fire, feedback(2), lifting, feedback(1)),
			{ "01.prax": "03.prax", "02.prax": "04.prax", "03.prax": "01.prax", "04.prax": "02.prax" },
		],
	])("%s", async (_, before, after, moves) => {
		const course = await newCourse(before);
		const original = await course.records();
		expect((await course.step(after)).exitCode).toBe(0);
		await expectMoved(course, original, moves);
	});
});

describe("a renumbering that could give IDs to the wrong lesson is refused, and the way out keeps them", () => {
	const survey = choice("How confident do you feel?", "Very");
	const desk = "Questions? Call the safety desk.";
	const short = (intro: string, end: string, ...rest: string[]) =>
		`${page("Introduction", intro)}\n${page("Summary", end, survey, ...rest)}`;
	const [one, two, three] = [
		short("Meet the team at reception.", "Wear your badge every day."),
		short("Bend your knees before you lift a box.", "Ask for help with heavy loads.", desk),
		short("Leave by the nearest marked exit.", "Wait at the assembly point."),
	];
	const added = short("Set the ladder on level ground.", "Keep three points of contact.", desk);
	const checkIn = page("Check-in", logo, survey);
	const wrapUp = `${page("Wrap-up", "Thanks for coming to the course.")}\n${checkIn}`;
	const rewritten = lifting.replace(
		"Bend your knees and keep the load close.",
		"Plan the route before you pick anything up.",
	);
	const renumbered = { "01.prax": "01.prax", "02.prax": "03.prax", "03.prax": "04.prax" };
	it.each<[string, Lessons, Lessons, Lessons, Record<string, string>]>([
		[
			"the new lesson repeats a line only the old lesson 2 had",
			numbered(one, two, three),
			numbered(one, added, two, three),
			{ "01.prax": one, "03.prax": two, "04.prax": three },
			renumbered,
		],
		[
			"a lesson with no text of its own, unedited",
			numbered(welcome, checkIn, wrapUp),
			numbered(welcome, hazards, checkIn, wrapUp),
			{ "01.prax": welcome, "03.prax": checkIn, "04.prax": wrapUp },
			renumbered,
		],
		[
			"a lesson with no text of its own, edited",
			numbered(welcome, checkIn, wrapUp),
			numbered(welcome, page("Check-in", "A new start."), checkIn + more, wrapUp),
			{ "01.prax": welcome, "03.prax": checkIn, "04.prax": wrapUp },
			renumbered,
		],
		[
			"a copy placed after the original, which has a rewritten paragraph",
			numbered(welcome, lifting, fire),
			numbered(welcome, rewritten, lifting, fire),
			{ "01.prax": welcome, "02.prax": lifting, "04.prax": fire },
			{ "01.prax": "01.prax", "03.prax": "04.prax" },
		],
	])("%s", async (_, before, wanted, moveOnly, moves) => {
		const course = await newCourse(before);
		const original = await course.records();
		await course.write(wanted);
		const disk = await projectDiskSnapshot(course.root);
		const refused = await course.init();
		expect(refused.exitCode).toBe(1);
		expect(refused.stderr).toContain("is new or changed where that text used to be");
		expect(await projectDiskSnapshot(course.root)).toEqual(disk);
		expect((await course.step(moveOnly)).exitCode).toBe(0);
		await expectMoved(course, original, moves);
	});
});

describe("a deleted lesson's file name can be used again", () => {
	const approve = ["--rederive", "--confirm-unpublished"];
	it("by the next lesson, renumbered in the same step", async () => {
		const course = await newCourse(numbered(welcome, lifting, fire, hazards));
		const original = await course.records();
		expect((await course.step(numbered(welcome, fire, hazards))).exitCode).toBe(1);
		expect((await course.init(...approve)).exitCode).toBe(0);
		await expectMoved(course, original, {
			"01.prax": "01.prax",
			"03.prax": "02.prax",
			"04.prax": "03.prax",
		});
		const after = new Set((await course.records()).map(({ id }) => id));
		for (const { id, file } of original) if (file === "02.prax") expect(after).not.toContain(id);
	});
	it.each([
		["a new lesson", hazards],
		["the deleted lesson's own text", lifting],
		["the deleted lesson's text with an addition", lifting + more],
	])("by %s later, which gets new IDs", async (_, text) => {
		const course = await newCourse(numbered(welcome, lifting, fire));
		const original = await course.records();
		await course.write({ "01.prax": welcome, "03.prax": fire });
		expect((await course.init(...approve)).exitCode).toBe(0);
		expect((await course.step(numbered(welcome, text, fire))).exitCode).toBe(0);
		await expectMoved(course, original, { "01.prax": "01.prax", "03.prax": "03.prax" });
		const deleted = new Set(original.filter(({ file }) => file === "02.prax").map(({ id }) => id));
		const records = await course.records();
		expect(records.some(({ file }) => file === "02.prax")).toBe(true);
		expect(records.filter(({ id }) => deleted.has(id))).toEqual([]);
		expect(
			(await course.step(numbered(welcome, `${text}\nBring your own gloves.\n`, fire))).exitCode,
		).toBe(0);
	});
});
