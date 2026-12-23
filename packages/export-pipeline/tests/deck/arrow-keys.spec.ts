import { createServer, type Server } from "node:http";
import { expect, type Page } from "@playwright/test";
import { readLesson } from "@praxity/grammar";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import AdmZip from "adm-zip";
import { compileCourse, deployCourse } from "../../src/build";
import { serveFixtureBytes } from "../fixtures/http-bytes";
import { test } from "../muted-test";

const source = `---
title: Arrow keys
lang: en
---

# Cards

::: cards Practice {layout=slides}
:: Recall
What helps a new colleague?

::: back
A clear first task.
:::

:: Question
::: choice Which response helps? {required=false shuffle=false}
( ) Wait
(x) Ask
( ) Leave
:::

:: Last
The last card.
:::

# Wide content

| Region | First quarter | Second quarter | Third quarter | Fourth quarter | Total |
| --- | --- | --- | --- | --- | --- |
| North | 1 | 2 | 3 | 4 | 10 |

\`\`\`js
const message = "This line is long enough to need sideways scrolling at a phone width of 390 pixels.";
\`\`\`

$$
a + b + c + d + e + f + g + h + i + j + k + l + m + n + o + p + q + r + s + t + u + v + w + x + y + z = 1
$$

# End

The end.

# Code in a card

::: cards
:: First step

\`\`\`js
const message = "This line is long enough to need sideways scrolling at a phone width of 390 pixels.";
\`\`\`

:: Second step

Read the result.
:::

# Last

The last slide.
`;

let server: Server;
let base: string;
let entry: string;
const files = new Map<string, Buffer>();

test.beforeAll(async () => {
	const pages = splitBlocksIntoPages(readLesson(source).blocks, "Arrow keys");
	for (const [index, page] of pages.entries()) {
		page.id = `slide-${index + 1}`;
		page.lessonId = "lesson";
		page.lessonTitle = "Arrow keys";
		page.isFirstPageOfLesson = index === 0;
	}
	const artifact = await compileCourse(
		{
			id: "arrow-keys",
			title: "Arrow keys",
			sourceLocale: "en",
			content: pages,
			navigationStyle: "slides",
			moduleDeck: {},
		},
		{ mode: "source" },
	);
	try {
		const output = await deployCourse(artifact, { format: "html" });
		if (!("zip" in output)) throw new Error("Expected HTML package");
		for (const file of new AdmZip(output.zip).getEntries())
			if (!file.isDirectory) files.set(`/${file.entryName}`, file.getData());
		entry = `/${artifact.manifest.pages[0].slug}.html`;
	} finally {
		await artifact.dispose();
	}
	const types: Record<string, string> = {
		html: "text/html",
		js: "text/javascript",
		css: "text/css",
	};
	server = createServer((request, response) => {
		const path = new URL(request.url ?? "/", "http://localhost").pathname;
		const bytes = files.get(path);
		if (!bytes) {
			response.writeHead(404).end();
			return;
		}
		response.setHeader(
			"Content-Type",
			types[path.split(".").at(-1) ?? ""] ?? "application/octet-stream",
		);
		serveFixtureBytes(request, response, bytes);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	if (!address || typeof address === "string") throw new Error("Missing fixture port");
	base = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
	if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function open(page: Page, slide: number) {
	await page.goto(`${base}${entry}#slide-${slide}`);
	await expect(page.locator(".praxity-deck")).toHaveAttribute("data-ready", "true");
	await expect(page.locator(`#slide-${slide}`)).toBeVisible();
}

test("arrow keys inside a slides card answer the question and keep the learner on the card", async ({
	page,
}) => {
	await open(page, 1);
	const root = page.locator("#slide-1 [data-card-root]");
	await expect(root).toHaveAttribute("data-card-enhanced", "true");
	const counter = root.locator("[data-card-counter]");
	const flip = root.locator('[data-active="true"] [data-card-flip]');
	await flip.focus();
	await page.keyboard.press("Enter");
	await expect(flip).toHaveAttribute("aria-expanded", "true");
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("ArrowRight");
	await expect(flip).toBeFocused();
	await expect(counter).toHaveText("1 / 3");
	await expect(page.locator("#slide-1")).toBeVisible();

	await root.focus();
	await page.keyboard.press("ArrowRight");
	await expect(counter).toHaveText("2 / 3");
	const options = root.locator('[data-active="true"] input[type="radio"]');
	await expect(options.first()).toBeEnabled();
	await options.first().focus();
	await page.keyboard.press("ArrowDown");
	await expect(options.nth(1)).toBeFocused();
	await expect(options.nth(1)).toBeChecked();
	await page.keyboard.press("ArrowRight");
	await expect(options.nth(2)).toBeFocused();
	await expect(options.nth(2)).toBeChecked();
	await expect(counter).toHaveText("2 / 3");

	await root.locator("[data-card-next]").focus();
	await page.keyboard.press("ArrowRight");
	await expect(counter).toHaveText("3 / 3");
	await expect(root.locator("[data-card-previous]")).toBeFocused();
	await page.keyboard.press("ArrowLeft");
	await expect(counter).toHaveText("2 / 3");
	await expect(page.locator("#slide-1")).toBeVisible();
});

test("arrow keys scroll a focused table, code block or equation and leave the slide in place", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.emulateMedia({ reducedMotion: "reduce" });
	await open(page, 2);
	const slide = page.locator("#slide-2");
	const scrollers = [
		slide.locator(".praxity-table-scroll-region"),
		slide.locator(".praxity-code-pre"),
	];
	for (const scroller of scrollers) {
		await scroller.focus();
		await expect(scroller).toBeFocused();
		await page.keyboard.press("ArrowRight", { delay: 150 });
		await expect.poll(() => scroller.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
		await expect(slide).toBeVisible();
		await page.keyboard.press("ArrowLeft", { delay: 150 });
		await expect.poll(() => scroller.evaluate((node) => node.scrollLeft)).toBe(0);
		await expect(slide).toBeVisible();
	}
	const equation = slide.locator(".praxity-math-block");
	await page.keyboard.press("Tab");
	await expect(equation).toBeFocused();
	await page.keyboard.press("ArrowRight", { delay: 150 });
	await expect.poll(() => equation.evaluate((node) => node.scrollLeft)).toBeGreaterThan(0);
	await expect(slide).toBeVisible();
	await page.locator("#main-content").focus();
	await page.keyboard.press("ArrowRight");
	await expect(page.locator("#slide-3")).toBeVisible();
});

test("code in a card scrolls with the arrow keys and keeps the learner on the slide", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await open(page, 4);
	const code = page.locator("#slide-4 .praxity-code-pre");
	expect(await code.evaluate((element) => element.clientWidth)).toBeLessThan(390);
	await code.focus();
	await page.keyboard.press("ArrowRight");
	await expect.poll(() => code.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
	await page.keyboard.press("ArrowLeft");
	await expect(page.locator("#slide-4")).toBeVisible();
	await expect(code).toBeFocused();
	await expect(page.locator("#deck-previous")).toHaveAccessibleName("Previous: End");
	await expect(page.locator("#deck-next")).toHaveAccessibleName("Next: Last");
});
