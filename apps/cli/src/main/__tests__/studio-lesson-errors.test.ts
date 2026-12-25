import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { JSDOM } from "jsdom";
import { afterEach, expect, it } from "vitest";
import { startStudioServer } from "../studio/server";

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
	for (const dispose of cleanup.splice(0).reverse()) await dispose();
});

const lesson = (body: string, front = "") =>
	`---\ntitle: Lesson\n${front}---\n# Welcome\n\nOpening.\n\n${body}\n`;
const brokenSetting = "::: note Title {nosuch=1}\nWords\n:::";
const practice = "::: choice Secret question {private required}\n(x) Secret answer\n( ) No\n:::";

async function studio(lessons: Record<string, string>, locale = "en") {
	const root = await mkdtemp(join(tmpdir(), "studio-lesson-errors-"));
	cleanup.push(() => rm(root, { recursive: true, force: true }));
	await writeFile(
		join(root, "course.yaml"),
		`title: Course\nlocale: ${locale}\nlessons: [${Object.keys(lessons).join(", ")}]\n`,
	);
	const save = (file: string, source: string) => writeFile(join(root, file), source);
	for (const [file, source] of Object.entries(lessons)) await save(file, source);
	const server = await startStudioServer({
		projectDir: root,
		exportAssetsDir: resolve(import.meta.dirname, "../../../resources/export-assets"),
	});
	cleanup.push(() => server.close());
	const open = async (
		url = `${server.origin}/`,
		headers: Record<string, string> = {
			Accept: "text/html,*/*;q=0.8",
			"Sec-Fetch-Dest": "document",
		},
	) => {
		const response = await fetch(url, { headers });
		const text = await response.text();
		const { document } = new JSDOM(text).window;
		return { response, text, document, heading: document.querySelector("h1")?.textContent?.trim() };
	};
	return { origin: server.origin, save, open };
}

const texts = (document: Document, selector: string) =>
	[...document.querySelectorAll(selector)].map((element) => element.textContent?.trim());
const links = (document: Document) =>
	[...document.querySelectorAll("a")].map((link) => [link.textContent, link.getAttribute("href")]);

it.each([
	{
		locale: "en",
		title: "Fix 3 errors in this course",
		sentence: "You can’t export the course until you fix them.",
		items: [
			'Line 8 A "note" block has no "nosuch" setting. Check the spelling, or remove the setting.',
			'Line 12 There is no "nosuch" block. Check the spelling of the name after ":::".',
			"Line 3 The language code isn’t valid.",
		],
		again: "Check again",
		anyway: "Open the preview anyway",
		note: "Parts with an error may look wrong or be missing.",
	},
	{
		locale: "fr",
		title: "Corrigez 3 erreurs dans ce cours",
		sentence: "Vous ne pouvez pas exporter le cours tant qu’elles ne sont pas corrigées.",
		items: ["Ligne 8 ", "Ligne 12 ", "Ligne 3 Le code de langue n’est pas valide."],
		again: "Vérifier de nouveau",
		anyway: "Ouvrir l’aperçu quand même",
		note: "Les parties qui contiennent une erreur peuvent mal s’afficher ou être absentes.",
	},
])("lists every lesson error before the course opens in $locale", async (expected) => {
	const { open } = await studio(
		{
			"fine.prax": lesson("Text"),
			"welcome.prax": lesson(`${brokenSetting}\n\n::: nosuch Title\nWords\n:::`),
			"budget.prax": lesson("Text", "lang: zzzzzzzzzz\n"),
		},
		expected.locale,
	);
	const { response, document, heading } = await open();
	expect(response.status).toBe(200);
	expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
	expect(document.documentElement.lang).toBe(expected.locale);
	expect(document.title).toBe(expected.title);
	expect(heading).toBe(expected.title);
	expect(texts(document, "h2")).toEqual(["welcome.prax", "budget.prax"]);
	expect(document.querySelectorAll("main h2 + ul")).toHaveLength(2);
	const items = texts(document, "li");
	expect(items).toHaveLength(3);
	for (const [index, item] of expected.items.entries())
		expect(items[index]?.startsWith(item), items[index]).toBe(true);
	expect(texts(document, "main > p")).toEqual([expected.sentence, expected.note]);
	expect(links(document)).toEqual([
		[expected.again, "/"],
		[expected.anyway, expect.stringMatching(/\/canvas\/preview\/.+\.html\?praxity-resume=0$/)],
	]);
});

it("opens the course from its own address and stays there on reload", async () => {
	const { open, save } = await studio({ "a.prax": lesson(brokenSetting) });
	const refused = await open();
	expect(refused.heading).toBe("Fix 1 error in this course");
	expect(texts(refused.document, "main > p")[0]).toBe(
		"You can’t export the course until you fix it.",
	);
	const course = refused.document.querySelectorAll("a")[1].href;
	expect((await open(course)).text).toContain("Opening.");
	await save("a.prax", lesson(`${brokenSetting}\n\n::: nosuch Title\nWords\n:::`));
	expect((await open()).heading).toBe("Fix 2 errors in this course");
	expect((await open(course)).text).toContain("Opening.");
	await save("a.prax", lesson("Text"));
	const repaired = await open();
	expect(repaired.response.url).toContain("/canvas/preview/");
	expect(repaired.text).toContain("Opening.");
});

it("leaves out the link to a course that cannot be built, and shows no answer", async () => {
	const { open } = await studio({ "a.prax": lesson(practice) });
	const { response, document, text } = await open();
	expect(response.status).toBe(200);
	expect(texts(document, "li")).toEqual([
		"Line 8 A private choice must be optional, unscored, outside assessment groups and without a gate.",
	]);
	expect(links(document)).toEqual([["Check again", "/"]]);
	expect(texts(document, "main > p")).toHaveLength(1);
	expect(text).not.toContain("Secret");
	const program = await open(undefined, { Accept: "*/*" });
	expect(program.response.status).toBe(422);
	expect(JSON.parse(program.text).error.code).toBe("practice_refused");
});

it("gives both of two tabs opened at once the same errors", async () => {
	const { open } = await studio({ "a.prax": lesson(brokenSetting) });
	const tabs = await Promise.all([open(), open()]);
	expect(tabs.map(({ heading }) => heading)).toEqual([
		"Fix 1 error in this course",
		"Fix 1 error in this course",
	]);
});

it("starts again when the tab that began the build has gone", async () => {
	const { origin, open } = await studio({ "a.prax": lesson(brokenSetting) });
	const launch = await fetch(`${origin}/launch?canvas=read`, { redirect: "manual" });
	const abandoned = new AbortController();
	const first = fetch(new URL(launch.headers.get("location") ?? "", origin), {
		signal: abandoned.signal,
	}).catch(() => undefined);
	setTimeout(() => abandoned.abort(), 30);
	await new Promise((resolve) => setTimeout(resolve, 10));
	const second = await open();
	await first;
	expect(second.heading).toBe("Fix 1 error in this course");
});

it("lists every error that only the build finds", async () => {
	const { open, save } = await studio({ "a.prax": lesson("Text") }, "en\nmoduleDeck: true");
	await save(
		"a.prax",
		lesson('::: note Extra {visible="done is true"}\nWords\n:::', "variables:\n  done: false\n"),
	);
	const { response, document } = await open();
	expect(response.status).toBe(200);
	expect(texts(document, "li")).toEqual([
		'Line 1 Guided slides can’t use variables. Remove "done" from the lesson’s variables, or remove moduleDeck from course.yaml to publish the course as pages.',
		'Line 10 Guided slides can’t use rules, conditions or buttons with an action other than a link. Remove them from the page "Welcome", or remove moduleDeck from course.yaml to publish the course as pages.',
	]);
	expect(links(document)).toEqual([["Check again", "/"]]);
});

it("lists a glossary term that no listed lesson defines", async () => {
	const { open, save } = await studio({
		"a.prax": lesson("Wear [PPE]{}."),
		"b.prax": lesson("Text"),
	});
	await save("draft.prax", lesson("[PPE]{Protective gear}."));
	const { response, document } = await open();
	expect(response.status).toBe(200);
	expect(texts(document, "li")).toEqual([
		expect.stringMatching(/^Line 8 No lesson in this course defines "PPE"\./),
	]);
	expect(links(document)).toEqual([["Check again", "/"]]);
	await save("b.prax", lesson("[PPE]{Protective gear}."));
	expect((await open()).text).toContain("Opening.");
});

it("shows lesson text in a message as text", async () => {
	const { open } = await studio({
		"a.prax": lesson(
			"::: <script> Title\nWords\n:::\n\nA [<img src=x>]{one} and a [<img src=x>]{two}.",
		),
	});
	const { document, text } = await open();
	expect(document.querySelectorAll("script, img")).toHaveLength(0);
	expect(text).not.toContain("<script");
	const [block, term] = texts(document, "li");
	expect(block).toContain('There is no "<script>" block.');
	expect(term).toContain('"<img src=x>" already has a different definition');
});
