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
