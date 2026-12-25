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
