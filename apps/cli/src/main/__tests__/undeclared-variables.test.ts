import {
	parseLogicConditionExpression,
	practiceAdmissionDiagnostics,
	readLesson,
	ruleTargetDiagnostics,
} from "@praxity/grammar";
import { compareValues } from "@praxity/shared-blocks/logic/evaluate";
import { expect, it } from "vitest";

const rule = (condition: string, ...actions: string[]) =>
	`::: rule\nif: ${condition}\n${actions.map((action) => `then: ${action}\n`).join("")}:::\n`;
const gate = (condition = "ready isNot true") =>
	rule(condition, 'disableCompletion because "Finish first."');
const declares = (body: string) => `---\nvariables:\n  ready: false\n---\n${body}`;
const course = (...sources: string[]) =>
	sources.map((source, index) => ({ path: `0${index + 1}.prax`, read: readLesson(source) }));
const refusals = (sources: string[], locale = "en") => {
	const lessons = course(...sources);
	return practiceAdmissionDiagnostics(
		lessons,
		locale,
		"runtime",
		lessons.map(({ path }) => path),
	).map(({ code, file, line, message }) => ({ code, file, line, message }));
};
const warnings = (...sources: string[]) =>
	ruleTargetDiagnostics(course(...sources)).map(({ code, path, line, message }) => ({
		code,
		path,
		line,
		name: message.args.name,
	}));

it("refuses a gate that waits for a variable nobody declares or sets", () => {
	expect(refusals([`# One\n${gate()}`])).toEqual([
		{
			code: "unknown-logic-name",
			file: "01.prax",
			line: 3,
			message:
				'The condition on line 3 reads the variable "ready", but no published lesson declares it and no rule on this page sets it, so Next stays blocked for good. Check the spelling and capital letters. If the name is right, add it with a starting value under "variables:" at the top of the lesson, for example "attempts: 0" or "ready: false", and add a rule that sets it.',
		},
	]);
	expect(refusals([`# One\n${gate()}`], "fr")[0].message).toBe(
		"La condition de la ligne 3 lit la variable «\u00a0ready\u00a0», mais aucune leçon publiée ne la déclare et aucune règle de cette page ne la définit. Suivant reste donc bloqué pour de bon. Vérifiez l’orthographe et les majuscules. Si le nom est exact, ajoutez-le avec une valeur de départ sous «\u00a0variables:\u00a0», en haut de la leçon, par exemple «\u00a0attempts: 0\u00a0» ou «\u00a0ready: false\u00a0», et ajoutez une règle qui définit la variable.",
	);
	expect(refusals([`# One\n${rule("go is 1", "set ready = true")}# Two\n${gate()}`])).toMatchObject(
		[{ code: "unknown-logic-name", line: 8 }],
	);
	expect(refusals([declares("# Old {hide=true}\nText.\n"), `# One\n${gate()}`])).toHaveLength(1);
});

it.each([
	"ready",
	"!ready",
	"ready is true",
	"ready isNot true",
	"ready > 1",
	"ready >= 1",
	"ready < 1",
	"ready <= 1",
	"ready contains a",
	"ready doesNotContain a",
	"ready startsWith a",
	"ready doesNotStartWith a",
	"ready endsWith a",
	"ready doesNotEndWith a",
	"ready isEmpty",
	"ready isNotEmpty",
	"ready isAnyOf a, b",
	"ready isNotAnyOf a, b",
	"ready isEveryOf a, b",
])("refuses the gate {%s} only when the course would keep Next blocked", (condition) => {
	const { comparison, value } = parseLogicConditionExpression(condition);
	expect(refusals([`# One\n${gate(condition)}`])).toHaveLength(
		compareValues(undefined, comparison, value) ? 1 : 0,
	);
});

it("accepts gates that can open, and warns once for each undeclared variable", () => {
	const and = `::: rule\nif: ready isNot true\nand: ready isNot 1\nthen: disableCompletion because "Finish."\n:::\n`;
	for (const body of [
		`${gate()}${rule("go is 1", "set ready = true")}`,
		`${gate("ready isNot 2")}${rule("go is 1", "add ready + 1")}`,
		and,
	]) {
		expect(refusals([`# One\n${body}`])).toEqual([]);
		expect(warnings(`# One\n${body}`)).toContainEqual({
			code: "unknown-logic-name",
			path: "01.prax",
			line: 3,
			name: "ready",
		});
	}
	const uses = `# One\nYou have {{ready}}.\n::: note Tip {visible="ready is true"}\nText.\n:::\n${rule("ready is true", "set ready = false", "set other = 1")}`;
	expect(
		warnings(uses)
			.map(({ name }) => name)
			.sort(),
	).toEqual(["other", "ready"]);
});

it("accepts a variable declared in any published lesson, and ignores hidden pages", () => {
	const user = `# Two\nYou have {{ready}}.\n${gate()}`;
	for (const sources of [
		[declares("# One\nText.\n"), user],
		[user, declares("# One\nText.\n")],
		[declares(user)],
		[`# One\nText.\n${user.replace("# Two", "# Two {hide=true}")}`],
	]) {
		expect(refusals(sources)).toEqual([]);
		expect(warnings(...sources)).toEqual([]);
	}
});
