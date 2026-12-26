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

const float = (settings: string) =>
	`# One\n::: float {side=left ${settings}}\n![Boat](/assets/boat.png)\n\nText.\n:::\n`;

it("refuses hide and visible on a float in every export", () => {
	expect(refusals([float("hide")])).toEqual([
		{
			code: "item-visibility",
			file: "01.prax",
			line: 2,
			message:
				'Studio can’t show or hide a float, so learners would see what "hide" on line 2 is meant to hide. Put the setting on the image and on each block inside the float, with loose text and headings in a "text" block. Or put the float alone under a heading of a higher level than any heading in it, and put the setting on that heading.',
		},
	]);
	expect(refusals([float("hide")], { locale: "fr" })[0].message).toBe(
		"Studio ne peut pas afficher ou masquer un bloc «\u00a0float\u00a0». Les apprenants verraient donc ce que «\u00a0hide\u00a0», à la ligne 2, doit masquer. Mettez ce réglage sur l’image et sur chaque bloc placé dans le bloc «\u00a0float\u00a0», avec le texte libre et les titres dans un bloc «\u00a0text\u00a0». Ou placez le bloc «\u00a0float\u00a0» seul sous un titre de niveau supérieur à tous les titres qu’il contient, et mettez le réglage sur ce titre.",
	);
	expect(refusals([declared(float('visible="score > 5"'))])).toMatchObject([
		{ code: "item-visibility", line: 6 },
	]);
	expect(refusals([float("hide")], { format: "native-pdf" })).toHaveLength(1);
	expect(refusals([float("hide=false")])).toEqual([]);
	expect(refusals([float("visible=true")])).toEqual([]);
	expect(refusals([float("name=boat")])).toEqual([]);
	expect(
		refusals([`${float("hide").replace("# One", "# Old {hide=true}")}# Two\nText.\n`]),
	).toEqual([]);
	const preview = [{ path: "01.prax", read: readLesson(float("hide")) }];
	expect(practiceAdmissionDiagnostics(preview)).toEqual([]);
});

it.each([
	[
		"show",
		'can’t show or hide @boat, because it is a float. Name the image and each block inside the float, with loose text and headings in a "text" block, and use those names. Or put the float alone under a heading of a higher level than any heading in it, and name that heading.',
		"ne peut pas afficher ou masquer @boat, car c’est un bloc «\u00a0float\u00a0». Donnez un nom à l’image et à chaque bloc placé dans le bloc «\u00a0float\u00a0», avec le texte libre et les titres dans un bloc «\u00a0text\u00a0», et utilisez ces noms. Ou placez le bloc «\u00a0float\u00a0» seul sous un titre de niveau supérieur à tous les titres qu’il contient, et donnez un nom à ce titre.",
	],
	[
		"jump",
		"can’t jump to @boat, because it is a float. Name the image or a block inside the float, and use that name.",
		"ne peut pas mener à @boat, car c’est un bloc «\u00a0float\u00a0». Donnez un nom à l’image ou à un bloc placé dans le bloc «\u00a0float\u00a0», et utilisez ce nom.",
	],
])("refuses a rule that uses %s on a float", (action, english, french) => {
	const page = action === "jump" ? "# Two\n" : "";
	const lesson = declared(`${float("name=boat")}${page}${rule(`${action} @boat`)}`);
	const line = action === "jump" ? 14 : 13;
	expect(refusals([lesson])).toEqual([
		{
			code: "item-visibility",
			file: "01.prax",
			line,
			message: `The rule on line ${line} ${english}`,
		},
	]);
	expect(refusals([lesson], { locale: "fr" })[0].message).toBe(
		`La règle de la ligne ${line} ${french}`,
	);
});

it("refuses a name that only an item and a float have, but not one that a block also has", () => {
	const note = "::: note {name=tips}\nText.\n:::\n";
	const both = `${accordion("{name=tips}")}${float("name=tips").replace("# One\n", "")}`;
	for (const action of ["show", "hide", "require"]) {
		expect(refusals([declared(`${both}${rule(`${action} @tips`)}`)])).toMatchObject([
			{ code: "item-visibility" },
		]);
		if (action !== "require")
			expect(refusals([declared(`${both}${note}${rule(`${action} @tips`)}`)])).toEqual([]);
	}
	expect(refusals([declared(`${both}# Two\n${rule("jump @tips")}`)])).toMatchObject([
		{ code: "item-visibility" },
	]);
	expect(refusals([declared(`${both}${note}# Two\n${rule("jump @tips")}`)])).toEqual([]);
});

it("offers only the whole block for a float in a note, quote or text block", () => {
	const inNote = (settings: string) =>
		`# One\n::: note Tip\n${float(settings).replace("# One\n", "")}:::\n`;
	expect(refusals([inNote("hide")])[0].message).toBe(
		'Studio can’t show or hide a float, so learners would see what "hide" on line 3 is meant to hide. Put the setting on the whole "note" block that holds the float, or move the float out of that block.',
	);
	expect(refusals([inNote("hide")], { locale: "fr" })[0].message).toMatch(
		/ Mettez ce réglage sur le bloc «\u00a0note\u00a0» entier qui contient le bloc «\u00a0float\u00a0», ou sortez le bloc «\u00a0float\u00a0» de ce bloc\.$/,
	);
	const nested = `# One\n::: quote\n::: text\n${float("name=boat").replace("# One\n", "")}:::\n:::\n`;
	for (const [page, action] of [
		["", "hide"],
		["# Two\n", "jump"],
	]) {
		const source = declared(`${nested}${page}${rule(`${action} @boat`)}`);
		expect(refusals([source])[0].message).toMatch(
			/ Name the whole "quote" block that holds the float, and use that name\.$/,
		);
		expect(refusals([source], { locale: "fr" })[0].message).toMatch(
			/ Donnez un nom au bloc «\u00a0quote\u00a0» entier qui contient le bloc «\u00a0float\u00a0», et utilisez ce nom\.$/,
		);
	}
});

it("leaves a rule that requires a float to its own message", () => {
	const broken = "::: choice Pick\n:::\n";
	const source = declared(`${float("name=boat")}${broken}${rule("require @boat")}`);
	expect(refusals([source])).toEqual([]);
});
