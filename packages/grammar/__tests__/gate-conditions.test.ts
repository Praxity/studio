import { expect, it } from "vitest";
import { practiceAdmissionDiagnostics, readLesson } from "../src/index";

const question = "::: choice Ready? {name=quiz}\n(x) Yes\n( ) No\n:::\n";
const rule = (condition: string, action = 'disableCompletion because "Finish first."') =>
	`::: rule\nif: ${condition}\nthen: ${action}\n:::\n`;
const refusals = (sources: string[], { locale = "en", wholeCourse = true } = {}) =>
	practiceAdmissionDiagnostics(
		sources.map((source, index) => ({ path: `0${index + 1}.prax`, read: readLesson(source) })),
		locale,
		"runtime",
		wholeCourse,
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
				"The condition on line 8 can’t read @quiz, because that block is on another page (“One”, 01.prax:1), so this rule could block Next for good. On that page, add a rule that reads @quiz and sets a variable. Then test the variable in this condition.",
		},
	]);
	expect(refusals([`# One\n${question}`, gate], { locale: "fr" })).toEqual([
		{
			code: "logic-block-other-page",
			file: "02.prax",
			line: 3,
			message:
				"La condition de la ligne 3 ne peut pas lire @quiz, car ce bloc se trouve sur une autre page («\u00a0One\u00a0», 01.prax:1). Cette règle pourrait donc bloquer Suivant pour de bon. Sur cette autre page, ajoutez une règle qui lit @quiz et définit une variable. Testez ensuite la variable dans cette condition.",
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
	expect(refusals([`# One\n${rule(missing)}`], { wholeCourse: false })).toEqual([]);
});

it.each(["download=docx", "download=txt", "download=both scored", "download=docx private scored"])(
	"refuses to read or require a free-response with %s, which has no Submit button",
	(settings) => {
		const source = `# One\n${free(settings)}${rule("why.isCompleted isNot true")}${rule("why.isAttempted is true", "require @why")}`;
		expect(refusals([source], { wholeCourse: false })).toMatchObject([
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
		'The condition on line 12 reads "isCompleted" from @why, but a free-response with “download” has no Submit button, so a condition can’t read it. Remove “download”, or read another question.',
		"Learners can’t complete @box (accordion, 01.prax:6), because a free-response with “download” has no Submit button. Remove “download”, or don’t require this block.",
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
