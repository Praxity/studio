import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { readLesson, readSelfCheckContent } from "@praxity/grammar";
import AdmZip from "adm-zip";
import { compileCourse, deployCourse, selfCheckContentInput } from "../../src/build";
import { runFixtureBuilds } from "./fixture-builds";

const copy = {
	en: "Part of this page didn't load. Your answers here may not be saved, and you may not be able to continue. Copy any text you want to keep, then reload the page.",
	fr: "Une partie de cette page ne s’est pas chargée. Vos réponses pourraient ne pas être enregistrées, et vous ne pourrez peut-être pas continuer. Copiez le texte que vous voulez garder, puis rechargez la page.",
} as const;
const activities = `::: choice Which is safest? {name=safest}
(x) Stop
( ) Go on
:::

::: rating Rate it
1. Low
2. High
:::

::: checklist
- [ ] First task
:::

::: signature Confirm
sublabel: Your signature
:::
`;
const gate = `
::: rule
if: block:safest.result isNot "correct"
then: disableCompletion because "Answer the first question correctly."
:::
`;
const reading = Array.from({ length: 30 }, (_, index) => `Paragraph ${index + 1}.`).join("\n\n");
const tabs = `::: tabs
:: Before you start
Turn the machine off.
:: After
Turn the machine on.
:::
`;
const question = (stem: string) => `::: choice ${stem}\n(x) Yes\n( ) No\n:::\n`;
const courses = {
	en: { source: `# Practice\n\n${activities}\n${reading}\n`, format: "html" },
	fr: { source: `# Pratique\n\n${activities}\n`, format: "html" },
	gate: {
		source: `# Practice\n\n${activities}${gate}\n# Second page\n\nThe end.\n`,
		format: "html",
	},
	scorm2004: { source: `# Practice\n\n${activities}\n`, format: "scorm2004" },
	runtime: {
		source: `# Practice\n\n${activities}${gate}\n# Second page\n\nThe end.\n`,
		format: "runtime",
	},
	deck: { source: `# Practice\n\n${activities}\n`, format: "html" },
	columns: { source: `# Practice {style=scenario}\n\n${activities}\n`, format: "html" },
	tabs: { source: `# Practice\n\n${tabs}`, format: "html" },
	tabsScore: {
		source:
			"---\nvariables:\n  score: 0\n---\n# Practice\n\nScore: {{score}}\n\n::: tabs\n:: First\nText.\n:: Second\n::: rating Rate it {name=sure}\n1. Low\n2. High\n:::\n:::\n\n::: rule\nif: block:sure.value is 2\nthen: add score + 1\n:::\n",
		format: "html",
	},
	tabsDeck: { source: `# Practice\n\n${tabs}`, format: "html" },
	tabsSelfCheck: {
		source: `# Practice\n\n${tabs}\n::: self-check Explain why.\nmodel: It is safer.\n:: Reason\nmissed: Give the reason.\n:::\n`,
		format: "scorm2004",
	},
	group: {
		source: `# Practice\n\n::: group Check {mode=oneOf}\n${question("One")}\n${question("Two")}\n${question("Three")}:::\n`,
		format: "html",
	},
} as const;
type Course = keyof typeof courses;
const kinds = ["assessment", "rating", "checklist", "signature"];

let directory: string, url: string, server: ReturnType<typeof createServer>;
const paths = {} as Record<Course, string>;

test.beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), "load-notice-"));
	const builds = Object.entries(courses).map(([name, { source, format }]) => async () => {
		const read = readLesson(source);
		expect(read.errors).toEqual([]);
		const artifact = await compileCourse({
			id: `load-notice-${name}`,
			title: "Practice",
			sourceLocale: name === "fr" ? "fr" : "en",
			content: read.pages.map((page) => ({
				...page,
				lessonId: "practice",
				lessonTitle: "Practice",
			})),
			selfCheckContents: read.blocks
				.filter((block) => block.type === "selfCheck")
				.map((block) => selfCheckContentInput(block.id, readSelfCheckContent(read, block.id))),
			...(["deck", "columns", "tabsDeck"].includes(name)
				? { navigationStyle: "slides" as const, moduleDeck: {} }
				: {}),
		});
		try {
			new AdmZip((await deployCourse(artifact, { format })).zip).extractAllTo(
				join(directory, name),
			);
			paths[name as Course] =
				`${name}/${format === "runtime" ? "site/" : ""}${artifact.manifest.pages[0].slug}.html`;
		} finally {
			await artifact.dispose();
		}
	});
	await runFixtureBuilds(builds);
	server = createServer(async (request, response) => {
		const { pathname } = new URL(request.url ?? "/", "http://localhost");
		if (pathname.startsWith("/api/")) {
			response.writeHead(204).end();
			return;
		}
		const file = resolve(directory, `.${pathname}`);
		if (!file.startsWith(directory + sep)) {
			response.writeHead(403).end();
			return;
		}
		try {
			const body = await readFile(file);
			response.setHeader(
				"Content-Type",
				file.endsWith(".js")
					? "text/javascript"
					: file.endsWith(".css")
						? "text/css"
						: "text/html; charset=utf-8",
			);
			response.end(
				file.endsWith(".html") && pathname.startsWith("/runtime/")
					? body
							.toString()
							.replace(
								"<head>",
								'<head><meta name="praxity-learner" content="invented-learner" data-signed-in-for="3600000">',
							)
					: body,
			);
		} catch {
			response.writeHead(404).end();
		}
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(async () => {
	if (server) await new Promise<void>((done) => server.close(() => done()));
	await rm(directory, { recursive: true, force: true });
});

const open = (page: Page, course: Course) =>
	page.goto(`${url}/${paths[course]}`, { waitUntil: "commit" });
const fail = (page: Page, script: string) =>
	page.route(`**/${script}-*.js`, (route) => route.abort("failed"));
const block = (page: Page, kind: string) => page.locator(`[data-island="${kind}"]`);
const above = (page: Page, kind: string) =>
	page.locator(`[data-load-notice]:has(+ [data-island="${kind}"])`);
const live = (page: Page) => page.locator("#praxity-live-region, #deck-announcement").first();

for (const lang of ["en", "fr"] as const)
	test(`${lang}: one failed script puts the notice above its activity, in the page's flow`, async ({
		page,
	}) => {
		await fail(page, "island-rating");
		await open(page, lang);
		await expect(above(page, "rating")).toHaveText(copy[lang]);
		await expect(page.locator("[data-load-notice]")).toHaveCount(1);
		await expect(live(page)).toHaveText(copy[lang]);
		expect(
			await page.evaluate(() => document.activeElement?.closest("[data-load-notice]")),
		).toBeNull();
		for (const [width, size] of [
			[1280, "100%"],
			[320, "100%"],
			[320, "200%"],
		] as const) {
			await page.setViewportSize({ width, height: 640 });
			await page.evaluate((size) => {
				document.documentElement.style.fontSize = size;
			}, size);
			const notice = await above(page, "rating").boundingBox();
			const previous = await block(page, "assessment").boundingBox();
			const next = await block(page, "rating").boundingBox();
			if (!notice || !previous || !next) throw new Error("Nothing to measure");
			expect(notice.y).toBeGreaterThanOrEqual(previous.y + previous.height);
			expect(notice.y + notice.height).toBeLessThanOrEqual(next.y);
			expect(notice.x).toBeGreaterThanOrEqual(0);
			expect(notice.x + notice.width).toBeLessThanOrEqual(width);
			if (process.env.NOTICE_SHOTS) {
				await above(page, "rating").scrollIntoViewIfNeeded();
				await page.screenshot({
					animations: "disabled",
					path: `${process.env.NOTICE_SHOTS}/${lang}-${width}-${size.replace("%", "")}.png`,
					fullPage: width === 1280,
				});
			}
		}
	});

for (const [course, script] of [
	["en", "host-standalone"],
	["en", "island-loader"],
	["scorm2004", "host-scorm2004"],
	["scorm2004", "scorm-support"],
	["runtime", "host-runtime"],
	["runtime", "island-loader"],
	["deck", "host-standalone"],
] as const)
	test(`${course}: every answer activity gets the notice when ${script} fails`, async ({
		page,
	}) => {
		await fail(page, script);
		await open(page, course);
		for (const kind of kinds) await expect(above(page, kind)).toHaveText(copy.en);
		await expect(live(page)).toHaveText(copy.en);
	});

for (const course of ["en", "gate", "scorm2004", "runtime", "deck"] as const)
	test(`${course}: a page that loads has no notice`, async ({ page }) => {
		await page.clock.install();
		await open(page, course);
		await expect(block(page, "assessment").first()).toHaveAttribute("data-hydrated", "");
		await page.clock.runFor(30_000);
		await expect(page.locator("[data-load-notice]")).toHaveCount(0);
	});

test("a late script takes the notice away without another announcement", async ({ page }) => {
	let release!: () => void;
	const held = new Promise<void>((done) => {
		release = done;
	});
	await page.route("**/island-checklist-*.js", async (route) => {
		await held;
		await route.continue();
	});
	await page.clock.install();
	const asked = page.waitForRequest(/island-checklist/);
	await open(page, "en");
	await asked;
	await page.clock.runFor(21_000);
	await expect(above(page, "checklist")).toHaveText(copy.en);
	await live(page).evaluate((region) => {
		const said: (string | null)[] = [];
		Object.assign(window, { said });
		new MutationObserver(() => {
			if (region.textContent) said.push(region.textContent);
		}).observe(region, { childList: true });
	});
	release();
	await expect(page.locator("[data-load-notice]")).toHaveCount(0);
	await page.clock.runFor(1_000);
	expect(await page.evaluate(() => Reflect.get(window, "said"))).toEqual([]);
	await page
		.locator('[data-island="checklist"] input[type=checkbox]')
		.first()
		.check({ force: true });
	await expect
		.poll(() => page.evaluate(() => Object.values(localStorage).join("\n")))
		.toMatch(/"checkedItemIds":\["/);
});

for (const course of ["gate", "runtime"] as const)
	test(`${course}: a question that holds Next says so in the notice, and works after a reload`, async ({
		page,
	}) => {
		await fail(page, "island-assessment");
		await open(page, course);
		await expect(above(page, "assessment")).toHaveText(copy.en);
		const next = page.locator("[aria-disabled=true]", { hasText: /Second page|Next/ }).first();
		await expect(next).toBeVisible();
		await page.unroute("**/island-assessment-*.js");
		await page.reload();
		await expect(block(page, "assessment")).toHaveAttribute("data-hydrated", "");
		await expect(page.locator("[data-load-notice]")).toHaveCount(0);
		await page.getByText("Stop", { exact: true }).first().click();
		await page
			.getByRole("button", { name: /^Check/ })
			.first()
			.click();
		await expect(page.locator("[data-completion-reason]")).toHaveCount(0);
	});

test("a question group has one notice, above the group", async ({ page }) => {
	await fail(page, "island-assessment");
	await open(page, "group");
	await expect(above(page, "assessmentGroup")).toHaveText(copy.en);
	await expect(block(page, "assessment")).toHaveCount(3);
	await expect(page.locator("[data-load-notice]")).toHaveCount(1);
});

test("on a slide with two columns the notice stays in the activity's column", async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await fail(page, "island-rating");
	await open(page, "columns");
	await expect(above(page, "rating")).toBeVisible();
	const columns = await page
		.locator("[data-slide-style]")
		.first()
		.evaluate((slide) => getComputedStyle(slide).gridTemplateColumns.split(" ").length);
	expect(columns).toBe(2);
	const notice = await above(page, "rating").boundingBox();
	const rating = await block(page, "rating").boundingBox();
	if (!notice || !rating) throw new Error("Nothing to measure");
	expect(Math.abs(notice.x - rating.x)).toBeLessThanOrEqual(1);
	expect(notice.y + notice.height).toBeLessThanOrEqual(rating.y);
});

test("a notice above the learner's place leaves the text they are reading where it was", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 640 });
	let failNow!: () => void;
	const held = new Promise<void>((done) => {
		failNow = done;
	});
	await page.route("**/island-rating-*.js", async (route) => {
		await held;
		await route.abort("failed");
	});
	await open(page, "en");
	const paragraph = page.getByText("Paragraph 20.", { exact: true });
	await paragraph.scrollIntoViewIfNeeded();
	const place = () => paragraph.evaluate((node) => Math.round(node.getBoundingClientRect().top));
	const before = await place();
	failNow();
	await expect(above(page, "rating")).toHaveCount(1);
	await expect.poll(place).toBeGreaterThanOrEqual(before - 2);
	expect(await place()).toBeLessThanOrEqual(before + 2);
});

async function expectAllTabsReadable(page: Page) {
	await expect(page.getByRole("tab")).toHaveCount(0);
	for (const [label, text] of [
		["Before you start", "Turn the machine off."],
		["After", "Turn the machine on."],
	]) {
		const heading = page.getByRole("heading", { name: label, exact: true });
		await expect(heading).toBeVisible();
		const paragraph = block(page, "tabs").getByText(text, { exact: true });
		await expect(paragraph).toBeVisible();
		const above = await heading.boundingBox();
		const below = await paragraph.boundingBox();
		if (!above || !below) throw new Error("Nothing to measure");
		expect(above.y + above.height).toBeLessThanOrEqual(below.y);
	}
}

for (const [course, script] of [
	["tabs", "island-tabs"],
	["tabs", "island-loader"],
	["tabsDeck", "island-tabs"],
	["tabsSelfCheck", "host-scorm2004"],
	["tabsSelfCheck", "self-check-lifetime"],
] as const)
	test(`${course}: every tab's text can be read when ${script} fails`, async ({ page }) => {
		await fail(page, script);
		await open(page, course);
		await expectAllTabsReadable(page);
		await expect(page.locator("[data-load-notice]")).toHaveCount(
			script === "self-check-lifetime" ? 1 : 0,
		);
		if (process.env.NOTICE_SHOTS)
			await page.screenshot({
				animations: "disabled",
				path: `${process.env.NOTICE_SHOTS}/${course}-${script}.png`,
			});
	});

test("every tab's text can be read in a course opened as a file, where Chromium refuses their script", async ({
	page,
	browserName,
}) => {
	test.skip(browserName !== "chromium");
	await page.goto(pathToFileURL(join(directory, paths.tabs)).href);
	await expectAllTabsReadable(page);
	await expect(page.locator("[data-load-notice]")).toHaveCount(0);
});

test("tabs whose script arrives after 20 seconds stay readable", async ({ page }) => {
	let release!: () => void;
	const held = new Promise<void>((done) => {
		release = done;
	});
	await page.route("**/island-tabs-*.js", async (route) => {
		await held;
		await route.continue();
	});
	await page.clock.install();
	const asked = page.waitForRequest(/island-tabs/);
	await open(page, "tabs");
	await asked;
	await expect(page.getByText("Turn the machine on.", { exact: true })).toBeHidden();
	await page.clock.runFor(21_000);
	await expect(page.getByText("Turn the machine on.", { exact: true })).toBeVisible();
	release();
	await expect(page.locator('[data-island="tabs"]')).toHaveAttribute("data-hydrated", "");
	await expect(page.getByText("Turn the machine off.", { exact: true })).toBeVisible();
	await expect(page.getByText("Turn the machine on.", { exact: true })).toBeVisible();
});

test("a rule counts an answer inside tabs whose script failed", async ({ page }) => {
	await fail(page, "island-tabs");
	await open(page, "tabsScore");
	await expect(page.getByRole("heading", { name: "Second", exact: true })).toBeVisible();
	await expect(block(page, "rating")).toHaveAttribute("data-hydrated", "");
	await expect(page.getByText("Score: 0")).toBeVisible();
	await page.locator(".praxity-rating-option", { hasText: "High" }).click();
	await expect(page.getByText("Score: 1")).toBeVisible();
});
