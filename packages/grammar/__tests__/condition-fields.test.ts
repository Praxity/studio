import { expect, it } from "vitest";
import { practiceAdmissionDiagnostics, readLesson } from "../src/index";

const question = "::: choice Ready? {name=quiz}\n(x) Yes\n( ) No\n:::\n";
const group = `::: group Check {name=both}\n${question}:::\n`;
const rule = (...conditions: string[]) =>
	`::: rule\nif: ${conditions.join("\nor: ")}\nthen: disableCompletion\n:::\n`;
const refusals = (locale: string, ...sources: string[]) =>
	practiceAdmissionDiagnostics(
		sources.map((source, index) => ({
			path: `0${index + 1}.prax`,
			read: readLesson(`---\nvariables:\n  ready: true\n---\n${source}`),
		})),
		locale,
	).filter(({ code }) => code === "unknown-block-field");
const messages = (locale: string, ...sources: string[]) =>
	refusals(locale, ...sources).map(({ message }) => message);

it("names the line, the block, the field and the fields that can be read", () => {
	const source = `# One\n${question}${rule("block:quiz.isComplete isNot true")}`;
	expect(refusals("en", source)).toMatchObject([
		{
			file: "01.prax",
			line: 11,
			message:
				'The condition on line 11 reads "isComplete" from @quiz, but a "choice" block has no field with that name. Use one of these: isAttempted, isCompleted, isCorrect, passed, result, score, selectedOption.',
		},
	]);
	expect(messages("fr", source)).toEqual([
		"La condition de la ligne 11 lit « isComplete » dans @quiz, mais un bloc « choice » n’a pas de champ de ce nom. Utilisez l’un de ceux-ci : isAttempted, isCompleted, isCorrect, passed, result, score, selectedOption.",
	]);
});

it("sends the author of a condition on a group to its questions", () => {
	const source = `# One\n${group}${rule("block:both.isCompleted isNot true")}`;
	expect(messages("en", source)).toEqual([
		'The condition on line 13 reads "isCompleted" from @both, but a question group has no fields that a condition can read. Use the questions in the group instead, for example "@name.isCompleted is true".',
	]);
	expect(messages("fr", source)).toEqual([
		"La condition de la ligne 13 lit « isCompleted » dans @both, mais un groupe de questions n’a aucun champ qu’une condition peut lire. Utilisez plutôt les questions du groupe, par exemple « @nom.isCompleted is true ».",
	]);
	expect(messages("en", source.replace("both.", "quiz."))).toEqual([]);
});

it("says so when a block has nothing to read", () => {
	const source = `# One\n::: note Tip {name=tip}\nText.\n:::\n${rule("tip.isCompleted is true")}`;
	expect(messages("en", source)).toEqual([
		'The condition on line 10 reads "isCompleted" from @tip, but a "note" block has no fields that a condition can read. Use a question or another activity instead.',
	]);
	expect(messages("fr", source)).toEqual([
		"La condition de la ligne 10 lit « isCompleted » dans @tip, mais un bloc « note » n’a aucun champ qu’une condition peut lire. Utilisez plutôt une question ou une autre activité.",
	]);
});

it("checks every condition of a rule, visible settings and other pages and lessons", () => {
	const two = rule("ready is true", "quiz.wrong is true", "@quiz.other isEmpty");
	const visible = '::: text {visible="block:quiz.shown is true"}\nText.\n:::\n';
	expect(
		refusals("en", `# One\n${question}# Two\n${two}${visible}`, `# Three\n${two}`),
	).toMatchObject([
		{ file: "01.prax", line: 13 },
		{ file: "01.prax", line: 14 },
		{ file: "01.prax", line: 17 },
		{ file: "02.prax", line: 8 },
		{ file: "02.prax", line: 9 },
	]);
});

it("leaves names, hidden pages and misspelled blocks to their own checks", () => {
	const wrong = rule("quiz.wrong is true");
	for (const source of [
		`# One\n${rule("nothere.wrong is true", "ready is true")}`,
		`# One\n${question}# Draft {hide}\n${wrong}`,
		`# One\n${question.replace("choice", "chioce")}${wrong}`,
	])
		expect(refusals("en", source)).toEqual([]);
});

it("reads the first block on the page when two have the name", () => {
	const note = "::: note Tip {name=quiz}\nText.\n:::\n";
	const right = rule('quiz.result is "correct"');
	expect(refusals("en", `# One\n${note}${question}${right}`)).toMatchObject([
		{ messageRef: { args: { type: "note" } } },
	]);
	expect(refusals("en", `# One\n${question}${note}${right}`)).toEqual([]);
});
