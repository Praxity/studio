import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { readLesson, readSelfCheckContent } from "@praxity/grammar";
import AdmZip from "adm-zip";
import { compileCourse, deployCourse, selfCheckContentInput } from "../../src/build";

const paragraphs = Array.from(
	{ length: 40 },
	(_, index) =>
		`Step ${index + 1}: check the room booking, confirm the agenda and send the documents the group needs before the meeting starts.`,
).join("\n\n");

let folder: string, base: string, server: Server;

test.beforeAll(async () => {
	folder = await mkdtemp(join(tmpdir(), "page-progress-"));
	const read = readLesson(`# Reading
${paragraphs}

::: choice Which step comes first? {scored points=10 attempts=2}
( ) Send the documents
(x) Book the room
:::

${paragraphs}

# Short page

One short paragraph.

# Practice
::: self-check Explain the agenda. {name=first required private=false}
model: The agenda lists the topics in order.
:: Order
missed: Put the topics in order.
:::
::: rating Rate the meeting. {name=rating}
1. Low
2. High
:::
`);
	if (read.hasErrors) throw new Error(JSON.stringify(read.errors));
	const rating = read.blocks.find((block) => block.type === "rating");
	if (!rating) throw new Error("Missing rating");
	read.pages[2].blocks.push(
		{
			id: "revealed",
			type: "text",
			visible: false,
			data: { content: "<p>Thanks for rating.</p>" },
		},
		{
			id: "reveal-rule",
			type: "logic",
			data: {
				conditions: {
					operator: "and",
					rules: [
						{ source: `block:${rating.id}`, field: "ratingScore", comparison: "gte", value: 2 },
					],
				},
				actions: [{ type: "show", target: "revealed" }],
			},
		},
	);
	for (const [id, target, navigationStyle, navToggles] of [
		["page-progress", folder, "steps", undefined],
		[
			"page-progress-pill",
			join(folder, "pill"),
			"sidebar",
			{ navBottomArrows: true, navPrevNext: false },
		],
	] as const) {
		const artifact = await compileCourse({
			id,
			title: "Meeting preparation",
			sourceLocale: "en",
			navigationStyle,
			...(navToggles ? { navToggles } : {}),
			content: read.pages,
			selfCheckContents: read.blocks
				.filter((block) => block.type === "selfCheck")
				.map((block) => selfCheckContentInput(block.id, readSelfCheckContent(read, block.id))),
		});
		try {
			new AdmZip((await deployCourse(artifact, { format: "html" })).zip).extractAllTo(target);
		} finally {
			await artifact.dispose();
		}
	}
	server = createServer(async (request, response) => {
		try {
			const path = new URL(request.url ?? "/", "http://localhost").pathname.slice(1);
			response.setHeader(
				"Content-Type",
				path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : "text/html",
			);
			response.end(await readFile(join(folder, path)));
		} catch {
			response.writeHead(404).end();
		}
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	base = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
});

test.afterAll(async () => {
	await new Promise<void>((resolve) => server.close(() => resolve()));
	await rm(folder, { recursive: true });
});

type ProgressRecord = { seconds: number; end: boolean; done: boolean };

async function record(page: Page, slug: string): Promise<ProgressRecord | undefined> {
	return page.evaluate(
		(pageId) => {
			const key = Object.keys(localStorage).find((name) => name.startsWith("praxity-progress:"));
			return key ? JSON.parse(localStorage.getItem(key) ?? "{}")[pageId] : undefined;
		},
		await pageId(page, slug),
	);
}

async function currentRecord(page: Page): Promise<ProgressRecord | undefined> {
	return page.evaluate(() => {
		const pageId = JSON.parse(
			document.getElementById("praxity-config")?.textContent ?? "{}",
		).pageId;
		const key = Object.keys(localStorage).find((name) => name.startsWith("praxity-progress:"));
		return key ? JSON.parse(localStorage.getItem(key) ?? "{}")[pageId] : undefined;
	});
}

async function pageId(page: Page, slug: string): Promise<string> {
	return page.evaluate(
		(target) =>
			document.querySelector<HTMLElement>(`a[data-page-slug="${target}"]`)?.dataset.pageId ?? "",
		slug,
	);
}

async function open(page: Page, slug: string, query = "") {
	await page.goto(`${base}${slug}.html${query}`);
	await page.waitForFunction(() => document.documentElement.dataset.praxityIslandsReady === "true");
}

async function requiredSeconds(page: Page): Promise<number> {
	return page.evaluate(
		() =>
			JSON.parse(document.getElementById("praxity-config")?.textContent ?? "{}").pageProgress
				.requiredSeconds,
	);
}

test("a wrong answer, the end of the page and the required time make the page done", async ({
	page,
}) => {
	await page.clock.install();
	await open(page, "reading");
	const required = await requiredSeconds(page);
	expect(required).toBeGreaterThan(20);
	const question = page.locator('[data-island="assessment"]');
	await expect(question).toHaveAttribute("data-hydrated", "");
	await question.getByRole("radio", { name: "Send the documents" }).check();
	await question.getByRole("button", { name: /^(Check|Submit)$/ }).click();
	await page.clock.runFor(2_000);
	expect(await record(page, "reading")).toMatchObject({ end: false, done: false });

	await page.locator("[data-page-progress-end]").evaluate((sentinel) => {
		const bar = document.getElementById("praxity-page-nav")?.getBoundingClientRect().height ?? 0;
		window.scrollBy(0, sentinel.getBoundingClientRect().top - innerHeight + bar / 2);
	});
	await page.waitForTimeout(500);
	await page.clock.runFor(2_000);
	expect(await record(page, "reading")).toMatchObject({ end: false });

	await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
	await expect.poll(async () => (await record(page, "reading"))?.end).toBe(true);
	await page.clock.runFor((required - 6) * 1000);
	expect(await record(page, "reading")).toMatchObject({ end: true, done: false });
	await page.clock.runFor(4_000);
	await page.reload();
	await page.waitForFunction(() => document.documentElement.dataset.praxityIslandsReady === "true");
	expect(await record(page, "reading")).toMatchObject({ end: true, done: true });
	expect((await record(page, "reading"))?.seconds).toBeGreaterThanOrEqual(required);
});

test("a short page reaches its end at once and hidden time does not count", async ({ page }) => {
	await page.clock.install();
	await open(page, "short-page");
	await expect.poll(async () => (await record(page, "short-page"))?.end).toBe(true);
	await page.evaluate(() => {
		Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
		document.dispatchEvent(new Event("visibilitychange"));
	});
	await page.clock.runFor(60_000);
	expect(await record(page, "short-page")).toMatchObject({ done: false });
	expect((await record(page, "short-page"))?.seconds).toBeLessThanOrEqual(1);
	await page.evaluate(() => {
		Object.defineProperty(document, "visibilityState", {
			configurable: true,
			get: () => "visible",
		});
		document.dispatchEvent(new Event("visibilitychange"));
	});
	await page.clock.runFor(((await requiredSeconds(page)) + 2) * 1000);
	expect(await record(page, "short-page")).toMatchObject({ end: true, done: true });
});

test("an embedded Steps page hides its bar and still reaches its end", async ({ page }) => {
	await page.setViewportSize({ width: 1024, height: 800 });
	await page.clock.install();
	await open(page, "short-page", "?embed=1");
	expect(
		await page.locator("#praxity-page-nav").evaluate((bar) => ({
			height: bar.getBoundingClientRect().height,
			position: getComputedStyle(bar).position,
		})),
	).toEqual({ height: 0, position: "sticky" });
	await page.clock.runFor(2_000);
	await expect.poll(async () => (await currentRecord(page))?.end).toBe(true);
});

test("a long sidebar page under the floating bottom pill reaches its end when scrolled to the bottom", async ({
	page,
}) => {
	await page.clock.install();
	await open(page, "pill/reading");
	const pill = page.locator("#praxity-page-nav");
	await expect(pill).toHaveClass(/praxity-slide-nav/);
	expect(await pill.evaluate((bar) => getComputedStyle(bar).position)).toBe("fixed");
	await page.clock.runFor(2_000);
	expect(await currentRecord(page)).toMatchObject({ end: false });
	await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
	const gap = await page.evaluate(
		() =>
			(document.getElementById("praxity-page-nav")?.getBoundingClientRect().top ?? 0) -
			(document.querySelector("[data-page-progress-end]")?.getBoundingClientRect().top ?? 0),
	);
	test
		.info()
		.annotations.push({ type: "pill top minus end at full scroll", description: `${gap}` });
	console.log(`pill top minus end at full scroll: ${gap}`);
	await page.clock.runFor(2_000);
	await expect.poll(async () => (await currentRecord(page))?.end).toBe(true);
});

test("a page opened from disk with a required Self-check and a logic rule still settles", async ({
	page,
	browserName,
}) => {
	await page.clock.setFixedTime(new Date("2026-01-01T00:00:00Z"));
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	const progressRequests: string[] = [];
	page.on("request", (request) => {
		if (request.url().includes("island-page-progress")) progressRequests.push(request.url());
	});
	await page.goto(pathToFileURL(join(folder, "practice.html")).href);
	await page.waitForFunction(
		() =>
			document.documentElement.dataset.praxityIslandsReady === "true" &&
			window.__praxitySelfCheckDocument?.consumers.settled() &&
			window.__praxitySelfCheckSession?.session.startup() === "ready",
	);
	await page.locator("label.praxity-rating-option", { hasText: "High" }).click();
	await expect(page.getByText("Thanks for rating.")).toBeVisible();
	await expectVisited(page);
	expect(progressRequests.length).toBeLessThanOrEqual(1);
	expect(errors).toEqual([]);
	const current = page.locator('#course-nav-sidebar a[aria-current="page"]');
	if (browserName === "firefox") {
		await expect(current).toHaveAttribute("data-progress", "started");
		await expect(current).toHaveAccessibleName(/^Practice ?, In progress$/);
	}
	if (browserName === "chromium") await expect(current).not.toHaveAttribute("data-progress");
});

test("a stalled progress download does not hold Self-check or the page visit", async ({ page }) => {
	await page.route("**/island-page-progress*.js", () => {});
	await page.goto(`${base}practice.html`, { waitUntil: "domcontentloaded" });
	await page.waitForFunction(
		() =>
			document.documentElement.dataset.praxityIslandsReady === "true" &&
			window.__praxitySelfCheckDocument?.consumers.settled() &&
			window.__praxitySelfCheckSession?.session.startup() === "ready",
	);
	await expectVisited(page);
	await page.locator("label.praxity-rating-option", { hasText: "High" }).click();
	await expect(page.getByText("Thanks for rating.")).toBeVisible();
});

async function expectVisited(page: Page) {
	await page.waitForFunction(() => {
		const id = JSON.parse(document.getElementById("praxity-config")?.textContent ?? "{}").pageId;
		const runtime = (window as unknown as { __praxityRuntime?: { getVisitedPages(): string[] } })
			.__praxityRuntime;
		return typeof id === "string" && runtime?.getVisitedPages().includes(id) === true;
	});
}
