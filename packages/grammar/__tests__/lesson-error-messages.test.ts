import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lessonErrorMessage } from "../src/lesson-error-messages";
import { readLesson } from "../src/read-lesson";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const codes = (path: string, name: string) => {
	const body = source(path).match(new RegExp(`export type ${name} =([^;]+);`))?.[1] ?? "";
	return [...body.matchAll(/"([^"]+)"/g)].map((match) => match[1]);
};
const nbsp = (text: string) =>
	text.replaceAll("« ", "«\u00a0").replaceAll(" »", "\u00a0»").replaceAll(" :", "\u00a0:");

describe("lesson error messages", () => {
	it("explains every grammar error in both languages", () => {
		const all = [
			...codes("../src/v4/lex/types.ts", "DiagnosticCode"),
			...codes("../src/v4/tree/types.ts", "TreeDiagnosticCode"),
			...codes("../src/v4/tree/types.ts", "AnalysisDiagnosticCode"),
		];
		expect(all).toEqual(
			expect.arrayContaining(["duplicate-setting", "unclosed-block", "unknown-type"]),
		);
		for (const code of all) {
			const [en, fr] = ["en", "fr-CA"].map((locale) => lessonErrorMessage(code, locale));
			expect(en, code).toEqual(expect.any(String));
			expect(fr, code).toEqual(expect.any(String));
			expect(fr, code).not.toBe(en);
		}
		expect(lessonErrorMessage("nosuch")).toBeUndefined();
	});

	it("explains every problem with a question's answers", () => {
		const rules = [...source("../src/v4/schema.ts").matchAll(/\bfail\("([a-z-]+)"/g)].map(
			([, rule]) => rule,
		);
		expect(rules).toContain("at-most-one-correct");
		for (const locale of ["en", "fr"]) {
			const fallback = lessonErrorMessage("response-invariant", locale, { rule: "nosuch" });
			for (const rule of rules)
				expect(lessonErrorMessage("response-invariant", locale, { rule }), rule).not.toBe(fallback);
		}
	});

	it.each([
		[
			"::: note Title {nosuch=1}\nText\n:::",
			'A "note" block has no "nosuch" setting. Check the spelling, or remove the setting.',
			"Un bloc « note » n’a pas de réglage « nosuch ». Vérifiez l’orthographe ou retirez le réglage.",
		],
		[
			"::: note Title {color=tip}\nText\n:::",
			'A "note" block has no "color" setting. Use "tone".',
			"Un bloc « note » n’a pas de réglage « color ». Utilisez « tone ».",
		],
		[
			"::: note Title {tone=loud}\nText\n:::",
			'The "tone" setting doesn’t accept this value. Use one of these: note, info, tip, success, warning.',
			"Le réglage « tone » n’accepte pas cette valeur. Utilisez l’une de celles-ci : note, info, tip, success, warning.",
		],
		[
			"::: note Title\nText",
			'The "note" block that starts here is not closed. Add a line with ":::" at its end.',
			"Le bloc « note » qui commence ici n’est pas fermé. Ajoutez une ligne « ::: » à la fin.",
		],
		[
			"::: nosuch\nText\n:::",
			'There is no "nosuch" block. Check the spelling of the name after ":::".',
			"Il n’existe pas de bloc « nosuch ». Vérifiez l’orthographe du nom après « ::: ».",
		],
		[
			"::: choice Question?\n(x) Yes\n:::",
			'A "choice" block needs at least 2 options. This one has 1.',
			"Il faut au moins 2 options dans un bloc « choice ». Ici, il y en a 1.",
		],
		[
			"::: comparison\n:: One\nA\n:: Two\nB\n:: Three\nC\n:::",
			'A "comparison" block needs exactly 2 "::" items. This one has 3.',
			"Il faut exactement 2 éléments « :: » dans un bloc « comparison ». Ici, il y en a 3.",
		],
		[
			`::: retrieval-sheet Title\n${":: Q\nanswer: A\n".repeat(9)}:::`,
			'A "retrieval-sheet" block needs at most 8 "::" items. This one has 9.',
			"Il faut au plus 8 éléments « :: » dans un bloc « retrieval-sheet ». Ici, il y en a 9.",
		],
		[
			"::: choice Question?\n(x) Yes\n(x) No\n:::",
			"2 options are marked right with (x). Keep one, or use [ ] and [x] on every option if several answers are right.",
			"2 options sont marquées comme bonnes avec (x). Gardez-en une, ou utilisez [ ] et [x] pour toutes les options si plusieurs réponses sont bonnes.",
		],
		[
			"::: choice\n(x) Yes\n( ) No\n:::",
			'Write the question or title after "::: choice".',
			"Écrivez la question ou le titre après « ::: choice ».",
		],
		[
			"::: button Go\n:::",
			'Studio can’t use the text after "::: button". Write a link, such as [Read the guide](https://example.org).',
			"Studio ne peut pas utiliser le texte après « ::: button ». Écrivez un lien, comme [Lire le guide](https://example.org).",
		],
		[
			"![](/assets/chart.png)",
			"Describe the image between the square brackets, as in ![Description](/assets/image.png), or mark it {decorative}.",
			"Décrivez l’image entre les crochets, comme dans ![Description](/assets/image.png), ou marquez-la {decorative}.",
		],
		[
			"::: free-response Question?\n::: note\nText\n:::\n:::",
			'A "note" block can’t go inside a "free-response" block. Put it before or after the "free-response" block.',
			"Un bloc « note » ne peut pas aller dans un bloc « free-response ». Placez-le avant ou après le bloc « free-response ».",
		],
		[
			"::: note\nText\n\n::: checklist\n- [ ] Task\n:::\n:::",
			'A "checklist" block can’t go inside a "note" block. Put it before or after the "note" block.',
			"Un bloc « checklist » ne peut pas aller dans un bloc « note ». Placez-le avant ou après le bloc « note ».",
		],
		[
			"::: checklist\nDo these first.\n\n- [ ] Task\n:::",
			'This text can’t go inside a "checklist" block. Put it before or after the block.',
			"Ce texte ne peut pas aller dans un bloc « checklist ». Placez-le avant ou après le bloc.",
		],
		[
			"::: table\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n| C | D |\n| --- | --- |\n| 3 | 4 |\n:::",
			'A "table" block needs at most 1 table. This one has 2.',
			"Il faut au plus 1 tableau dans un bloc « table ». Ici, il y en a 2.",
		],
		[
			"::: matrix Rate each one\n1. Low\n2. High\n\n- Clear\n  - Short\n:::",
			"A statement can’t contain a nested list. Put every statement at the same level.",
			"Un énoncé ne peut pas contenir de liste imbriquée. Mettez tous les énoncés au même niveau.",
		],
		[
			"::: video /assets/a.mp4\ncaption : The exit\n:::",
			'Remove the space before the colon. Write "caption:".',
			"Retirez l’espace avant les deux-points. Écrivez « caption: ».",
		],
		[
			"::: accordion {nosuch=1}\n:: One\nText\n:: Two\nText\n:::",
			'An "accordion" block has no "nosuch" setting. Check the spelling, or remove the setting.',
			"Un bloc « accordion » n’a pas de réglage « nosuch ». Vérifiez l’orthographe ou retirez le réglage.",
		],
		[
			"::: note Title {tone=tip tone=info}\nText\n:::",
			"The same setting appears twice in these braces. Keep one of the two.",
			"Le même réglage apparaît deux fois entre ces accolades. Gardez-en un seul.",
		],
		[
			"::: hotspot Find it\n![Map](/assets/map.png)\n- Spot {x=1 x=2 y=2 correct}\n:::",
			"The same setting appears twice in these braces. Keep one of the two.",
			"Le même réglage apparaît deux fois entre ces accolades. Gardez-en un seul.",
		],
		[
			"::: hotspot Find it\n![Map](/assets/map.png)\n- Spot {x=101 y=2 correct}\n:::",
			'The "x" setting doesn’t accept this value. Use a number from 0 to 100.',
			"Le réglage « x » n’accepte pas cette valeur. Utilisez un nombre de 0 à 100.",
		],
		[
			"::: cards {columns=5}\n:: One\nText\n:: Two\nText\n:::",
			'The "columns" setting doesn’t accept this value. Use a whole number from 2 to 4.',
			"Le réglage « columns » n’accepte pas cette valeur. Utilisez un nombre entier de 2 à 4.",
		],
		[
			"::: note Title {hide=yes}\nText\n:::",
			'The "hide" setting doesn’t accept this value. Use true or false.',
			"Le réglage « hide » n’accepte pas cette valeur. Utilisez true ou false.",
		],
		[
			'::: choice Question? {private="true"}\n(x) Yes\n( ) No\n:::',
			'Remove the quotation marks around the value of "private".',
			"Retirez les guillemets autour de la valeur de « private ».",
		],
		[
			"::: self-check Task\nmodel: One\nTwo\n:: Label\nmissed: Hint\n:::",
			"Studio can’t read this line here. If it continues the text above, start it with two spaces. Otherwise, remove it.",
			"Studio ne peut pas lire cette ligne ici. Si elle continue le texte au-dessus, commencez-la par deux espaces. Sinon, retirez-la.",
		],
		[
			"::: fill-blank Title {style=word-bank}\nThe ____ is here.\nbank: a | b\n:::",
			'Write the answer in each blank, such as {answer}, and list it in "bank:" as many times as the blanks use it.',
			"Écrivez la réponse dans chaque blanc, comme {réponse}, et inscrivez-la dans « bank: » autant de fois que les blancs l’utilisent.",
		],
	])("says what to change in %j", (body, english, french) => {
		const text = `# Page\n\n${body}\n`;
		const [error, ...rest] = readLesson(text).errors;
		expect(rest).toEqual([]);
		expect(error.message).toBe(english);
		expect(
			readLesson(text, {
				formatMessage: ({ key, args }) =>
					lessonErrorMessage(key.replace("grammar.v4.", ""), "fr", args) ?? key,
			}).errors[0].message,
		).toBe(nbsp(french));
	});

	it.each([
		"::: fill-blank The capital is {SECRET}\nText {x}\n:::",
		"::: fill-blank The capital is {SECRET SECRET}\nText {x}\n:::",
		"::: retrieval-sheet Title\n:: Question {SECRET}\nanswer: A\n:: Two\nanswer: B\n:::",
	])("never repeats an answer written in the wrong braces: %j", (body) => {
		const { errors } = readLesson(`# Page\n\n${body}\n`);
		expect(errors.length).toBeGreaterThan(0);
		for (const { message, messageRef } of errors)
			expect(message + JSON.stringify(messageRef)).not.toContain("SECRET");
	});

	it.each([
		["time: 10", 'Put quotation marks around the value of "time".'],
		["variables: 3", 'Write "variables" as names and values, one on each indented line below it.'],
	])("says how to write the lesson setting %s", (setting, message) => {
		const { errors } = readLesson(`---\ntitle: Lesson\n${setting}\n---\n# Page\n\nText\n`);
		expect(errors).toMatchObject([{ message }]);
	});

	it.each([
		["task", 400, 3, "the task", "la consigne"],
		["model", 1500, 4, "the model answer", "la réponse modèle"],
		["label", 120, 5, "each criterion", "chaque critère"],
		["missed", 1500, 6, 'each hint ("missed:")', "chaque indice (« missed: »)"],
	])("names a self-check's %s and its limit, never the text", (field, max, line, en, fr) => {
		const lesson = (length: number) => {
			const long = (name: string) => (name === field ? "🙂".repeat(length) : "Short");
			return readLesson(
				`# Page\n\n::: self-check ${long("task")}\nmodel: ${long("model")}\n:: ${long("label")}\nmissed: ${long("missed")}\n:::\n`,
			);
		};
		expect(lesson(max).errors).toEqual([]);
		const { errors } = lesson(max + 1);
		expect(errors).toMatchObject([{ line, message: `Keep ${en} to ${max} characters or fewer.` }]);
		const { key, args } = errors[0].messageRef;
		expect(key).toBe("grammar.v4.self-check-invalid");
		expect(args).toEqual({ line, column: 1, field, max });
		expect(lessonErrorMessage("self-check-invalid", "fr", args)).toBe(
			nbsp(`Limitez ${fr} à ${max} caractères.`),
		);
	});
});
