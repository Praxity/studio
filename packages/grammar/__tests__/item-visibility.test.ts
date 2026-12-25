import { expect, it } from "vitest";
import { practiceAdmissionDiagnostics, readLesson } from "../src/index";

const paths = (sources: string[]) => sources.map((_, index) => `0${index + 1}.prax`);
const refusals = (
	sources: string[],
	{
		locale = "en",
		format = "runtime" as "runtime" | "native-pdf",
		published = paths(sources) as string[] | undefined,
	} = {},
) =>
	practiceAdmissionDiagnostics(
		sources.map((source, index) => ({ path: paths(sources)[index], read: readLesson(source) })),
		locale,
		format,
		published,
	).map(({ code, file, line, message }) => ({ code, file, line, message }));
const accordion = (settings: string, page = "# One") =>
	`${page}\n::: accordion\n:: First\nText.\n:: Second ${settings}\nText.\n:::\n`;
const rule = (action: string) => `::: rule\nif: score is 0\nthen: ${action}\n:::\n`;
const declared = (body: string) => `---\nvariables:\n  score: 0\n---\n${body}`;

it("refuses hide and visible on one item, with the line and what to do", () => {
	expect(refusals([declared(accordion('{visible="score > 5"}'))])).toEqual([
		{
			code: "item-visibility",
			file: "01.prax",
			line: 9,
			message:
				'Studio can’t show or hide one part of a block, so learners would see what "visible" on line 9 is meant to hide. Put the setting on a block inside that part, or on the whole "accordion" block.',
		},
	]);
	expect(refusals([accordion("{hide}")], { locale: "fr" })[0].message).toBe(
		"Studio ne peut pas afficher ou masquer une seule partie d’un bloc. Les apprenants verraient donc ce que «\u00a0hide\u00a0», à la ligne 5, doit masquer. Mettez ce réglage sur un bloc placé dans cette partie, ou sur le bloc «\u00a0accordion\u00a0» entier.",
	);
	expect(refusals([accordion("{hide=false}")])).toEqual([]);
	expect(refusals([accordion("{visible=true}")])).toEqual([]);
	expect(refusals([accordion("{visible=false}")])).toMatchObject([{ code: "item-visibility" }]);
	expect(refusals([accordion("{name=tips}")])).toEqual([]);
});

it("refuses a rule that shows or hides one item", () => {
	const named = declared(`${accordion("{name=tips}")}${rule("hide @tips")}`);
	expect(refusals([named])).toEqual([
		{
			code: "item-visibility",
			file: "01.prax",
			line: 14,
			message:
				'The rule on line 14 can’t show or hide @tips, because it is one part of a block. Name a block inside that part, or the whole "accordion" block, and use that name.',
		},
	]);
	expect(refusals([named], { locale: "fr" })[0].message).toBe(
		"La règle de la ligne 14 ne peut pas afficher ou masquer @tips, car c’est une seule partie d’un bloc. Donnez un nom à un bloc placé dans cette partie, ou au bloc «\u00a0accordion\u00a0» entier, et utilisez ce nom.",
	);
	const note = "::: note {name=tips}\nText.\n:::\n";
	expect(
		refusals([declared(`${accordion("{name=tips}")}# Two\n${note}${rule("show @tips")}`)]),
	).toEqual([]);
});

it.each([
	["require", "require", "rendre obligatoire"],
	["jump", "jump to", "mener à"],
])("refuses a rule that uses %s on one item", (action, english, french) => {
	const source = declared(`${accordion("{name=tips}")}# Two\n${rule(`${action} @tips`)}`);
	expect(refusals([source])).toEqual([
		{
			code: "item-visibility",
			file: "01.prax",
			line: 15,
			message: `The rule on line 15 can’t ${english} @tips, because it is one part of a block. Name a block inside that part, or the whole "accordion" block, and use that name.`,
		},
	]);
	expect(refusals([source], { locale: "fr" })[0].message).toBe(
		`La règle de la ligne 15 ne peut pas ${french} @tips, car c’est une seule partie d’un bloc. Donnez un nom à un bloc placé dans cette partie, ou au bloc «\u00a0accordion\u00a0» entier, et utilisez ce nom.`,
	);
	expect(refusals([source], { format: "native-pdf" })).toEqual([]);
	const list = "::: checklist {name=tips}\n- [ ] Read it\n:::\n";
	expect(
		refusals([declared(`${accordion("{name=tips}")}# Two\n${list}${rule(`${action} @tips`)}`)]),
	).toEqual([]);
});

it.each([
	["tabs", "::: tabs\n:: One {hide}\nText.\n:::\n", 3],
	["sequence", "::: sequence\n:: One {hide}\nText.\n:::\n", 3],
	["cards", "::: cards\n:: One {hide}\nText.\n:::\n", 3],
	["cards", "::: cards\n:: One\nText.\n::: back {hide}\nText.\n:::\n:::\n", 5],
	["comparison", "::: comparison\n:: One {hide}\nText.\n:: Two\nText.\n:::\n", 3],
	["columns", "::: columns\n:: {hide}\nText.\n:: \nText.\n:::\n", 3],
])("names the %s block that holds the item or back face", (type, body, line) => {
	const [refusal, ...others] = refusals([`# One\n${body}`]);
	expect(refusal).toMatchObject({ code: "item-visibility", line });
	expect(refusal.message).toContain(`or on the whole "${type}" block.`);
	expect(others).toEqual([]);
});

it("offers only the whole block for a category, which can't hold blocks", () => {
	const sort = (settings: string) =>
		`# One\n::: categorize Sort\n:: Hot ${settings}\n- Fire\n:: Cold\n- Ice\n:::\n`;
	expect(refusals([sort("{hide}")])[0].message).toMatch(
		/Put the setting on the whole "categorize" block\.$/,
	);
	expect(refusals([declared(`${sort("{name=hot}")}${rule("hide @hot")}`)])[0].message).toMatch(
		/Name the whole "categorize" block, and use that name\.$/,
	);
});

it("leaves alone hidden pages, PDF exports and the local preview", () => {
	expect(refusals([`${accordion("{hide}", "# Old {hide=true}")}# Two\nText.\n`])).toEqual([]);
	expect(refusals([accordion("{hide}")], { format: "native-pdf" })).toEqual([]);
	const preview = [{ path: "01.prax", read: readLesson(accordion("{hide}")) }];
	expect(practiceAdmissionDiagnostics(preview)).toEqual([]);
});
