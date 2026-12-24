import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { choiceInteractionReport } from "@praxity/shared-blocks/assessment-choice";
import { optionReport } from "@praxity/shared-blocks/assessment-content";
import { assessmentAnswerText } from "@praxity/shared-blocks/assessment-response";
import { categorizeItems } from "@praxity/shared-blocks/assessment-saved-state";
import { getStrings } from "@praxity/shared-blocks/i18n/strings";
import type { AssessmentBlockData } from "@praxity/shared-blocks/types";
import AdmZip from "adm-zip";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildCourseExportInput } from "../../../apps/cli/src/main/export/build-export-input-from-project";
import { persistFixtureIdentity } from "../../../apps/cli/src/test-utils/identity-fixture";
import { buildCoursePdfSource } from "../../format-renderers/src/pipelines/course-pdf";
import { buildScormPackage, compileDocument, createCourseContext } from "../src/build";

const exportAssetsDir = fileURLToPath(
	new URL("../../../apps/cli/resources/export-assets/", import.meta.url),
);
const CUE = "cue-word";
const DEFINITION = /Protective|Face shield|cue-word/;
const practice = `# Practice [PPE]{} [mask]{Face shield}

Text.

::: choice Which [PPE]{} [mask]{Face shield}? {deckGate=attempt}
(x) Option [PPE]{}
( ) None
:::

::: group Journal [PPE]{} [mask]{Face shield} {mode=all requireAll}
::: free-response Why [PPE]{} [mask]{Face shield}? {download=both}
Think of [PPE]{} [mask]{Face shield}.
:::
::: free-response When [PPE]{} [mask]{Face shield}? {download=both}
:::
:::

# Second [PPE]{} [mask]{Face shield}

::: rating Rate [PPE]{} [mask]{Face shield}
1. Low
2. High
:::

::: table {chart=bar}
title: Chart [PPE]{} [mask]{Face shield}
| Month | Use |
| --- | --- |
| May | 3 |
| June | 4 |
:::

::: group Pick [PPE]{} [mask]{Face shield} {mode=oneOf}
::: choice First [PPE]{} [mask]{Face shield}?
(x) Yes
( ) No
:::
::: choice Other [PPE]{} [mask]{Face shield}?
(x) Yes
( ) No
:::
:::

::: sequence
:: Step [PPE]{} [mask]{Face shield}
Text.
:: Last
Text.
:::

::: audio /assets/a.mp3
title: Audio [PPE]{} [mask]{Face shield}
:::

::: embed https://example.com/embed
title: Embed [PPE]{}
:::

# Third
nav: Menu [PPE]{}

Text.
`;

let root: string;
let closePage = () => {};
beforeEach(async () => {
	root = await mkdtemp(path.join(os.tmpdir(), "praxity-glossary-names-"));
});
afterEach(async () => {
	closePage();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	await rm(root, { recursive: true, force: true });
});

async function courseInput(moduleDeck: boolean, preparePdf = false, lesson = practice) {
	await writeFile(
		path.join(root, "course.yaml"),
		`title: Course\nmoduleDeck: ${moduleDeck}\nlessons: [practice.prax, typed.prax, rules.prax]\n`,
	);
	await mkdir(path.join(root, "assets"), { recursive: true });
	await writeFile(path.join(root, "assets/a.mp3"), "Synthetic audio");
	await writeFile(path.join(root, "practice.prax"), lesson);
	await writeFile(path.join(root, "typed.prax"), lesson.replaceAll("[PPE]{} [mask]", "[mask]"));
	await writeFile(path.join(root, "rules.prax"), "# Rules\n\nWear [PPE]{Protective gear}.\n");
	await persistFixtureIdentity(root);
	return buildCourseExportInput({
		projectDir: root,
		scope: "course",
		completionThreshold: 0,
		inheritWorkspaceSettings: false,
		viewerVersionPath: path.join(root, "viewer-version.json"),
		...(preparePdf ? { preparePdf, loadAssets: false } : {}),
	});
}

const withoutNarration = (key: string, value: unknown) =>
	key === "script" || key === "itemTitle" ? undefined : value;

function leaks(document: Document): string[] {
	const page = document.documentElement.cloneNode(true) as HTMLElement;
	const config = JSON.parse(page.querySelector("#praxity-config")?.textContent ?? "{}");
	for (const extra of page.querySelectorAll(
		"script, style, .inline-tooltip-fallback, .praxity-definition-cue",
	))
		extra.remove();
	for (const element of page.querySelectorAll("*"))
		for (const name of ["data-tooltip-content", "data-block-json", "data-assessment-report-title"])
			element.removeAttribute(name);
	const { strings: _strings, blocks: _blocks, ...names } = config;
	return (
		(page.outerHTML + JSON.stringify(names, withoutNarration)).match(
			/.{0,120}(Protective|Face shield|cue-word).{0,20}/g,
		) ?? []
	);
}

async function compiled(moduleDeck: boolean) {
	const context = await createCourseContext(await courseInput(moduleDeck));
	return context.documents
		.filter(({ slug }) => slug !== "glossary")
		.map(({ slug }) => compileDocument(context, slug).html);
}

it.each([true, false])("names no definition in compiled pages (slides: %s)", async (slides) => {
	const pages = await compiled(slides);
	expect(pages.join().split("inline-tooltip-fallback").length).toBeGreaterThan(5);
	for (const html of pages) {
		const { document } = new JSDOM(html).window;
		expect(leaks(document)).toEqual([]);
		for (const name of [
			document.title,
			...[...document.querySelectorAll("nav, [aria-label], [alt]")].flatMap((element) => [
				element.getAttribute("aria-label") ?? "",
				element.getAttribute("alt") ?? "",
				element.matches("nav") ? (element.textContent ?? "") : "",
			]),
		])
			expect(name).not.toContain("[PPE");
	}
});

it("names no definition in what the page scripts say, send and save", async () => {
	const [html] = await compiled(true);
	const { window } = new JSDOM(html, { url: "https://course.example/", pretendToBeVisual: true });
	const { document } = window;
	closePage = () => window.close();
	for (const key of Object.getOwnPropertyNames(window))
		if (!(key in globalThis) || /Event|^(Abort\w+|document|navigator|location)$/.test(key))
			vi.stubGlobal(key, (window as unknown as Record<string, unknown>)[key]);
	vi.stubGlobal("window", window);
	const configElement = document.getElementById("praxity-config") as HTMLElement;
	const config = JSON.parse(configElement.textContent ?? "");
	config.strings.definitionAvailable = CUE;
	configElement.textContent = JSON.stringify(config);
	Object.assign(window, {
		matchMedia: () => Object.assign(new window.EventTarget(), { matches: false }),
		__PRAXITY_STRINGS__: config.strings,
		__praxityResume: { pageId: config.deckPages[0].id },
		__praxityTracker: { trackPageVisit: vi.fn() },
		__praxityRuntime: {
			getSuspendData: () => "{}",
			getVisitedPages: () => [],
			getInteractions: () => [],
			getBookmark: () => "",
			setSuspendData: vi.fn(),
			commit: () => true,
		},
	});
	vi.stubGlobal("matchMedia", window.matchMedia);
	vi.stubGlobal("getComputedStyle", window.getComputedStyle.bind(window));
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	window.HTMLElement.prototype.scrollIntoView = vi.fn();
	for (const island of document.querySelectorAll('[data-island="assessment"]'))
		island.setAttribute("data-hydrated", "true");

	await import("../template/src/islands/island-tooltip");
	await import("../template/src/islands/island-assessment-group");
	await import("../template/src/islands/island-rating");
	await import("../template/src/islands/island-deck");
	expect(document.querySelectorAll(".praxity-definition-cue").length).toBeGreaterThan(5);
	expect(document.querySelector(".praxity-resume-prefix")).not.toBeNull();

	document.getElementById("deck-next")?.click();
	expect(document.querySelector(".deck-gate-notice")?.textContent).toBe(
		"Go to required activity: Which PPE mask?",
	);

	for (const submit of document.querySelectorAll<HTMLElement>(".praxity-ag-submit-btn"))
		submit.click();
	expect(
		[...document.querySelectorAll(".praxity-ag-radio-row")].map((row) => row.textContent),
	).toEqual(["First PPE mask?", "Other PPE mask?"]);

	const saved: Blob[] = [];
	const files: string[] = [];
	vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
		saved.push(blob as Blob);
		return "blob:saved";
	});
	vi.spyOn(window.HTMLAnchorElement.prototype, "click").mockImplementation(function (
		this: HTMLAnchorElement,
	) {
		files.push(this.download);
	});
	for (const field of document.querySelectorAll("textarea")) {
		field.value = "Answer";
		field.dispatchEvent(new window.Event("input", { bubbles: true }));
	}
	for (const button of document.querySelectorAll<HTMLButtonElement>(
		"[data-assessment-group-download] button",
	))
		button.click();
	await vi.waitFor(() => expect(files).toEqual(["journal-ppe-mask.txt", "journal-ppe-mask.docx"]));
	expect(await saved[0].text()).toContain("Why PPE mask?\n\nAnswer\n\nWhen PPE mask?");
	const word = new AdmZip(Buffer.from(await saved[1].arrayBuffer())).readAsText(
		"word/document.xml",
	);
	expect(word).toContain("Why PPE mask?");
	expect(word).not.toMatch(DEFINITION);

	const sent: unknown[] = [];
	document.addEventListener("praxity:assessment-response", (event) =>
		sent.push((event as CustomEvent).detail),
	);
	document
		.querySelector<HTMLInputElement>('[data-block-type="rating"] input[type="radio"]')
		?.click();
	document.dispatchEvent(new window.Event("pointerdown"));
	expect(sent).toEqual([expect.objectContaining({ questionText: "Rate PPE mask (1–2)" })]);
	expect(leaks(document)).toEqual([]);
});

it.each(["scorm12", "scorm2004", "xapi"] as const)("names no definition in %s", async (format) => {
	const input = await courseInput(true);
	const { zip } = await buildScormPackage(input, {
		mode: "desktop",
		format,
		prebuiltAssetsDir: exportAssetsDir,
		projectDir: root,
	});
	const files = new AdmZip(zip);
	const manifest = files.readAsText(format === "xapi" ? "tincan.xml" : "imsmanifest.xml");
	expect(manifest).toContain("Course");
	expect(manifest).not.toMatch(DEFINITION);
	const { normalizedCourse } = await createCourseContext(input);
	const [choice] = normalizedCourse.content
		.flatMap(({ blocks }) => blocks)
		.filter(({ type }) => type === "assessment")
		.map(({ data }) => data as unknown as AssessmentBlockData);
	if (choice.response.type !== "choice") throw new Error("Expected a choice");
	const report = choiceInteractionReport(
		choice.response.options.map((option) => ({ id: option.id, ...optionReport(option) })),
		new Set(),
		"en",
	);
	expect(JSON.stringify(report)).toContain("Option PPE");
	expect(JSON.stringify(report)).not.toMatch(DEFINITION);
});

it("names no definition in the answers an LMS receives", async () => {
	const terms = "[PPE]{} [mask]{Face shield}s";
	const input = await courseInput(
		false,
		false,
		`# Questions

::: match Match
- Hat ${terms} -> Uses ${terms}
- Tools -> Hands
:::

::: order Order
1. Wear ${terms}
2. Start
:::

::: categorize Sort
:: Safe [PPE]{}
- Clean ${terms}
:: Unsafe
- Run
:::

::: matrix Rate
1. Low [PPE]{}
2. High
- Check ${terms}
:::

::: hotspot Find
![Room](https://example.org/room.png)
- Door [PPE]{} {x=50 y=50 correct}
:::
`,
	);
	const { normalizedCourse } = await createCourseContext(input);
	const answers = normalizedCourse.content[0].blocks
		.filter(({ type }) => type === "assessment")
		.map(({ data }) => {
			const { response } = data as unknown as AssessmentBlockData;
			const answer = () => {
				switch (response.type) {
					case "matching":
						return { [response.pairs[0].id]: response.pairs[0].correctMatch };
					case "sequence":
						return response.items.map(({ id }) => id);
					case "categorize":
						return {
							[categorizeItems(response.categories)[0].key]: response.categories[0].id,
						};
					case "matrix":
						return { [response.statements[0].id]: [response.scalePoints[0].value] };
					case "hotspot":
						return [response.hotspots[0].id];
					default:
						throw new Error(`Unexpected question: ${response.type}`);
				}
			};
			return assessmentAnswerText(response, answer(), getStrings("en"));
		});
	expect(answers).toEqual([
		"Hat PPE masks: Uses PPE masks",
		"1. Wear PPE masks | 2. Start",
		"Clean PPE masks: Safe PPE",
		"Check PPE masks: Low PPE",
		"Door PPE",
	]);
});

it("names no definition in PDF bookmarks, contents and chart descriptions", async () => {
	const { preparedLessons, locale } = await courseInput(false, true);
	const { typstSource } = buildCoursePdfSource({
		title: "Course",
		locale,
		lessons: preparedLessons ?? [],
	});
	const printed =
		/#context\[(?:#footnote\[(?:Protective gear|Face shield)\]| \((?:Protective gear|Face shield)\))\]/g;
	expect(typstSource.match(printed)?.length).toBeGreaterThan(5);
	expect(typstSource.replace(printed, "")).not.toMatch(/Protective|Face shield|\[PPE/);
	expect(typstSource).toContain('alt: "bar chart: Chart PPE mask"');
	expect(typstSource).toContain('alt: "bar chart: Chart mask"');
	expect(typstSource).toContain("Menu PPE");
});
