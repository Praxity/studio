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
	},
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

function stepsCourse(sourceLocale = "en"): CourseConfig {
	const pages = [
		...lesson("lesson-1", "Planning", "# Set a goal\n\nPick one goal.\n"),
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
		pages,
	};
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
	return { html, document: new JSDOM(html).window.document };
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

it("loads no islands, scripts or deployment config", async () => {
	const { html, document } = await lessonDocument(stepsCourse(), "lesson_warm-up.html");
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
});

it("names the lesson document in French", async () => {
	const { document } = await lessonDocument(stepsCourse("fr"), "lesson_warm-up.html");
	expect(document.querySelector("h1")?.textContent).toBe("Running : leçon complète");
	expect(document.documentElement.lang).toBe("fr");
});
