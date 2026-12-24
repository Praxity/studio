import { readLesson, readSelfCheckContent, readWriteDistractorsContent } from "@praxity/grammar";
import AdmZip from "adm-zip";
import { JSDOM } from "jsdom";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
	type CourseArtifact,
	type CourseExportInput,
	compileCourse,
	deployCourse,
	selfCheckContentInput,
	writeDistractorsContentInput,
} from "../src/build";

const en = `# Practice
::: choice Which **tool** fits? {dontKnow}
(x) A torque wrench
( ) A hammer
:::
::: choice Which checks come first?
[x] Power off
[ ] Lights on
[x] Tag attached
:::
::: choice How did it go?
( ) Well
( ) Badly
:::
::: choice Private practice question {private}
(x) Private right
( ) Private wrong
:::
::: highlight Shift note {mode=evidence}
question: Which passage gives a task?
:: The night was quiet.
:: Check the pump. {key}
:::
::: self-check Explain the delay.
model: The part came late.
:: Reason
missed: Give the reason.
:::
::: write-distractors Why tag a machine? {count=2}
answer: To stop others starting it.
:: Tags are decoration
option: To make it look tidy.
:::
::: retrieval-sheet Recall later
:: Retrieval question
answer: Retrieval answer
:::
`;
const fr = `# Pratique
::: choice Quel outil convient ? {dontKnow}
(x) Une clé dynamométrique
( ) Un marteau
:::
::: highlight Note de quart
:: La nuit a été calme.
:: Vérifiez la pompe. {key}
:::
::: self-check Expliquez le retard.
model: La pièce est arrivée en retard.
:: Raison
missed: Donnez la raison.
:::
::: write-distractors Pourquoi étiqueter une machine ? {count=2}
answer: Pour empêcher sa mise en marche.
:: L’étiquette décore
option: Pour faire joli.
:::
::: retrieval-sheet Rappel ultérieur
:: Question de rappel
answer: Réponse de rappel
:::
`;

function course(sources: Record<string, string>): CourseExportInput {
	const input = {
		id: "course-1",
		title: "Tools & checks",
		sourceLocale: "en",
		content: [] as CourseExportInput["content"],
		selfCheckContents: [] as ReturnType<typeof selfCheckContentInput>[],
		writeDistractorsContents: [] as ReturnType<typeof writeDistractorsContentInput>[],
	};
	for (const [locale, source] of Object.entries(sources)) {
		let next = 0;
		const read = readLesson(source, { ids: () => `${locale}-${++next}` });
		input.content.push(
			...read.pages.map((page) => ({
				...page,
				locale,
				lessonId: `lesson-${locale}`,
				lessonTitle: `Lesson ${locale}`,
			})),
		);
		for (const block of read.pages.flatMap((page) => page.blocks)) {
			if (block.type === "selfCheck")
				input.selfCheckContents.push(
					selfCheckContentInput(block.id, readSelfCheckContent(read, block.id)),
				);
			if (block.type === "writeDistractors")
				input.writeDistractorsContents.push(
					writeDistractorsContentInput(block.id, readWriteDistractorsContent(read, block.id)),
				);
		}
	}
	return input;
}

let artifact: CourseArtifact;
let runtime: Map<string, string>;
let html: Map<string, string>;
const files = (zip: Buffer) =>
	new Map(
		new AdmZip(zip)
			.getEntries()
			.filter((entry) => !entry.isDirectory)
			.map((entry) => [entry.entryName, entry.getData().toString("latin1")]),
	);
beforeAll(async () => {
	artifact = await compileCourse(course({ en, fr }));
	runtime = files((await deployCourse(artifact, { format: "runtime" })).zip);
	html = files((await deployCourse(artifact, { format: "html" })).zip);
}, 120_000);
afterAll(() => artifact?.dispose());

it("puts the HTML export in site/, changing only the host settings, the host script and the menu link", () => {
	const { version, lessons } = JSON.parse(runtime.get("course.json") as string);
	const lessonPages = lessons.map(({ id, pageIds }: Record<string, unknown>) => ({ id, pageIds }));
	expect(version).toMatch(/^[a-f0-9]{64}$/u);
	const host = (all: Map<string, string>, prefix: string) => {
		const names = [...all.keys()].filter((name) => name.startsWith(prefix));
		expect(names).toHaveLength(1);
		return names[0];
	};
	const runtimeHost = host(runtime, "site/host-").slice("site/".length);
	const htmlHost = host(html, "host-");
	expect(runtimeHost).toMatch(/^host-runtime-[A-Z0-9]{8}\.js$/u);
	expect([...runtime.keys()].filter((name) => !name.startsWith("site/"))).toEqual(["course.json"]);
	expect(runtime.has("site/course.json")).toBe(false);
	const site = new Map(
		[...runtime]
			.filter(([name]) => name.startsWith("site/") && name !== `site/${runtimeHost}`)
			.map(([name, text]) => [
				name.slice("site/".length),
				text
					.replace(
						`type="application/json">{"format":"runtime","version":"${version}","lessons":${JSON.stringify(lessonPages)}}<`,
						() => "FORMAT",
					)
					.replaceAll(runtimeHost, "HOST")
					.replace(
						/<hr class="praxity-native-reference-divider" \/><div class="praxity-native-reference"><a class="deck-glossary-link" href="\/start\?to=[^"]*">[^<]*<\/a><\/div>/,
						"",
					),
			]),
	);
	const expected = new Map(
		[...html]
			.filter(([name]) => name !== htmlHost)
			.map(([name, text]) => [
				name,
				text
					.replace('type="application/json">{"format":"standalone"}<', () => "FORMAT")
					.replaceAll(htmlHost, "HOST"),
			]),
	);
	expect(site.get("practice.html")).toContain("FORMAT");
	expect(Object.fromEntries(site)).toEqual(Object.fromEntries(expected));
});
const learnerPageLinks = (text = "") =>
	[...new JSDOM(text).window.document.querySelectorAll<HTMLAnchorElement>('a[href^="/start"]')].map(
		(link) => [
			link.getAttribute("href"),
			link.textContent,
			link.closest("nav, main")?.id || link.closest("nav, main")?.className,
		],
	);
it.each([
	["a menu", {}, "course-nav-sidebar"],
	[
		"a menu behind a button",
		{ navToggles: { navOutline: false, navHamburgerMenu: true } },
		"course-nav-sidebar",
	],
	["no menu", { navToggles: { navOutline: false, navHamburgerMenu: false } }, "main-content"],
	["slides", { navigationStyle: "slides" }, "course-nav-sidebar"],
	["guided slides", { navigationStyle: "slides", moduleDeck: {} }, "deck-outline"],
	[
		"guided slides without an outline",
		{ navigationStyle: "slides", moduleDeck: {}, deckDesign: { outline: false } },
		"deck-outline",
	],
] as const)(
	"links every page to the learner's own page in a course with %s",
	async (_, design, place) => {
		const lesson =
			"# Practice\n\n::: self-check Expliquez. {required private=false}\nmodel: Oui.\n\n:: Exemple\nmissed: Ajoutez-en un.\n:::\n\n---\n\n# More\n\nAnd this.\n";
		const compiled = await compileCourse({
			...course({ fr: lesson }),
			...design,
		});
		try {
			const deployed = async (format: "runtime" | "html") =>
				files((await deployCourse(compiled, { format })).zip);
			const pages = [...(await deployed("runtime"))].filter(([, text]) =>
				text.includes('id="praxity-deployment-config"'),
			);
			expect(pages.length).toBeGreaterThan(0);
			for (const [name, text] of pages)
				expect(learnerPageLinks(Buffer.from(text, "latin1").toString("utf8")), name).toEqual([
					[
						`/start?to=${encodeURIComponent(name.slice("site".length))}`,
						"Vos réponses et déconnexion",
						place,
					],
				]);
			for (const text of (await deployed("html")).values())
				expect(text).not.toContain("/start?to=");
		} finally {
			await compiled.dispose();
		}
	},
);

it("lists the lessons, questions and right answers in course.json", () => {
	const text = Buffer.from(runtime.get("course.json") ?? "", "latin1").toString("utf8");
	expect(JSON.parse(text)).toEqual({
		format: 1,
		courseId: "course-1",
		version: expect.stringMatching(/^[0-9a-f]{64}$/u),
		title: "Tools & checks",
		lessons: [
			{
				id: "lesson-en",
				title: "Lesson en",
				language: "en",
				pageIds: ["en-1"],
				questions: [
					{
						id: "en-6",
						pattern: "choice",
						wording: "Which tool fits?",
						multiple: false,
						dontKnow: true,
						options: [
							{ id: "en-4", label: "A torque wrench", correct: true },
							{ id: "en-5", label: "A hammer", correct: false },
						],
					},
					{
						id: "en-11",
						pattern: "choice",
						wording: "Which checks come first?",
						multiple: true,
						dontKnow: false,
						options: [
							{ id: "en-8", label: "Power off", correct: true },
							{ id: "en-9", label: "Lights on", correct: false },
							{ id: "en-10", label: "Tag attached", correct: true },
						],
					},
					{
						id: "en-15",
						pattern: "choice",
						wording: "How did it go?",
						multiple: false,
						dontKnow: true,
						options: [
							{ id: "en-13", label: "Well", correct: null },
							{ id: "en-14", label: "Badly", correct: null },
						],
					},
					{
						id: "en-22",
						pattern: "highlight",
						wording: "Which passage gives a task?",
						multiple: false,
						dontKnow: false,
						options: [
							{ id: "en-20", label: "The night was quiet.", correct: false },
							{ id: "en-21", label: "Check the pump.", correct: true },
						],
					},
					{
						id: "en-24",
						pattern: "self-check",
						wording: "Explain the delay.",
						multiple: false,
						dontKnow: false,
						options: [],
					},
					{
						id: "en-26",
						pattern: "write-distractors",
						wording: "Why tag a machine?",
						multiple: false,
						dontKnow: false,
						options: [],
					},
				],
			},
			{
				id: "lesson-fr",
				title: "Lesson fr",
				language: "fr",
				pageIds: ["fr-1"],
				questions: [
					{
						id: "fr-6",
						pattern: "choice",
						wording: "Quel outil convient ?",
						multiple: false,
						dontKnow: true,
						options: [
							{ id: "fr-4", label: "Une clé dynamométrique", correct: true },
							{ id: "fr-5", label: "Un marteau", correct: false },
						],
					},
					{
						id: "fr-9",
						pattern: "highlight",
						wording: "Note de quart",
						multiple: true,
						dontKnow: false,
						options: [
							{ id: "fr-7", label: "La nuit a été calme.", correct: false },
							{ id: "fr-8", label: "Vérifiez la pompe.", correct: true },
						],
					},
					{
						id: "fr-11",
						pattern: "self-check",
						wording: "Expliquez le retard.",
						multiple: false,
						dontKnow: false,
						options: [],
					},
					{
						id: "fr-13",
						pattern: "write-distractors",
						wording: "Pourquoi étiqueter une machine ?",
						multiple: false,
						dontKnow: false,
						options: [],
					},
				],
			},
		],
	});
});

it("refuses a runtime export when two pages share a question ID, and still exports HTML", async () => {
	const input = course({ en: "# Practice\n::: choice Pick one\n(x) Yes\n( ) No\n:::\n" });
	input.content.push({ ...structuredClone(input.content[0]), id: "second" });
	const repeated = await compileCourse(input);
	try {
		await expect(deployCourse(repeated, { format: "runtime" })).rejects.toThrow(
			"The runtime export found this question ID twice: en-6",
		);
		await expect(deployCourse(repeated, { format: "html" })).resolves.toBeDefined();
	} finally {
		await repeated.dispose();
	}
});

it.each([
	["course", (input: CourseExportInput) => (input.id = "course/1")],
	["lesson", (input: CourseExportInput) => delete input.content[0].lessonId],
	["page", (input: CourseExportInput) => (input.content[0].id = "p".repeat(129))],
])("refuses a runtime export whose %s ID the host can't store", async (owner, change) => {
	const input = course({ en: "# Practice\nRead this.\n" });
	change(input);
	const invalid = await compileCourse(input);
	try {
		await expect(deployCourse(invalid, { format: "runtime" })).rejects.toThrow(
			`The runtime export can't use this ${owner} ID`,
		);
	} finally {
		await invalid.dispose();
	}
});

it("gives two different sites two versions, and the same site the same version", async () => {
	const lesson = { en: "# Practice\nRead this.\n" };
	const exported = async (courseHomeUrl?: string) => {
		const compiled = await compileCourse({ ...course(lesson), courseHomeUrl });
		try {
			const all = files((await deployCourse(compiled, { format: "runtime" })).zip);
			return {
				version: JSON.parse(all.get("course.json") as string).version,
				linked: [...all.values()].some((text) => text.includes("https://home.example.org/a")),
			};
		} finally {
			await compiled.dispose();
		}
	};
	const [plain, again, home] = [
		await exported(),
		await exported(),
		await exported("https://home.example.org/a"),
	];
	expect([plain.linked, home.linked]).toEqual([false, true]);
	expect(again.version).toBe(plain.version);
	expect(home.version).not.toBe(plain.version);
});

it("lists code and math under a question, and a regional locale as its language", async () => {
	const input = course({
		"fr-CA":
			"# P\n::: choice Que s’affiche-t-il ?\n```js\nconsole.log(1)\n```\n(x) 1\n( ) 2\n:::\n::: choice Résolvez\n$$\nx^2 = 4\n$$\n(x) 2\n( ) 3\n:::\n",
	});
	const compiled = await compileCourse(input);
	try {
		const all = files((await deployCourse(compiled, { format: "runtime" })).zip);
		const { lessons } = JSON.parse(
			Buffer.from(all.get("course.json") as string, "latin1").toString("utf8"),
		);
		expect(lessons[0].language).toBe("fr");
		expect(lessons[0].questions.map(({ wording }: { wording: string }) => wording)).toEqual([
			"Que s’affiche-t-il ?\nconsole.log(1)",
			"Résolvez\nx^2 = 4",
		]);
	} finally {
		await compiled.dispose();
	}
});

it("lists a highlight's mark limit only when the learner can't mark every key passage", async () => {
	const highlight = (title: string, setting: string) =>
		`::: highlight ${title}${setting}\n:: One. {key}\n:: Two. {key}\n:: Three. {key}\n:: Four.\n:::\n`;
	const limited = await compileCourse(
		course({
			en: `# Practice\n${[
				["No limit", ""],
				["Limit below", " {maxMarks=2}"],
				["Limit equal", " {maxMarks=3}"],
				["Limit above", " {maxMarks=4}"],
				["One mark", " {maxMarks=1}"],
			]
				.map(([title, setting]) => highlight(title, setting))
				.join("")}`,
		}),
	);
	try {
		const { zip } = await deployCourse(limited, { format: "runtime" });
		const { lessons } = JSON.parse(files(zip).get("course.json") as string);
		expect(
			lessons[0].questions.map(
				({ wording, multiple, limit }: { wording: string; multiple: boolean; limit?: number }) => [
					wording,
					multiple,
					limit,
				],
			),
		).toEqual([
			["No limit", true, undefined],
			["Limit below", true, 2],
			["Limit equal", true, undefined],
			["Limit above", true, undefined],
			["One mark", false, undefined],
		]);
	} finally {
		await limited.dispose();
	}
});

it("refuses a highlight with more passages than the host stores", async () => {
	const passages = Array.from({ length: 257 }, (_, index) => `:: Passage ${index}.`).join("\n");
	const long = await compileCourse(
		course({ en: `# Practice\n::: highlight Note\n${passages}\n:: Key. {key}\n:::\n` }),
	);
	try {
		await expect(deployCourse(long, { format: "runtime" })).rejects.toThrow(
			"The runtime export allows 256 options or passages in a question",
		);
	} finally {
		await long.dispose();
	}
});

it("refuses review comments in a runtime export", async () => {
	await expect(deployCourse(artifact, { format: "runtime", reviewMode: true })).rejects.toThrow(
		"Review mode is available only for standalone HTML deployments.",
	);
});
