import { expect, it } from "vitest";
import { practiceAdmissionDiagnostics, readLesson } from "../src/index";
import { ASSESSMENT_TYPES, BLOCK_SCHEMA, getDefinition } from "../src/v4/schema";

const name = "{name=supplies}";
const rule = (action = "require @supplies", condition = "ready is true") =>
	`::: rule\nif: ${condition}\nthen: ${action}\n:::\n`;
const lesson = (body: string, after = rule()) =>
	`---\nvariables:\n  ready: true\n---\n# Supplies\n${body}\n${after}`;
const refusals = (...sources: string[]) =>
	practiceAdmissionDiagnostics(
		sources.map((source, index) => ({ path: `0${index + 1}.prax`, read: readLesson(source) })),
	).filter(({ code }) => code === "require-not-completable");
const checklist = "::: checklist\n- [ ] Task\n:::\n";
const selfCheck =
	"::: self-check Explain why.\nmodel: It is safer.\n:: Reason\nmissed: Give the reason.\n:::\n";
const cards = "::: cards\n:: One\nFront.\n::: back\nBack.\n:::\n:::\n";
const plainCards = "::: cards\n:: One\nFront.\n:::\n";

const named = (type: string) => {
	const [first, ...rest] = String(getDefinition(type)?.insertTemplate).split("\n");
	const header = first.endsWith("}") ? `${first.slice(0, -1)} name=supplies}` : `${first} ${name}`;
	return [header, ...rest].join("\n");
};
const completable = [...ASSESSMENT_TYPES, "checklist", "signature", "self-check", "group", "cards"];
const neverCompletable = [
	"accordion",
	"audio",
	"bookmark",
	"button",
	"columns",
	"comparison",
	"dialogue",
	"divider",
	"embed",
	"figure",
	"float",
	"heading",
	"image",
	"note",
	"quote",
	"sequence",
	"stats",
	"table",
	"tabs",
	"text",
	"video",
];
const neverRequirable = ["highlight", "page", "retrieval-sheet", "rule", "write-distractors"];

it("sorts every kind of block", () => {
	expect([...completable, ...neverCompletable, ...neverRequirable].sort()).toEqual(
		Object.keys(BLOCK_SCHEMA).sort(),
	);
});

it.each(completable)("a rule can require a %s", (type) => {
	const source = lesson(named(type));
	expect(readLesson(source).hasErrors).toBe(false);
	expect(refusals(source)).toEqual([]);
});

it.each(neverCompletable)("a rule can't require a %s", (type) => {
	const source = lesson(named(type));
	expect(refusals(source)).toMatchObject([{ messageRef: { args: { name: "supplies", type } } }]);
});

it.each(["accordion", "tabs", "columns", "comparison", "sequence"])(
	"a rule can require a %s that holds something to complete",
	(type) => {
		const block = (inside: string) =>
			lesson(`::: ${type} ${name}\n:: One\n${inside}:: Two\nText.\n:::\n`);
		for (const inside of [checklist, selfCheck, cards, `::: note Tip\n${checklist}:::\n`])
			expect(refusals(block(inside))).toEqual([]);
		for (const inside of ["Text.\n", plainCards]) expect(refusals(block(inside))).toHaveLength(1);
	},
);

const question = (id: string) => `::: choice ${id} {name=${id}}\n(x) Yes\n( ) No\n:::\n`;
const questions = question("first") + question("second");
const group = `::: group Check ${name}\n${questions}:::\n`;

const items = (type: string, inside: string, settings = "") =>
	`::: ${type} ${settings}\n:: One\n${inside}:: Two\nText.\n:::\n`;

it.each(["accordion", "tabs", "columns", "comparison", "sequence", "cards"])(
	"a rule can't require a group inside %s, but can require its questions or the block",
	(type) => {
		expect(readLesson(lesson(items(type, group))).hasErrors).toBe(false);
		expect(refusals(lesson(items(type, group)))).toMatchObject([
			{ messageRef: { args: { name: "supplies", type: "group", groupInsideBlock: true } } },
		]);
		const unnamed = group.replace(` ${name}`, "");
		expect(refusals(lesson(items(type, unnamed), rule("require @first, @second")))).toEqual([]);
		expect(refusals(lesson(items(type, unnamed, name)))).toEqual([]);
	},
);

it("a rule can't require a group on the back of a card", () => {
	const back = `::: cards\n:: One\nFront.\n\n::: back\n${group}:::\n:::\n`;
	expect(readLesson(lesson(back)).hasErrors).toBe(false);
	expect(refusals(lesson(back))).toHaveLength(1);
});

it("a rule can require a group under a heading, and does nothing to one on another page", () => {
	expect(refusals(lesson(`## Part\n${group}`))).toEqual([]);
	expect(refusals(lesson(items("tabs", group), `# Next\n${rule()}`))).toEqual([]);
});

it("refuses each copy of a lesson with a group inside a block, but not a hidden page", () => {
	const copy = lesson(items("tabs", group));
	expect(refusals(copy, copy).map(({ file }) => file)).toEqual(["01.prax", "02.prax"]);
	expect(refusals(copy.replace("# Supplies", "# Supplies {hide}"))).toEqual([]);
});

it("checks the first block on the page when two have the name a rule requires", () => {
	const named = checklist.replace("checklist", `checklist ${name}`);
	expect(refusals(lesson(items("tabs", group) + named))).toHaveLength(1);
	expect(refusals(lesson(named + items("tabs", group)))).toEqual([]);
});

it("refuses a name that Next would read from a block learners can't complete", () => {
	const note = `::: note Tip ${name}\nText.\n:::\n`;
	const list = checklist.replace("checklist", `checklist ${name}`);
	expect(refusals(lesson(list + note))).toEqual([]);
	expect(refusals(lesson(`::: note Tip\n## Head ${name}\n:::\n${list}`))).toEqual([]);
	expect(refusals(lesson(note, `# Next\n${list}${rule()}`))).toEqual([]);
	expect(refusals(lesson(`## Head ${name}\n${list}`))).toHaveLength(1);
	expect(refusals(lesson(note + items("accordion", list)))).toHaveLength(1);
	const lessons = [{ path: "01.prax", read: readLesson(lesson(note + list)) }];
	expect(practiceAdmissionDiagnostics(lessons, "en")).toMatchObject([
		{
			code: "require-not-completable",
			line: 15,
			message:
				"The rule on line 15 requires @supplies, but more than one block on its page has that name (lines 6, 9). The course uses the first one, which learners can’t complete, so the rule can’t work. Give each block its own name, and require the one that learners complete.",
		},
	]);
	expect(practiceAdmissionDiagnostics(lessons, "fr")[0].message).toBe(
		"La règle de la ligne 15 rend obligatoire @supplies, mais plusieurs blocs de la page portent ce nom (lignes 6, 9). Le cours utilise le premier, que les apprenants ne peuvent pas terminer. La règle ne peut donc pas fonctionner. Donnez à chaque bloc un nom différent, et rendez obligatoire celui que les apprenants terminent.",
	);
});

it("reads repeated names in the order that the course publishes them", () => {
	const note = `::: note Tip ${name}\nText.\n:::\n`;
	const list = checklist.replace("checklist", `checklist ${name}`);
	const image = `![Boat](/assets/boat.png)${name}\n`;
	expect(refusals(lesson(`::: figure\n${image}Caption\n:::\n${list}`))).toEqual([]);
	expect(
		refusals(lesson(`::: hotspot Find\n${image}- Bow {x=1 y=1 w=9 h=9 correct}\n:::\n${list}`)),
	).toEqual([]);
	expect(refusals(lesson(image + list))).toHaveLength(1);
	const backFirst = (back: string, front: string) =>
		lesson(`::: cards\n:: One\n::: back\n${back}:::\n${front}:::\n`);
	expect(readLesson(backFirst(note, list)).hasErrors).toBe(false);
	expect(refusals(backFirst(note, list))).toEqual([]);
	expect(refusals(backFirst(list, note))).toHaveLength(1);
	const nested = `::: cards\n:: In\n::: back\n${note}:::\n${list}:::\n`;
	expect(refusals(backFirst(nested, "Front.\n"))).toEqual([]);
});

it("names the rule's line and the group inside another block in English and French", () => {
	const lessons = [{ path: "01.prax", read: readLesson(lesson(items("tabs", group))) }];
	expect(practiceAdmissionDiagnostics(lessons, "en")).toMatchObject([
		{
			file: "01.prax",
			line: 24,
			message:
				"The rule on line 24 requires @supplies, a question group inside another block, so learners can’t go on. Require each question in the group instead, or move the group out of the block.",
		},
	]);
	expect(practiceAdmissionDiagnostics(lessons, "fr")[0].message).toBe(
		"La règle de la ligne 24 rend obligatoire @supplies, un groupe de questions placé dans un autre bloc : les apprenants ne pourraient pas continuer. Rendez plutôt obligatoire chaque question du groupe, ou sortez le groupe de ce bloc.",
	);
});

it("a rule can't require a float, but can require an activity in it", () => {
	const float = (settings: string, activity: string) =>
		`::: float {side=left ${settings}}\n![Boat](/assets/boat.png)\n\n${activity}:::\n`;
	const list = checklist.replace("checklist", `checklist ${name}`);
	expect(readLesson(lesson(float("name=supplies", checklist))).hasErrors).toBe(false);
	expect(refusals(lesson(float("", list)))).toEqual([]);
	expect(refusals(lesson(float("name=supplies", list)))).toEqual([]);
	expect(refusals(lesson(float("name=supplies", "Text.\n") + list))).toEqual([]);
	expect(refusals(lesson(float("name=supplies", "Text.\n")))).toMatchObject([
		{ messageRef: { args: { float: true } } },
	]);
	const lessons = [
		{ path: "01.prax", read: readLesson(lesson(float("name=supplies", checklist))) },
	];
	expect(practiceAdmissionDiagnostics(lessons, "en")).toMatchObject([
		{
			code: "require-not-completable",
			line: 16,
			message:
				"The rule on line 16 can’t require @supplies, because Next can’t wait for a float. Name each activity in the float, and require those instead.",
		},
	]);
	expect(practiceAdmissionDiagnostics(lessons, "fr")[0].message).toBe(
		"La règle de la ligne 16 ne peut pas rendre obligatoire @supplies, car le bouton Suivant ne peut pas attendre un bloc «\u00a0float\u00a0». Donnez un nom à chaque activité de ce bloc, et rendez-les plutôt obligatoires.",
	);
});

it("refuses a rule that can never fire, and one about a block on another page or lesson", () => {
	const note = `::: note Tip ${name}\nText.\n:::\n`;
	expect(refusals(lesson(note, rule(undefined, "ready is 7")))).toHaveLength(1);
	expect(refusals(lesson(note, `# Next\n${rule()}`))).toHaveLength(1);
	expect(refusals(lesson(note, ""), lesson("Text.\n"))).toMatchObject([
		{ file: "02.prax", messageRef: { args: { targetPath: "01.prax", targetLine: 6 } } },
	]);
});

it("reports each block a rule can't require, and leaves other actions and names alone", () => {
	const two = `::: note Tip ${name}\nText.\n:::\n::: text {name=intro}\nText.\n:::\n${checklist.replace("checklist", "checklist {name=list}")}`;
	expect(
		refusals(lesson(two, rule("require @supplies, @list, @intro"))).map(
			({ messageRef }) => messageRef.args.name,
		),
	).toEqual(["supplies", "intro"]);
	expect(refusals(lesson(two, rule("hide @supplies, @intro")))).toEqual([]);
	expect(refusals(lesson(two, rule("require @missing")))).toEqual([]);
});

it("leaves a mistyped or unclosed block to its own source error", () => {
	for (const body of [
		`::: chioce Pick one ${name}\n(x) A\n( ) B\n:::\n`,
		`::: accordion ${name}\n:: One\n::: cheklist\n- [ ] Task\n:::\n:::\n`,
		`::: accordion ${name}\n:: One\nText.\n`,
	]) {
		expect(readLesson(lesson(body)).hasErrors).toBe(true);
		expect(refusals(lesson(body))).toEqual([]);
	}
});

it("names the block, its line and what can be required in English and French", () => {
	const lessons = [
		{ path: "01.prax", read: readLesson(lesson(`::: note Tip ${name}\nText.\n:::\n`)) },
	];
	expect(practiceAdmissionDiagnostics(lessons, "en")).toMatchObject([
		{
			file: "01.prax",
			line: 12,
			message:
				"Learners can’t complete @supplies (note, 01.prax:6), so a rule can’t require it. Require a question, a group of questions, a self-check, a checklist, a signature or cards with a back, or a block that contains one of these.",
		},
	]);
	expect(practiceAdmissionDiagnostics(lessons, "fr-CA")[0].message).toBe(
		"Les apprenants ne peuvent pas terminer @supplies (note, 01.prax:6). Une règle ne peut donc pas l’exiger. Exigez une question, un groupe de questions, une autoévaluation, une liste de vérification, une signature ou des cartes avec un verso, ou un bloc qui contient l’un de ces éléments.",
	);
});
