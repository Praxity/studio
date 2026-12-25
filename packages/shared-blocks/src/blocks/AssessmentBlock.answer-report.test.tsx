import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
	openReportingCourse,
	REPORTING_FORMATS,
	type ReportingFormat,
} from "../../../export-pipeline/tests/fixtures/answer-reporting";
import startedCourses from "../../../export-pipeline/tests/fixtures/answers-before-readable-reports.json" with {
	type: "json",
};
import { readBlockFixture } from "../../../grammar/__tests__/helpers/lesson-fixture.ts";
import { choiceInteractionReport } from "../assessment-choice";
import { assessmentAnswerText } from "../assessment-response";
import { categorizeItems } from "../assessment-saved-state";
import { compileBlockStatePolicy } from "../block-state-policy";
import { adaptGrammarPreviewBlocks } from "../grammar-adapter";
import { LocaleContext } from "../i18n/locale-context";
import { getStrings } from "../i18n/strings";
import type { LearnerStateValue } from "../learner-state";
import type { AssessmentBlockData, PraxityBlock } from "../types";
import { initAssessmentGroups } from "../viewer/assessment-group-runtime";
import { PreviewAssessmentBlock } from "./AssessmentBlock";

const LIMITS = { scorm12: 250, scorm2004: 3900, xapi: undefined };
let course: ReturnType<typeof openReportingCourse> | undefined;
Object.defineProperty(document, "fonts", { configurable: true, value: new EventTarget() });

afterEach(() => {
	cleanup();
	course?.close();
	course = undefined;
});

function read(source: string): PraxityBlock[] {
	const lesson = readBlockFixture(source);
	expect(lesson.errors).toEqual([]);
	return adaptGrammarPreviewBlocks(lesson.blocks).filter(
		({ type }) => type === "assessment" || type === "assessmentGroup",
	);
}

function wholeAnswer({ response }: AssessmentBlockData): unknown {
	switch (response?.type) {
		case "matching":
			return Object.fromEntries(response.pairs.map(({ id, correctMatch }) => [id, correctMatch]));
		case "sequence":
			return response.items.map(({ id }) => id);
		case "categorize":
			return Object.fromEntries(
				categorizeItems(response.categories).map(({ key, correctCategoryId }) => [
					key,
					correctCategoryId,
				]),
			);
		case "matrix":
			return Object.fromEntries(response.statements.map(({ id }) => [id, [2]]));
		case "fillBlank":
			return Object.fromEntries(response.blanks.map(({ id, answer }) => [id, answer]));
		case "hotspot":
			return response.hotspots.filter(({ isCorrect }) => isCorrect).map(({ id }) => id);
		default:
			return "First paragraph.\n\nSecond paragraph.";
	}
}

function answerText(format: ReportingFormat, data: AssessmentBlockData): string {
	const { response } = data;
	if (!response) throw new Error("Missing response");
	if (response.type !== "choice")
		return assessmentAnswerText(
			response,
			wholeAnswer(data) as LearnerStateValue,
			getStrings("en"),
			LIMITS[format],
		);
	const chosen = response.options.filter(({ isCorrect }) => isCorrect).map(({ id }) => id);
	const limit = format === "scorm12" ? 255 : undefined;
	return choiceInteractionReport(response.options, new Set(chosen), "en", limit).responseText;
}

function draft(block: PraxityBlock) {
	const data = block.data as unknown as AssessmentBlockData;
	return {
		version: 1,
		kind: "assessment",
		assessmentType: data.assessmentType,
		attemptCount: 0,
		checked: false,
		correct: false,
		completed: false,
		interacted: true,
		answer: wholeAnswer(data),
	};
}

function Question({
	block,
	format,
	locale = "en",
}: {
	block: PraxityBlock;
	format: ReportingFormat;
	locale?: string;
}) {
	return (
		<MantineProvider>
			<LocaleContext.Provider value={locale}>
				<div data-block-id={block.id}>
					<PreviewAssessmentBlock
						data={block.data as unknown as AssessmentBlockData}
						blockId={block.id}
						answerTextLimit={LIMITS[format]}
						choiceResponseLimit={format === "scorm12" ? 255 : undefined}
					/>
				</div>
			</LocaleContext.Provider>
		</MantineProvider>
	);
}

function submitAnswers(format: ReportingFormat, blocks: PraxityBlock[], locale = "en") {
	course = openReportingCourse(format);
	for (const block of blocks) course.provider.set(block.id, draft(block) as never);
	const { container } = render(
		<div>
			{blocks.map((block) => (
				<Question key={block.id} block={block} format={format} locale={locale} />
			))}
		</div>,
	);
	for (const submit of container.querySelectorAll("[data-assessment-submit]"))
		fireEvent.click(submit);
	return course.reported();
}

const list = (count: number, write: (n: number) => string) =>
	Array.from({ length: count }, (_, index) => write(index + 1)).join("\n");

const questions = {
	match: `::: match Relier
- Glace -> Solide
- Vapeur -> Gaz
:::`,
	categorize: `::: categorize Trier
:: Solide
- Glace
:: Gaz
- Vapeur
:::`,
	matrix: `::: matrix Évaluer
1. Jamais
2. Toujours
- Je suis prêt
- Je suis écouté
:::`,
	order: `::: order Ordonner
1. Laver
2. Égoutter
:::`,
	"fill-blank": `::: fill-blank Compléter
{Paris} est en {France}.
:::`,
	hotspot: `::: hotspot Repérer
![Salle](/assets/room.png)
- A-B {x=30 y=40 correct}
- A_B {x=60 y=40 correct}
- Porte {x=80 y=40}
:::`,
};
const french = {
	match: "Glace : Solide | Vapeur : Gaz",
	categorize: "Glace : Solide | Vapeur : Gaz",
	matrix: "Je suis prêt : Toujours | Je suis écouté : Toujours",
	order: "1. Laver | 2. Égoutter",
	"fill-blank": "1. Paris | 2. France",
	hotspot: "A-B | A_B",
};

const ordinary: Array<[string, string, string, string]> = [
	["fr", "Arrêter le travail", "Continuer", "arreter-le-travail"],
	["en", "Stop work and isolate the hazard", "Go on", "stop-work-and-isolate-the-hazard"],
	["fr", "Fichier > Enregistrer", "Fichier > Fermer", "fichier-enregistrer"],
	["en", "Phase 1 -> 2", "Phase 2 -> 3", "phase-1-2"],
	["en", "10,000 people", "$1,000", "10-000-people"],
	["fr", "10 $-20 $", "21 $-30 $", "10-20"],
	["fr", "25.12.2026", "26.12.2026", "25-12-2026"],
	["en", "10 – 20 °C", "24/7", "10-20-c"],
	["en", "x = -3", "x = 4", "x-3"],
	["fr", "Environ 2,5 heures", "Environ 4 heures", "environ-2-5-heures"],
];
const alike = {
	en: "Tell your supervisor about the incident and then fill in the report",
	fr: "Prévenir la personne responsable de l’équipe puis remplir le rapport",
};
const unclear: Array<[string, string, string]> = [
	["en", "5 > 3", "5 < 3"],
	["fr", "pêcheur", "pécheur"],
	["en", "5 kΩ", "10 kΩ"],
	["fr", "+", "Plus tard"],
	["en", "-10 °C", "20 °C"],
	["en", "- 10 °C", "20 °C"],
	["fr", "− 10 °C", "20 °C"],
	["fr", "≥ 5", "4"],
	["en", "$-\\frac{1}{2}$", "$\\frac{3}{4}$"],
	["en", "$1,234.50", "$1,500"],
	["en", ".5 mg", "5 mg"],
	["fr", "2,5 mg", "25 mg"],
	["fr", "1 234,50 $", "1 500 $"],
];

function chooseFirst(format: ReportingFormat, locale: string, options: string[], settings = "") {
	const [block] = read(
		`::: choice Choose${settings}\n${options.map((label, index) => `(${index ? " " : "x"}) ${label}`).join("\n")}\n:::`,
	);
	const reporting = openReportingCourse(format);
	course = reporting;
	const { container } = render(<Question block={block} format={format} locale={locale} />);
	return (position = 0) => {
		fireEvent.click([...container.querySelectorAll("input")].at(position) as HTMLElement);
		fireEvent.click(container.querySelector("[data-assessment-submit]") as HTMLElement);
		return reporting.reported()[0];
	};
}

describe.each(REPORTING_FORMATS)("choices reported in %s", (format) => {
	const slugType = { scorm12: "performance", scorm2004: "choice", xapi: "choice" }[format];
	const wordType = { scorm12: "performance", scorm2004: "other", xapi: "choice" }[format];
	const separator = format === "scorm2004" ? "_" : "-";
	const unsureResult = format === "xapi" ? "incorrect" : "neutral";

	it.each(ordinary)("keeps the identifier in %s for %s", (locale, label, other, slug) => {
		expect(chooseFirst(format, locale, [label, other])()).toMatchObject({
			type: slugType,
			text: slug.replaceAll("-", separator),
			result: "correct",
		});
	});

	it.each(unclear)("sends the words in %s for %s", (locale, label, other) => {
		const { type, text, result } = chooseFirst(format, locale, [label, other])();
		expect({ type, result }).toEqual({ type: wordType, result: "correct" });
		if (format === "xapi") expect(text).toMatch(/^[a-z0-9-]+$/);
		else expect(text).toBe(label);
	});

	it.each(["en", "fr"] as const)("tells apart long options that start alike in %s", (locale) => {
		const labels = [`${alike[locale]} A`, `${alike[locale]} B`, "C", "D"];
		const { type, text } = chooseFirst(format, locale, labels)(1);
		if (format === "scorm12")
			expect({ type, text }).toEqual({ type: "performance", text: labels[1] });
		else expect(text).toMatch(/[-_]b$/);
	});

	it.each([
		["en", "I don't know"],
		["fr", "Je ne sais pas"],
	])("words an unsure answer in %s only beside worded options", (locale, unsure) => {
		const known = chooseFirst(format, locale, ["Yes", "No"], " {dontKnow=true}")(-1);
		expect(known).toMatchObject({
			text: `dont${separator}know`,
			type: slugType,
			result: unsureResult,
		});
		cleanup();
		course?.close();
		const worded = chooseFirst(format, locale, ["5 > 3", "5 < 3"], " {dontKnow=true}")(-1);
		expect(worded).toMatchObject({ type: wordType, result: unsureResult });
		expect(worded.text).toBe(format === "xapi" ? "dont-know" : unsure);
	});
});

describe.each(REPORTING_FORMATS)("answers reported in %s", (format) => {
	const worded = { scorm12: "performance", scorm2004: "other", xapi: "other" }[format];
	const blanks = { scorm12: "fill-in", scorm2004: "long-fill-in", xapi: "long-fill-in" }[format];

	it.each(Object.keys(questions) as Array<keyof typeof questions>)(
		"sends the words of a %s answer in French and English",
		(keyword) => {
			const [block] = read(questions[keyword]);
			const type = keyword === "fill-blank" ? blanks : worded;
			expect(submitAnswers(format, [block], "fr")).toEqual([
				expect.objectContaining({ id: block.id, type, text: french[keyword] }),
			]);
			cleanup();
			course?.close();
			expect(submitAnswers(format, [block])[0].text).toBe(french[keyword].replaceAll(" :", ":"));
		},
	);

	it.each([36, 37])("stores answers with %i entries", (count) => {
		const spots = (n: number) => `- Spot ${n} {x=${n} y=${n} correct}`;
		const blocks = read(
			[
				`::: match Pair\n${list(count, (n) => `- P${n} -> M${n}`)}\n:::`,
				`::: order Order\n${list(count, (n) => `${n}. Step ${n}`)}\n:::`,
				`::: categorize Sort\n:: One\n${list(count, (n) => `- Item ${n}`)}\n:: Two\n- Other\n:::`,
				`::: matrix Rate\n1. Low\n2. High\n\n${list(count, (n) => `- Statement ${n}`)}\n:::`,
				`::: fill-blank Fill\n${list(count, (n) => `{w${n}}`)}\n:::`,
				`::: hotspot Find\n![Map](/assets/map.png)\n${list(count, spots)}\n:::`,
				`::: choice Pick\n${list(count, (n) => `[x] Option ${n}`)}\n[ ] None\n:::`,
			].join("\n\n"),
		);
		expect(blocks).toHaveLength(7);
		const reporting = openReportingCourse(format);
		course = reporting;
		for (const { id, data } of blocks) {
			const question = data as unknown as AssessmentBlockData;
			const { assessmentType } = question;
			reporting.runtime.trackInteraction(id, answerText(format, question), true, 100, {
				assessmentType,
			});
		}
		const reported = reporting.reported();
		expect(reported.map(({ id }) => id)).toEqual(blocks.map(({ id }) => id));
		expect(reported.map(({ text }) => Boolean(text))).toEqual(blocks.map(() => true));
		if (format === "scorm12") return;
		const entries = reported.map(({ text = "" }) => text.split(/ \| |\[,\]/).length);
		expect(entries).toEqual([count, count, count + 1, count, count, count, count]);
		if (format === "scorm2004")
			expect(reported.at(-1)?.type).toBe(count === 36 ? "choice" : "other");
	});

	it("keeps two questions on one page apart when they share labels", () => {
		const blocks = read(`${questions.order}\n\n${questions.order}`);
		expect(submitAnswers(format, blocks, "fr")).toEqual(
			blocks.map(({ id }) => expect.objectContaining({ id, text: french.order })),
		);
	});

	it("keeps both paragraphs of a written answer for the learner", () => {
		const [block] = read("::: free-response Reflect\n:::");
		const [{ text }] = submitAnswers(format, [block]);
		expect(text).toBe(
			format === "scorm2004"
				? "First paragraph.  Second paragraph."
				: "First paragraph.\n\nSecond paragraph.",
		);
		expect(course?.provider.get(block.id)).toMatchObject({
			answer: "First paragraph.\n\nSecond paragraph.",
		});
	});

	it("keeps a private question in a group out of the report", async () => {
		const blocks = read(`::: group Review
::: order Steps {required=true}
1. Wash
2. Dry
:::
::: free-response Reflect {private=true required=true}
:::
:::`);
		const [group, ...members] = blocks;
		const policy = compileBlockStatePolicy(blocks);
		course = openReportingCourse(format, {}, policy);
		for (const block of members) course.provider.set(block.id, draft(block) as never);
		const { container } = render(
			<div data-testid="root">
				<div data-assessment-group-header={group.id} />
				{members.map((block) => (
					<Question key={block.id} block={block} format={format} />
				))}
			</div>,
		);
		const dispose = initAssessmentGroups({
			blocks,
			root: container,
			labels: getStrings("en") as never,
		});
		fireEvent.click(await screen.findByRole("button", { name: /all/i }));
		await waitFor(() => expect(course?.reported()).toHaveLength(1));
		expect(course.provider.get(members[1].id)).toMatchObject({ checked: true });
		expect(course.reported()).toEqual([
			expect.objectContaining({ id: members[0].id, text: "1. Wash | 2. Dry" }),
		]);
		expect(JSON.stringify(course.reported())).not.toContain("paragraph");
		dispose();
	});

	it("continues an attempt started with the previous package", () => {
		const [block] = read(`::: categorize Sort the states {scored points=10 attempts=2}
:: Solid
- Ice
:: Gas
- Steam
:::`);
		const before: Record<string, string> = { ...startedCourses[format] };
		course = openReportingCourse(format, before);
		const old = course.reported();
		render(<Question block={{ ...block, id: "states" }} format={format} />);
		const pick = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
		expect(screen.getByRole("radio", { name: "Ice: Gas" })).toBeChecked();
		expect(screen.getByRole("radio", { name: "Steam: Gas" })).toBeChecked();
		expect(course.reported()).toEqual(old);

		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		pick("Ice: Solid");
		pick("Steam: Gas");
		expect(course.reported()).toEqual(old);
		fireEvent.click(document.querySelector<HTMLElement>("[data-assessment-submit]") as HTMLElement);
		expect(course.reported()).toEqual([
			...old,
			{
				id: "states",
				type: worded,
				text: "Ice: Solid | Steam: Gas",
				result: "correct",
				score: "100",
			},
		]);
		expect(course.runtime.getInteractions()).toMatchObject([
			{ id: "states", correct: true, score: 100, attemptsUsed: 2 },
		]);
	});
});
