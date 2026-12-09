import os from "node:os";
import path from "node:path";
import fs from "fs-extra";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it } from "vitest";
import { readLesson } from "../../../grammar/src/read-lesson";
import { type CourseConfig, DEPLOYMENT_HEAD_MARKER } from "../html-gen";
import { generateHtmlPages } from "../html-pages";

const islandAssets = {
	loaderFilename: "island-loader.js",
	islandFilenames: {
		nav: "island-nav.js",
		assessment: "island-assessment.js",
		accordion: "island-accordion.js",
		tabs: "island-tabs.js",
		labeledGraphic: "island-labeled-graphic.js",
	},
	privacy: { bootstrap: "privacy-bootstrap.js", support: "privacy-support.js" },
	privateChoice: "private-choice.js",
};

let sequence = 0;
const id = () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;

function lesson(lessonId: string, lessonTitle: string, source: string): CourseConfig["pages"] {
	const read = readLesson(source, { ids: id });
	expect(read.hasErrors).toBe(false);
	return read.pages.map((page, index) => ({
		...page,
		lessonId,
		lessonTitle,
		isFirstPageOfLesson: index === 0,
	}));
}

function stepsCourse(sourceLocale = "en", pageLocale?: string): CourseConfig {
	const pages = [
		...lesson(
			"lesson-1",
			"Planning",
			"# Set a goal\n\nPick one goal.\n\n::: choice How far do you run now? {private}\n( ) Under 2 km\n( ) 2 km or more\n:::\n",
		),
		...lesson(
			"lesson-2",
			"Running",
			"# Warm up\n\nStretch first.\n\n::: choice Which comes first?\n(x) Stretching\n( ) Sprinting\n:::\n\n# Keep a pace\n\n::: free-response How did it go?\nWrite a few lines.\n:::\n\n::: accordion\n:: Tip\nBreathe evenly.\n:::\n\n# Cool down\n\nWalk for five minutes.\n",
		),
	];
	return {
		id: "course-1",
		title: "Running basics",
		sourceLocale,
		navigationStyle: "steps",
		totalPages: pages.length,
		pages: pages.map((page) =>
			pageLocale && page.lessonId === "lesson-2" ? { ...page, locale: pageLocale } : page,
		),
	};
}

function widgetsCourse(): CourseConfig {
	const pages = lesson(
		"lesson-1",
		"Gear",
		"# Pick gear\n\n::: tabs\n:: Shoes\nFirst panel words.\n:: Socks\nSecond panel words.\n:::\n\n::: match Match each risk to its gear\n- Fall risk -> Guardrail\n- Chemical splash -> Face shield\n:::\n\n::: fill-blank Check the exit {style=dropdown}\nBefore work begins, check that the exit is {*clear|blocked}.\n:::\n\n::: order Put the run in order\n1. Warm up\n2. Run\n3. Cool down\n:::\n",
	);
	const labeledGraphic = (id: string, reveal: string) => ({
		id,
		type: "labeledGraphic" as const,
		data: {
			imageSrc: "map.png",
			imageAlt: "Trail map",
			reveal,
			labels: [
				{ title: `${reveal} pin title`, body: `${reveal} pin body`, x: 20, y: 30 },
				{ title: `${reveal} second pin`, body: "", x: 60, y: 70 },
			],
		},
	});
	pages[0].blocks.push(labeledGraphic("lg-click", "click"), labeledGraphic("lg-seq", "sequential"));
	return {
		id: "course-2",
		title: "Gear basics",
		sourceLocale: "en",
		navigationStyle: "steps",
		totalPages: pages.length,
		pages,
	};
}

function visibleText(document: Document): string {
	const body = document.body.cloneNode(true) as HTMLElement;
	for (const element of body.querySelectorAll("[hidden], noscript, template, select"))
		element.remove();
	return body.textContent ?? "";
}

let directory: string;
beforeEach(async () => {
	directory = await fs.mkdtemp(path.join(os.tmpdir(), "lesson-page-"));
});
afterEach(async () => {
	await fs.remove(directory);
});

async function lessonDocument(config: CourseConfig, file: string) {
	await generateHtmlPages(config, directory, islandAssets);
	const html = await fs.readFile(path.join(directory, file), "utf8");
	return { html, document: new JSDOM(html, { url: "https://example.test/" }).window.document };
}

it("lists every page title of the lesson in order under the lesson heading", async () => {
	const { document } = await lessonDocument(stepsCourse(), "lesson_warm-up.html");
	expect([...document.querySelectorAll("h1")].map((heading) => heading.textContent)).toEqual([
		"Running: whole lesson",
		"Warm up",
		"Keep a pace",
		"Cool down",
	]);
	expect(document.title).toBe("Running: whole lesson");
	expect(document.body.textContent).toContain("Walk for five minutes.");
	expect(document.body.textContent).not.toContain("Pick one goal.");
});

it("loads no islands, scripts or deployment config, even when the course has a private question", async () => {
	const { html, document } = await lessonDocument(stepsCourse(), "lesson_warm-up.html");
	expect(await fs.readFile(path.join(directory, "set-a-goal.html"), "utf8")).toContain(
		"privacy-bootstrap.js",
	);
	expect(document.querySelector("[data-island]")).toBeNull();
	expect(document.querySelector("[data-block-json]")).toBeNull();
	expect(document.querySelectorAll("script")).toHaveLength(0);
	expect(html).not.toContain(DEPLOYMENT_HEAD_MARKER);
	expect(html).not.toContain("praxity-config");
});

it("shows questions and choices without any control that can answer them", async () => {
	const { document } = await lessonDocument(stepsCourse(), "lesson_warm-up.html");
	expect(document.body.textContent).toContain("Which comes first?");
	expect(document.body.textContent).toContain("Sprinting");
	expect(document.body.textContent).toContain("Breathe evenly.");
	const controls = [...document.querySelectorAll("input, textarea, select, button")];
	expect(controls.length).toBeGreaterThan(0);
	expect(controls.filter((control) => !control.matches(":disabled"))).toEqual([]);
	expect(document.querySelector("noscript")).toBeNull();
	expect(document.querySelector("fieldset.praxity-lesson-document")?.getAttribute("role")).toBe(
		"none",
	);
});

it("shows every tab panel, pin and choice as text without script", async () => {
	const { document } = await lessonDocument(widgetsCourse(), "lesson_pick-gear.html");
	expect(document.querySelectorAll("[role=tabpanel]")).toHaveLength(2);
	expect(document.querySelector("[role=tabpanel][hidden]")).toBeNull();
	const text = visibleText(document);
	for (const words of [
		"First panel words.",
		"Second panel words.",
		"click pin title",
		"click pin body",
		"click second pin",
		"sequential pin title",
		"sequential pin body",
		"sequential second pin",
		"blocked",
	])
		expect(text).toContain(words);
	expect(
		[...document.querySelectorAll(".praxity-lesson-choices li")].map((item) => item.textContent),
	).toEqual(["Face shield", "Guardrail"]);
	expect(text).toContain("Choices");
	expect(
		document.querySelector(".praxity-lesson-choices")?.closest(".praxity-block-assessment"),
	).not.toBeNull();
});

it("lists ordering items sorted, not in their correct order", async () => {
	const { document } = await lessonDocument(widgetsCourse(), "lesson_pick-gear.html");
	expect(
		[...document.querySelectorAll(".praxity-lesson-order li")].map((item) => item.textContent),
	).toEqual(["Cool down", "Run", "Warm up"]);
	expect(document.querySelector(".praxity-order-baseline")).toBeNull();
});

it.each([
	["fr", undefined],
	["en", "fr"],
])(
	"names the lesson document in French for course locale %s and page locale %s",
	async (sourceLocale, pageLocale) => {
		const { document } = await lessonDocument(
			stepsCourse(sourceLocale, pageLocale),
			"lesson_warm-up.html",
		);
		expect(document.querySelector("h1")?.textContent).toBe("Running\u00a0: leçon complète");
		expect(document.documentElement.lang).toBe("fr");
	},
);
