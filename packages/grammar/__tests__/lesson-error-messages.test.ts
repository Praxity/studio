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
			'This can’t go inside a "free-response" block. Move it out, or remove it.',
			"Ceci ne peut pas aller dans un bloc « free-response ». Déplacez-le ailleurs ou retirez-le.",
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
