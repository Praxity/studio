import { describe, expect, it } from "vitest";
import { idsOf, lost, type Sources, session } from "./identity-session";

const lesson = (title: string, body: string, question: string, right: string, end = "") =>
	`# ${title}\n\n${body}\n\n# Knowledge check\n\n::: choice ${question}\n(x) ${right}\n( ) None of these\n:::\n${end}`;
const course = (end = "") => ({
	welcome: lesson(
		"Welcome aboard",
		"Collect your badge at reception.",
		"Where is your badge?",
		"Reception",
		end,
	),
	lifting: lesson(
		"Lifting safely",
		"Bend your knees and keep the load close.",
		"How do you hold a heavy box?",
		"Close to the body",
		end,
	),
	fire: lesson(
		"Fire drills",
		"Leave by the nearest marked exit.",
		"When may you go back inside?",
		"Once a warden says so",
		end,
	),
	hazards: lesson(
		"Reporting hazards",
		"Tell facilities about spills and broken lights.",
		"Who receives a hazard report?",
		"Facilities",
		end,
	),
});
const more = "\nAsk your supervisor if anything is unclear.\n";
const saved = ({ welcome, lifting, fire }: ReturnType<typeof course>): Sources => ({
	"01.prax": welcome,
	"02.prax": lifting,
	"03.prax": fire,
});

function follows(before: Sources, after: Sources, moves: Record<string, string>) {
	const { before: prior, apply } = session(before);
	const result = apply(after);
	expect(lost(prior, result)).toEqual([]);
	expect(result.contested).toEqual([]);
	expect(result.exportable).toBe(true);
	for (const [from, to] of Object.entries(moves))
		expect(idsOf(result, to)).toEqual(expect.arrayContaining(idsOf(prior, from)));
	return result;
}

describe.each([
	["no repeated ending", ""],
	["a divider in every lesson", "\n---\n"],
	["a logo in every lesson", "\n![Example Co-op](/assets/logo.png)\n"],
	["a closing line in every lesson", "\nPress Next to continue.\n"],
])("lessons renamed or renumbered and edited in one go, %s", (_, end) => {
	const text = course(end);
	const { welcome, lifting, fire, hazards } = text;
	const before = saved(text);
	it.each<[string, Sources, Record<string, string>]>([
		[
			"renamed, paragraph added",
			{ "01.prax": welcome, "lifting.prax": lifting + more, "03.prax": fire },
			{ "01.prax": "01.prax", "02.prax": "lifting.prax", "03.prax": "03.prax" },
		],
		[
			"two renamed, both edited",
			{ "01.prax": welcome, "lifting.prax": lifting + more, "fire.prax": fire + more },
			{ "02.prax": "lifting.prax", "03.prax": "fire.prax" },
		],
		[
			"new lesson 2, others renumbered",
			{ "01.prax": welcome, "02.prax": hazards, "03.prax": lifting, "04.prax": fire },
			{ "01.prax": "01.prax", "02.prax": "03.prax", "03.prax": "04.prax" },
		],
		[
			"new lesson 2, others renumbered and edited",
			{ "01.prax": welcome, "02.prax": hazards, "03.prax": lifting + more, "04.prax": fire + more },
			{ "01.prax": "01.prax", "02.prax": "03.prax", "03.prax": "04.prax" },
		],
		[
			"new lesson 1",
			{ "01.prax": hazards, "02.prax": welcome, "03.prax": lifting, "04.prax": fire + more },
			{ "01.prax": "02.prax", "02.prax": "03.prax", "03.prax": "04.prax" },
		],
		[
			"two swapped, one edited",
			{ "01.prax": welcome, "02.prax": fire + more, "03.prax": lifting },
			{ "02.prax": "03.prax", "03.prax": "02.prax" },
		],
		[
			"last lesson moved to the front",
			{ "01.prax": fire, "02.prax": welcome, "03.prax": lifting },
			{ "01.prax": "02.prax", "02.prax": "03.prax", "03.prax": "01.prax" },
		],
	])("%s", (_, after, moves) => {
		follows(before, after, moves);
	});
});

it("a new first lesson has a divider that only one saved lesson had", () => {
	const { welcome, lifting, fire, hazards } = course();
	follows(
		{ "01.prax": `${welcome}\n---\n`, "02.prax": lifting, "03.prax": fire },
		{
			"01.prax": `${hazards}\n---\n`,
			"02.prax": `${welcome}\n---\n`,
			"03.prax": lifting,
			"04.prax": fire,
		},
		{ "01.prax": "02.prax", "02.prax": "03.prax", "03.prax": "04.prax" },
	);
});

describe("a file is not taken for a lesson it only resembles", () => {
	const text = course("\n---\n");
	const { welcome, lifting, fire, hazards } = text;
	const { before, apply } = session(saved(text));
	const liftingIds = idsOf(before, "02.prax");
	it("a copy gets new IDs and the original keeps its own after an added paragraph", () => {
		const after = apply({ ...saved(text), "02.prax": lifting + more, "04.prax": lifting });
		expect(lost(before, after)).toEqual([]);
		expect(idsOf(after, "02.prax")).toEqual(expect.arrayContaining(liftingIds));
		for (const id of idsOf(after, "04.prax")) expect(liftingIds).not.toContain(id);
	});
	it("a copy never takes the lesson when the original is lightly edited throughout", () => {
		const edited = lifting
			.replace("knees", "kness")
			.replace("safely", "safley")
			.replace("heavy", "haevy");
		const after = apply({ ...saved(text), "02.prax": edited, "04.prax": lifting + more });
		expect(idsOf(after, "02.prax")).toContain(liftingIds[0]);
	});
	it("a new lesson that shares only a page title and divider with a deleted one", () => {
		const after = apply({ "01.prax": welcome, "03.prax": fire, "04.prax": hazards });
		expect(lost(before, after).map(({ id }) => id)).toContain(liftingIds[0]);
		expect(idsOf(after, "04.prax")).not.toContain(liftingIds[0]);
	});
	it("a renamed lesson next to a second copy of it", () => {
		const after = apply({
			"01.prax": welcome,
			"a.prax": lifting,
			"b.prax": lifting,
			"03.prax": fire,
		});
		expect(lost(before, after)).not.toEqual([]);
		expect(after.contested).toEqual([]);
	});
	it("a new lesson that repeats one paragraph of a deleted one is refused", () => {
		const after = apply({
			"01.prax": welcome,
			"03.prax": fire,
			"04.prax": hazards.replace(
				"\n\n# Knowledge",
				"\n\nBend your knees and keep the load close.\n\n# Knowledge",
			),
		});
		expect(lost(before, after).length).toBeGreaterThan(1);
		expect(after.exportable).toBe(false);
	});
});

describe("the rule for lessons whose text and file name disagree", () => {
	const page = (title: string, ...body: string[]) => `# ${title}\n\n${body.join("\n\n")}\n`;
	const numbered = (...lessons: string[]): Sources =>
		Object.fromEntries(lessons.map((text, index) => [`0${index + 1}.prax`, text]));
	const own = [
		"Bend your knees before you lift.",
		"Ask a colleague to carry the other end.",
		"Clear the route of cables and boxes.",
		"Set the load down slowly and evenly.",
	];
	const other = [
		"Ladders stand on level ground.",
		"Three points of contact, always.",
		"Tools travel up in a belt.",
		"Nobody works above an open door.",
	];
	const team = page("Check", "Collect your badge at reception.");
	const lift = page("Check", ...own);
	const exits = page("Check", "Leave by the nearest marked exit.");
	const start = numbered(team, lift, exits);
	const settle = (before: Sources, after: Sources) => {
		const { before: prior, apply } = session(before);
		const result = apply(after);
		return { prior, result, refused: lost(prior, result).length > 0 };
	};
	const expectRefused = (before: Sources, after: Sources, from: string, to: string) => {
		const { prior, result, refused } = settle(before, after);
		expect(refused).toBe(true);
		expect(result.contested).toContainEqual({
			id: idsOf(prior, from)[0],
			found: { file: to, path: [] },
			rival: { file: from, path: [] },
		});
	};
	const outcome = (kept: number) => {
		const edited = page("Check", ...own.slice(0, kept), ...other.slice(kept));
		const { prior, result } = settle(start, { ...start, "02.prax": edited, "04.prax": lift });
		const lesson = idsOf(prior, "02.prax")[0];
		return {
			atHome: idsOf(result, "02.prax")[0] === lesson,
			disputed: result.contested.some(({ id }) => id === lesson),
		};
	};
	it("half of a lesson's own pieces do not keep it at its file name", () => {
		expect(outcome(2)).toEqual({ atHome: false, disputed: true });
	});
	it("more than half keep it there when the other file is new", () => {
		expect(outcome(3)).toEqual({ atHome: true, disputed: false });
	});
	it("a new title over the same text does not count as the old title", () => {
		const saved = page("Lifting", own[0], own[1], "Now practise.");
		const edited = page("Moving house", own[0], own[1], "Ask Sam.");
		expectRefused(
			numbered(team, saved, exits),
			{ ...numbered(team, edited, exits), "04.prax": saved },
			"02.prax",
			"04.prax",
		);
	});
	it("a new lesson with one lightly reworded piece of the lesson it displaces is refused", () => {
		const rule = "Keep the load close to your body and your back straight at all times.";
		const added = page("Check", rule.replace("your back", "the back"), ...other);
		const saved = page("Check", rule, ...own);
		expectRefused(
			numbered(team, saved, exits),
			numbered(team, added, saved, exits),
			"02.prax",
			"03.prax",
		);
	});
	it("more than half does not keep it there when the other file is a renumbered lesson's", () => {
		expectRefused(
			start,
			numbered(team, page("Check", ...own.slice(0, 3)), lift, exits),
			"02.prax",
			"03.prax",
		);
	});
	it("an unchanged file keeps its lesson beside a copy, with the rest renumbered", () => {
		follows(start, numbered(team, lift, lift, exits), {
			"01.prax": "01.prax",
			"02.prax": "02.prax",
			"03.prax": "04.prax",
		});
	});
	it("a lesson split over its file and a new one keeps its file name", () => {
		const first = page("Before you lift", own[0]);
		const rest = page("While you lift", ...own.slice(1));
		const { prior, result } = settle(numbered(team, first + rest), numbered(team, first, rest));
		expect(lost(prior, result)).toEqual([]);
		expect(idsOf(result, "02.prax")[0]).toBe(idsOf(prior, "02.prax")[0]);
	});
	it("a lesson whose only own text is copied into another lesson keeps its file name", () => {
		const { prior, result, refused } = settle(
			start,
			numbered(team + more, lift, `${exits}\nCollect your badge at reception.\n`),
		);
		expect(refused).toBe(false);
		for (const file of Object.keys(start))
			expect(idsOf(result, file)).toEqual(expect.arrayContaining(idsOf(prior, file)));
	});
	it("two lessons that differ in a few words can swap", () => {
		const region = (name: string) =>
			page(
				"Returns",
				`Customers in ${name} can return an unopened item within thirty days of buying it.`,
			);
		follows(
			numbered(region("Ontario"), region("Quebec")),
			numbered(region("Quebec"), region("Ontario")),
			{
				"01.prax": "02.prax",
				"02.prax": "01.prax",
			},
		);
	});
	it("two lessons that differ only in their front matter can swap", () => {
		const module = (title: string) => `---\ntitle: ${title}\n---\n${team}`;
		follows(numbered(module("One"), module("Two")), numbered(module("Two"), module("One")), {
			"01.prax": "02.prax",
			"02.prax": "01.prax",
		});
	});
	it("a renumbered and edited lesson beside an untouched copy of it is refused", () => {
		const { refused } = settle(
			start,
			numbered(lift, team, page("Check", ...own.slice(0, 3), other[3]), exits),
		);
		expect(refused).toBe(true);
	});
	it("a lesson with no text of its own is refused when another file could be it", () => {
		const both = `${team}\n${exits}`;
		expectRefused(
			numbered(both, team, exits),
			numbered(both, page("Check", other[0]), team, exits + more),
			"02.prax",
			"03.prax",
		);
	});
	it("two identical lessons keep their file names after the same edit to both", () => {
		const edited = numbered(team, exits + more, exits + more);
		follows(numbered(team, exits, exits), edited, {
			"01.prax": "01.prax",
			"02.prax": "02.prax",
			"03.prax": "03.prax",
		});
	});
	it("a new lesson that holds all the text of a renumbered lesson with none of its own", () => {
		const both = `${team}\n${exits}`;
		expectRefused(
			numbered(both, team, exits),
			numbered(both, team + more, team, exits),
			"02.prax",
			"03.prax",
		);
	});
	it("a lesson with none of its own text, swapped with one that contains it, is refused", () => {
		const both = `${team}\n${lift}`;
		const { prior, result, refused } = settle(numbered(team, both), numbered(both + more, team));
		expect(refused).toBe(true);
		expect(idsOf(result, "02.prax")).not.toContain(idsOf(prior, "02.prax")[0]);
	});
	it("a lesson with none of its own pieces left is refused when another file could be it", () => {
		expectRefused(
			start,
			numbered(page("Check", other[0]), team.replace("badge", "visitor badge"), lift, exits),
			"01.prax",
			"02.prax",
		);
	});
	it("a title that only one lesson had does not make another lesson its match", () => {
		const titled = `# Lifting\n\n${lift}`;
		follows(numbered(team, titled, exits), numbered(team, exits + more, titled + more), {
			"02.prax": "03.prax",
			"03.prax": "02.prax",
		});
	});
	it("a lesson is recognized by its page titles alone", () => {
		const text = "Read this first.";
		const lesson = (title: string) => page(title, text);
		follows(
			numbered(lesson("Ladders"), lesson("Lifting")),
			numbered(lesson("Lifting") + more, lesson("Ladders")),
			{ "01.prax": "02.prax", "02.prax": "01.prax" },
		);
	});
	it("having no front matter is not a piece", () => {
		const titled = (title: string, text: string) => `---\ntitle: ${title}\n---\n${text}`;
		follows(
			numbered(titled("Team", team), lift, titled("Exits", exits)),
			numbered(titled("Team", team), page("Check", other[0]), lift, titled("Exits", exits)),
			{ "01.prax": "01.prax", "02.prax": "03.prax", "03.prax": "04.prax" },
		);
	});
	it("two lessons merged into one new file, with new lessons in their places, are refused", () => {
		const after = numbered(page("A", other[0]), page("B", other[1]), exits, `${team}\n${lift}`);
		expectRefused(start, after, "01.prax", "04.prax");
		expectRefused(start, after, "02.prax", "04.prax");
	});
	it("a file with a source error keeps its lesson", () => {
		const { prior, result } = settle(start, {
			...start,
			"02.prax": "::: choice Half written\n",
			"04.prax": lift,
		});
		expect(idsOf(result, "04.prax")).not.toContain(idsOf(prior, "02.prax")[0]);
	});
});
