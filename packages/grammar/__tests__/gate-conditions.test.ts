import { expect, it } from "vitest";
import { practiceAdmissionDiagnostics, readLesson } from "../src/index";

const question = "::: choice Ready? {name=quiz}\n(x) Yes\n( ) No\n:::\n";
const rule = (condition: string, action = 'disableCompletion because "Finish first."') =>
	`::: rule\nif: ${condition}\nthen: ${action}\n:::\n`;
const refusals = (
	sources: string[],
	{ locale = "en", published = sources.map((_, index) => `0${index + 1}.prax`) } = {},
) =>
	practiceAdmissionDiagnostics(
		sources.map((source, index) => ({ path: `0${index + 1}.prax`, read: readLesson(source) })),
		locale,
		"runtime",
		published,
	).map(({ code, file, line, message }) => ({ code, file, line, message }));
const free = (settings: string) => `::: free-response Why? {name=why ${settings}}\n:::\n`;

it("refuses a gate that reads a name no published block has", () => {
	const source = `# One\n${question}${rule("block:quizz.isCompleted isNot true")}`;
	expect(refusals([source])).toEqual([
		{
			code: "unknown-logic-name",
			file: "01.prax",
			line: 7,
			message:
				"The condition on line 7 reads @quizz, but no published block has that name, so this rule could block Next for good. Check the spelling and capital letters, or add the name to the block.",
		},
	]);
	expect(refusals([source], { locale: "fr" })[0].message).toBe(
		"La condition de la ligne 7 lit @quizz, mais aucun bloc publié ne porte ce nom. Cette règle pourrait donc bloquer Suivant pour de bon. Vérifiez l’orthographe et les majuscules, ou ajoutez ce nom au bloc.",
	);
	const hidden = `# One\n${rule("quiz.isCompleted isNot true")}# Draft {hide}\n${question}`;
	expect(refusals([hidden])).toMatchObject([{ code: "unknown-logic-name", line: 3 }]);
});

it("refuses a gate that reads a question on another page or lesson", () => {
	const gate = `# Two\n${rule('quiz.result isNot "correct"')}`;
	expect(refusals([`# One\n${question}${gate}`])).toEqual([
		{
			code: "logic-block-other-page",
			file: "01.prax",
			line: 8,
			message:
				"The condition on line 8 can’t read @quiz, because that block is on another page (“One”, 01.prax:1), so this rule could block Next for good. Under “variables:” at the top of the lesson, add a variable, for example “ready: false”. On that other page, add a rule that reads @quiz and sets the variable. Then test the variable in this condition.",
		},
	]);
	expect(refusals([`# One\n${question}`, gate], { locale: "fr" })).toEqual([
		{
			code: "logic-block-other-page",
			file: "02.prax",
			line: 3,
			message:
				"La condition de la ligne 3 ne peut pas lire @quiz, car ce bloc se trouve sur une autre page («\u00a0One\u00a0», 01.prax:1). Cette règle pourrait donc bloquer Suivant pour de bon. Sous «\u00a0variables:\u00a0», en haut de la leçon, ajoutez une variable, par exemple «\u00a0ready: false\u00a0». Sur cette autre page, ajoutez une règle qui lit @quiz et définit la variable. Testez ensuite la variable dans cette condition.",
		},
	]);
});

it("accepts gates that work, other actions, hidden pages and part of a course", () => {
	const selfCheck =
		"::: self-check Explain why. {name=compare}\nmodel: It is safer.\n:: Reason\nmissed: Give the reason.\n:::\n";
	const missing = "quizz.isCompleted isNot true";
	for (const sources of [
		[`# One\n${question}${rule("quiz.isCompleted isNot true")}`],
		[`# One\n${selfCheck}# Two\n${rule("compare.isCompleted isNot true")}`],
		[`# One\n${selfCheck}`, `# Two\n${rule("compare.isCompleted isNot true")}`],
		[`# One\n${question}${rule(missing, "hide @quiz")}${rule(missing, "require @quiz")}`],
		[`# One\nText.\n# Draft {hide}\n${rule(missing)}`],
	])
		expect(refusals(sources)).toEqual([]);
	expect(refusals([`# One\n${rule(missing)}`], { published: [] })).toEqual([]);
});

it.each(["download=docx", "download=txt", "download=both scored", "download=docx private scored"])(
	"refuses to read or require a free-response with %s, which has no Submit button",
	(settings) => {
		const source = `# One\n${free(settings)}${rule("why.isCompleted isNot true")}${rule("why.isAttempted is true", "require @why")}`;
		expect(refusals([source])).toMatchObject([
			{ code: "unknown-block-field", line: 5 },
			{ code: "unknown-block-field", line: 9 },
			{ code: "require-not-completable", line: 10 },
		]);
	},
);

it("says in both languages why a download question can't be read or required", () => {
	const box = `::: accordion {name=box}\n:: One\n${free("download=docx")}:::\n`;
	const source = `---\nvariables:\n  ready: true\n---\n# One\n${box}${rule("why.isCompleted isNot true")}${rule("ready is true", "require @box")}`;
	expect(refusals([source]).map(({ message }) => message)).toEqual([
		'The condition on line 12 reads "isCompleted" from @why, but a free-response with "download" has no Submit button, so a condition can’t read it. Remove "download", or read another question.',
		'Learners can’t complete @box (accordion, 01.prax:6), because a free-response with "download" has no Submit button. Remove "download", or don’t require this block.',
	]);
	expect(refusals([source], { locale: "fr" }).map(({ message }) => message)).toEqual([
		"La condition de la ligne 12 lit «\u00a0isCompleted\u00a0» dans @why, mais une question free-response avec «\u00a0download\u00a0» n’a pas de bouton Soumettre. Une condition ne peut donc pas la lire. Retirez «\u00a0download\u00a0», ou lisez une autre question.",
		"Les apprenants ne peuvent pas terminer @box (accordion, 01.prax:6), car une question free-response avec «\u00a0download\u00a0» n’a pas de bouton Soumettre. Retirez «\u00a0download\u00a0», ou n’exigez pas ce bloc.",
	]);
});

it("accepts download questions that learners can complete", () => {
	const both = `${rule("why.isCompleted isNot true")}${rule("why.isAttempted is true", "require @why")}`;
	for (const body of [
		free(""),
		free("download=docx private"),
		`::: group Check\n${free("download=docx")}:::\n`,
	])
		expect(refusals([`# One\n${body}${both}`])).toEqual([]);
	const box = `::: accordion {name=box}\n:: One\n${free("download=docx")}${question}:::\n`;
	expect(refusals([`# One\n${box}${rule("quiz.isAttempted is true", "require @box")}`])).toEqual(
		[],
	);
});

it.each(["accordion", "tabs"])("refuses a download question in a group inside %s", (type) => {
	const inside = (settings: string) =>
		`# One\n::: ${type}\n:: One\n::: group Check\n${free(settings)}:::\n:::\n${rule("why.isCompleted isNot true")}`;
	expect(refusals([inside("download=docx")])).toMatchObject([
		{ code: "unknown-block-field", line: 10 },
	]);
	expect(refusals([inside("download=docx private")])).toEqual([]);
});

it("follows a group through a float, inside an accordion and on the page", () => {
	const float = `::: float\n![Ladder](ladder.png)\n::: group Check {name=check}\n${free("download=docx")}:::\n:::\n`;
	const rules = `${rule("why.isCompleted isNot true")}${rule("why.isCompleted is true", "require @check")}`;
	expect(
		refusals([`# One\n::: accordion\n:: One\n${float}:::\n${rules}`]).map(({ code }) => code),
	).toEqual(["unknown-block-field", "unknown-block-field", "require-not-completable"]);
	expect(refusals([`# One\n${float}${rules}`])).toEqual([]);
});

const selfCheckNamedQuiz =
	"::: self-check Explain why. {name=quiz}\nmodel: It is safer.\n:: Reason\nmissed: Give the reason.\n:::\n";
const gateOnQuiz = `# Gate\n${rule("quiz.isCompleted isNot true")}`;

it("checks the published lessons in course order, and no others", () => {
	const old = `# Old\n${question}`;
	const now = `# Now\n${selfCheckNamedQuiz}`;
	const published = ["02.prax", "03.prax"];
	expect(refusals([old, now, gateOnQuiz], { published })).toEqual([]);
	expect(refusals([gateOnQuiz, `# Two\nText.`], { published: ["02.prax"] })).toEqual([]);
	expect(refusals([now, `# Two\nText.`, gateOnQuiz], { published })).toMatchObject([
		{ code: "unknown-logic-name", file: "03.prax" },
	]);
	const reordered = { published: ["02.prax", "01.prax", "03.prax"] };
	expect(refusals([old, now, gateOnQuiz], reordered)).toEqual([]);
	expect(refusals([old, now, gateOnQuiz])).toMatchObject([
		{ code: "logic-block-other-page", file: "03.prax" },
	]);
});

it.each(["hide", 'hide="true"'])("ignores a page with {%s}", (hide) => {
	const draft = `# Draft {${hide}}\n`;
	expect(refusals([`${draft}${question}# Now\n${selfCheckNamedQuiz}${gateOnQuiz}`])).toEqual([]);
	expect(refusals([`# One\nText.\n${draft}${rule("quizz.isCompleted isNot true")}`])).toEqual([]);
	expect(refusals([`${draft}${question}# Now\n${question}${gateOnQuiz}`])[0].message).toContain(
		"on another page (“Now”, 01.prax:6)",
	);
});

it("leaves a gate with a second condition to the warning", () => {
	const gate = rule("quiz.isCompleted isNot true\nand: quizz.isCompleted isNot true");
	expect(refusals([`# One\n${question}${gate}`])).toEqual([]);
	expect(refusals([`# One\n${question}${gate.replace("and:", "or:")}`])).toMatchObject([
		{ code: "unknown-logic-name", line: 8 },
	]);
});

it("refuses a gate that would read another block with the same name", () => {
	const note = "::: note Tip {name=quiz}\nText.\n:::\n";
	const gate = rule("quiz.isCompleted isNot true");
	const source = `# One\n${note}${question}${gate}`;
	expect(refusals([source])).toEqual([
		{
			code: "unknown-block-field",
			file: "01.prax",
			line: 10,
			message:
				"The condition on line 10 reads @quiz, but more than one block on its page has that name (lines 2, 5). The course reads the first one, which has no “isCompleted”, so the rule can’t work. Give each block its own name, and read the one that has “isCompleted”.",
		},
	]);
	expect(refusals([source], { locale: "fr" })[0].message).toBe(
		"La condition de la ligne 10 lit @quiz, mais plusieurs blocs de la page portent ce nom (lignes 2, 5). Le cours lit le premier, qui n’a pas de champ « isCompleted ». La règle ne peut donc pas fonctionner. Donnez à chaque bloc un nom différent, et lisez celui qui a « isCompleted ».",
	);
	expect(refusals([`# One\n${note}${gate}# Two\n${question}`])).toMatchObject([
		{ code: "unknown-block-field", message: expect.stringContaining('a "note" block') },
	]);
	expect(refusals([`# One\n${question}${note}${gate}`])).toEqual([]);
	expect(refusals([`# One\n${question}${gate}# Two\n${note}`])).toEqual([]);
	expect(refusals([`# One\n::: accordion\n:: Part {name=quiz}\n${question}:::\n${gate}`])).toEqual(
		[],
	);
	expect(
		refusals([`# One\n${note}${question}${rule("quiz.isCompleted isNot true", "show @quiz")}`]),
	).toEqual([]);
});
