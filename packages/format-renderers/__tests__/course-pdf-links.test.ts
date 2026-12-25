import { describe, expect, it } from "vitest";
import { readLessonFixture } from "../../grammar/__tests__/helpers/lesson-fixture.ts";
import {
	buildCoursePdfSource,
	CoursePdfError,
	type CoursePdfOptions,
	exportCoursePdf,
} from "../src/pipelines/course-pdf.ts";

const NOTE = "Available in the interactive course; its contents are not included in this PDF.";
const PRINTED_NOTE =
	"Available in the interactive course\\; its contents are not included in this PDF\\.";
const FIELDS: Record<string, (link: string) => string> = {
	paragraph: (link) => `See ${link} now.`,
	heading: (link) => `## See ${link} now\n\nText.`,
	"table cell": (link) => `| Item |\n| --- |\n| ${link} |`,
	checklist: (link) => `::: checklist\n- [ ] See ${link} now.\n:::`,
	question: (link) => `::: choice Pick ${link}\n(x) One\n( ) Two\n:::`,
};

function course(sources: string[], options: Partial<CoursePdfOptions> = {}): CoursePdfOptions {
	return {
		title: "Workbook",
		locale: "en",
		lessons: sources.map((source, index) => {
			const blocks = readLessonFixture(source).blocks;
			return {
				id: `lesson-${index + 1}`,
				title: `Lesson ${index + 1}`,
				locale: "en",
				blocks,
			};
		}),
		...options,
	};
}
const page = (body: string) => `# Start\n\n${body}\n`;

describe.each(Object.entries(FIELDS))("links in a %s", (_field, field) => {
	const build = (target: string) =>
		buildCoursePdfSource(course([page(field(`[LABEL](${target})`))]));

	it.each(["tel:+18005550100", "mailto:help@example.org", "https://example.org/guide"])(
		"keeps %s live",
		(target) => {
			const result = build(target);
			expect(result.typstSource).toContain(`#link("${target}")[LABEL]`);
			expect(result.diagnostics).toEqual([]);
		},
	);

	it("gives a link without a scheme https", () => {
		expect(build("//example.org/a").typstSource).toContain('#link("https://example.org/a")[LABEL]');
	});

	it.each(["assets/guide.zip", "other.html", "?query=1"])(
		"prints %s as its label with the note and tells the author",
		(target) => {
			const result = build(target);
			expect(result.typstSource).toContain(`LABEL#footnote[${PRINTED_NOTE}]`);
			expect(result.typstSource).not.toContain(target);
			expect(result.diagnostics).toEqual([
				expect.objectContaining({
					lessonId: "lesson-1",
					blockId: expect.any(String),
					message: NOTE,
				}),
			]);
		},
	);

	it.each([
		"javascript:alert",
		"JaVaScRiPt:alert",
		"data:text/html,x",
		"file:///etc/passwd",
		"vbscript:x",
		"https://",
	])("stops for %s", (target) => {
		expect(() => build(target)).toThrow(
			`In the lesson “Lesson 1”, the PDF can’t use the address of the link “LABEL” (${target}). Use a course file or page, or an https:, http:, mailto: or tel: address.`,
		);
	});
});

it("prints a button to a course file as its label with the note below", () => {
	const result = buildCoursePdfSource(
		course([page("::: button [Get the guide](assets/guide.zip)\n:::")]),
	);
	expect(result.typstSource).toContain(`Get the guide\n\n${PRINTED_NOTE}`);
	expect(result.diagnostics).toHaveLength(1);
});

it("prints the note in the language of the text around the link", () => {
	const input = course([page("Voir [le guide](assets/guide.zip).")]);
	input.lessons[0].locale = "fr";
	expect(buildCoursePdfSource(input).typstSource).toContain(
		"le guide#footnote[Disponible dans le cours interactif\\; son contenu n’est pas inclus dans ce PDF\\.]",
	);
});

it("links to a course page by its published filename, across lessons", () => {
	const input = course([
		page("See [check](check.html), [again](./check-2.html#part) and [home](index.html)."),
		"# Check\n\nOne.\n\n# Check\n\nTwo.\n",
	]);
	const result = buildCoursePdfSource(input);
	const anchors = input.lessons.flatMap((lesson) =>
		lesson.blocks
			.filter((block) => block.type === "pageBreak")
			.map((block) => `p-${Buffer.from(`${lesson.id}/${block.id}`).toString("hex")}`),
	);
	expect(result.typstSource).toContain(`#link(<${anchors[0]}>)[home]`);
	expect(result.typstSource).toContain(`#link(<${anchors[1]}>)[check]`);
	expect(result.typstSource).toContain(`#link(<${anchors[2]}>)[again]`);
	expect(result.diagnostics).toEqual([]);
});

it.each([
	[
		"en",
		"#gone",
		"In the lesson “Lesson 1”, the link “the *form*” (#gone) goes to content that is hidden or isn’t in the PDF. Show that content or change the link.",
	],
	[
		"fr",
		"#gone",
		"Dans la leçon «\u00a0Lesson 1\u00a0», le lien «\u00a0the *form*\u00a0» (#gone) mène à un contenu masqué ou absent du PDF. Affichez ce contenu ou modifiez le lien.",
	],
	[
		"fr",
		"javascript:x",
		"Dans la leçon «\u00a0Lesson 1\u00a0», le PDF ne peut pas utiliser l’adresse du lien «\u00a0the *form*\u00a0» (javascript:x). Utilisez un fichier ou une page du cours, ou une adresse https:, http:, mailto: ou tel:.",
	],
])(
	"names the lesson and link in %s when %s stops the export",
	(diagnosticLocale, target, reason) => {
		for (const body of [
			`See [the \\*form\\*](${target}).`,
			`::: button [the \\*form\\*](${target})\n:::`,
		]) {
			let failure: unknown;
			try {
				buildCoursePdfSource(course([page(body)], { diagnosticLocale }));
			} catch (error) {
				failure = error;
			}
			expect(failure).toBeInstanceOf(CoursePdfError);
			expect((failure as CoursePdfError).reason).toBe(reason);
			expect((failure as CoursePdfError).lessonId).toBe("lesson-1");
		}
	},
);

it.each([
	["no content", ""],
	["only an empty block", "```\n```\n"],
])("prints a link to a page with %s as its label with the note", (_name, body) => {
	const result = buildCoursePdfSource(
		course([page("See [the draft](draft.html)."), `# Draft {hideTitle}\n\n${body}`]),
	);
	expect(result.typstSource).toContain(`the draft#footnote[${PRINTED_NOTE}]`);
	expect(result.diagnostics.filter(({ message }) => message === NOTE)).toHaveLength(1);
});

it
	.skipIf(!process.env.PRAXITY_TEST_TYPST)
	.each([
		"[file](assets/guide.zip)",
		"[page](start.html)",
		"[phone](tel:+18005550100)",
		"[web](https://example.org)",
		"Item@source{Survey, 2024}",
	])("compiles a table longer than a page with %s in its header row", async (header) => {
	const rows = Array.from({ length: 60 }, (_, index) => `| Row ${index + 1} | Text |`);
	const { pdf } = await exportCoursePdf({
		...course([page([`| ${header} | Other |`, "| --- | --- |", ...rows].join("\n"))]),
		executablePath: process.env.PRAXITY_TEST_TYPST as string,
	});
	expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
});

it.skipIf(!process.env.PRAXITY_TEST_TYPST)(
	"compiles every kind of link in every field with real Typst",
	async () => {
		const links = [
			"[phone](tel:+18005550100)",
			"[file](assets/guide.zip)",
			"[page](check.html)",
			"[elsewhere](other.html)",
		];
		const body = Object.values(FIELDS)
			.flatMap((field) => links.map(field))
			.concat(links.map((link) => `::: button ${link}\n:::`))
			.join("\n\n");
		const { pdf } = await exportCoursePdf({
			...course([page(body), "# Check\n\nDone.\n"]),
			executablePath: process.env.PRAXITY_TEST_TYPST as string,
		});
		expect(pdf.toString("latin1")).toContain("(tel:+18005550100)");
	},
);

it("prints a block with a title and a name, and leaves out a hidden one with its title", () => {
	const accordion = (settings: string) =>
		page(`::: accordion Gloves ${settings}\n:: First\nInside.\n:::\n\nAfter.`);
	const named = JSON.stringify(buildCoursePdfSource(course([accordion("{name=tips}")])));
	expect(named).toContain("Gloves");
	expect(named).toContain("Inside");
	const hidden = JSON.stringify(buildCoursePdfSource(course([accordion("{hide name=tips}")])));
	expect(hidden).not.toContain("Gloves");
	expect(hidden).not.toContain("Inside");
	expect(hidden).toContain("After");
});
