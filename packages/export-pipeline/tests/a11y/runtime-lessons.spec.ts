import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { readLesson, readSelfCheckContent } from "@praxity/grammar";
import AdmZip from "adm-zip";
import { compileCourse, deployCourse, selfCheckContentInput } from "../../src/build";

const types: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript",
	".css": "text/css",
};
const lessons = [
	{ id: "arrive", title: "Arrive", source: "# Doors\n\nOpen at nine.\n\n# Coats\n\nHang yours.\n" },
	{ id: "leave", title: "Leave", source: "# Lights\n\nTurn them off.\n" },
];
const skipping = [
	{
		id: "arrive",
		title: "Arrive",
		source:
			"---\nvariables:\n  visits: 1\n---\n# Coats\n\nHang yours.\n\n::: rule\nif: visits is 1\nthen: jump @keys\n:::\n",
	},
	{ id: "tour", title: "Tour", source: "# Rooms\n\nLook around.\n" },
	{
		id: "leave",
		title: "Leave",
		source: "# Lights\n\n::: note Keys {name=keys}\nHand them in.\n:::\n",
	},
];
const written = [
	lessons[0],
	{
		id: "leave",
		title: "Leave",
		source:
			"# Lights\n\nTurn them off.\n\n# Keys\n\nHand them in.\n\n# Alarm\n\n::: self-check Explain how you set the alarm. {required private=false}\nmodel: I enter the code, then close the door.\n\n:: Code\nmissed: Name the code.\n:::\n",
	},
	{ id: "after", title: "After", source: "# Bus\n\nWait outside.\n" },
];
const sources = { pages: lessons, slides: lessons, skipping, written };
type Layout = keyof typeof sources;
const slugs = {} as Record<Layout, string[]>;
const slideFiles: Record<string, string> = {};
let directory: string, url: string, server: ReturnType<typeof createServer>;

test.beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), "runtime-lessons-"));
	for (const layout of Object.keys(sources) as Layout[]) {
		const read = sources[layout].map((source) => ({
			...source,
			lesson: readLesson(source.source),
		}));
		const artifact = await compileCourse({
			id: `runtime-lessons-${layout}`,
			title: "Opening hours",
			sourceLocale: "en",
			selfCheckContents: read.flatMap(({ lesson }) =>
				lesson.blocks
					.filter((block) => block.type === "selfCheck")
					.map((block) => selfCheckContentInput(block.id, readSelfCheckContent(lesson, block.id))),
			),
			content: read.flatMap(({ id, title, lesson }) =>
				lesson.pages.map((page, index) => ({
					...page,
					id: `${id}-${index + 1}`,
					isFirstPageOfLesson: index === 0,
					lessonId: id,
					lessonTitle: title,
				})),
			),
			...(layout === "slides" || layout === "written"
				? { navigationStyle: "slides" as const, moduleDeck: {} }
				: {}),
		});
		try {
			new AdmZip((await deployCourse(artifact, { format: "runtime" })).zip).extractAllTo(
				join(directory, layout),
			);
			slugs[layout] = artifact.manifest.pages.map((page) => page.slug);
		} finally {
			await artifact.dispose();
		}
	}
	const site = join(directory, "written/site");
	for (const name of (await readdir(site)).filter((file) => file.endsWith(".html"))) {
		const html = await readFile(join(site, name), "utf8");
		for (const [, id] of html.matchAll(/data-deck-slide="([^"]+)"/g)) slideFiles[id] ??= name;
	}
	server = createServer(async (request, response) => {
		const { pathname } = new URL(request.url ?? "/", "http://localhost");
		const file = resolve(directory, `.${pathname}`);
		const body = file.startsWith(directory + sep) && (await readFile(file).catch(() => null));
		if (!body) {
			response.writeHead(404).end();
			return;
		}
		response.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
		response.end(
			file.endsWith(".html")
				? body
						.toString()
						.replace(
							"<head>",
							'<head><meta name="praxity-learner" content="invented-learner" data-signed-in-for="3600000">',
						)
				: body,
		);
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(async () => {
	if (server) await new Promise<void>((done) => server.close(() => done()));
	await rm(directory, { recursive: true, force: true });
});

async function open(
	page: Page,
	layout: Layout,
	path = `${slugs[layout][0]}.html`,
): Promise<string[]> {
	const sent: string[] = [];
	await page.route("**/api/course-events", async (route) => {
		const { kind, lessonId } = route.request().postDataJSON();
		sent.push(`${kind} ${lessonId}`);
		await route.fulfill({ status: 204 });
	});
	await page.goto(`${url}/${layout}/site/${path}`);
	return sent;
}
const heading = (page: Page, name: string) => page.getByRole("heading", { name, level: 1 });
const next = (page: Page) => page.locator('a[data-page-direction="next"]').first();

test("Next on a lesson's last page finishes it", async ({ page }) => {
	const sent = await open(page, "pages");
	await expect.poll(() => sent).toHaveLength(1);
	await next(page).click();
	await expect(heading(page, "Coats")).toBeVisible();
	await next(page).click();
	await expect(heading(page, "Lights")).toBeVisible();
	await expect.poll(() => sent).toHaveLength(3);
	expect(new Set(sent)).toEqual(
		new Set(["lesson-opened arrive", "lesson-opened leave", "lesson-finished arrive"]),
	);
	await page.reload();
	await expect(heading(page, "Lights")).toBeVisible();
	await page.waitForLoadState("networkidle");
	expect(sent).toHaveLength(3);
});

test("the course menu opens a lesson without finishing the one before", async ({ page }) => {
	const sent = await open(page, "pages");
	await next(page).click();
	await expect(heading(page, "Coats")).toBeVisible();
	await page.locator(`a[data-page-slug="${slugs.pages[2]}"]:visible`).first().click();
	await expect(heading(page, "Lights")).toBeVisible();
	await expect.poll(() => sent).toHaveLength(2);
	await page.waitForLoadState("networkidle");
	expect(sent).toEqual(["lesson-opened arrive", "lesson-opened leave"]);
});

test("Next finishes a lesson when a rule skips the lesson after it", async ({ page }) => {
	const sent = await open(page, "skipping");
	await expect(heading(page, "Coats")).toBeVisible();
	await next(page).click();
	await expect(heading(page, "Lights")).toBeVisible();
	await expect.poll(() => sent).toHaveLength(3);
	expect(new Set(sent)).toEqual(
		new Set(["lesson-opened arrive", "lesson-opened leave", "lesson-finished arrive"]),
	);
});

test("the browser's Back button doesn't finish a lesson", async ({ page }) => {
	const sent = await open(page, "pages");
	await page.locator(`a[data-page-slug="${slugs.pages[2]}"]:visible`).first().click();
	await expect(heading(page, "Lights")).toBeVisible();
	await page.locator('a[data-page-direction="previous"]').first().click();
	await expect(heading(page, "Coats")).toBeVisible();
	await page.goBack();
	await expect(heading(page, "Lights")).toBeVisible();
	await page.reload();
	await expect(heading(page, "Lights")).toBeVisible();
	await page.waitForLoadState("networkidle");
	expect(sent).toEqual(["lesson-opened arrive", "lesson-opened leave"]);
});

test("Guided slides finish a lesson when the learner selects Finish", async ({ page }) => {
	const sent = await open(page, "slides");
	await expect.poll(() => sent).toEqual(["lesson-opened arrive"]);
	await page.locator("#deck-next").click();
	await expect(heading(page, "Coats")).toBeVisible();
	await page.waitForLoadState("networkidle");
	expect(sent).toEqual(["lesson-opened arrive"]);
	await page.locator("#deck-next").click();
	await expect(page.locator("#deck-completion")).toBeVisible();
	await expect.poll(() => sent).toEqual(["lesson-opened arrive", "lesson-finished arrive"]);
});

for (const layout of ["pages", "slides"] as const)
	test(`a runtime course in ${layout} isn't clickable as a whole`, async ({
		page,
		browserName,
	}) => {
		test.skip(browserName !== "chromium", "Only Chromium lists an element's listeners");
		const sent = await open(page, layout);
		await expect.poll(() => sent).toHaveLength(1);
		const cdp = await page.context().newCDPSession(page);
		for (const target of [
			"window",
			"document",
			"document.documentElement",
			"document.body",
			'document.querySelector("main")',
		]) {
			const { result } = await cdp.send("Runtime.evaluate", { expression: target });
			const { listeners } = await cdp.send("DOMDebugger.getEventListeners", {
				objectId: result.objectId ?? "",
			});
			const mouse = listeners.filter(({ type }) => /^(click|mousedown|mouseup)$/.test(type));
			expect(mouse, target).toEqual([]);
		}
	});

test.describe("Guided slides with an unanswered required self-check", () => {
	const address = (slide: string) => `${slideFiles[slide]}#${slide}`;
	const showsOnly = async (page: Page, name: string) => {
		await expect(page.locator("[data-deck-slide]:visible")).toHaveCount(1);
		await expect(heading(page, name)).toBeVisible();
	};
	const refusesToLeaveAlarm = async (page: Page) => {
		await showsOnly(page, "Alarm");
		await page.locator("#deck-next").click();
		await expect(page.locator(".praxity-required-message")).toHaveText(
			"Write an answer, check its parts, then show feedback to complete this activity.",
		);
		await showsOnly(page, "Alarm");
		await expect(page.locator(".praxity-required-message")).toBeInViewport();
		await page.getByRole("textbox").fill("I enter the code.");
	};

	test("a link to a later slide shows that slide, and Next leads to the self-check", async ({
		page,
	}) => {
		const sent = await open(page, "written", address("leave-2"));
		await showsOnly(page, "Keys");
		await expect.poll(() => sent).toEqual(["lesson-opened leave"]);
		await page.locator("#deck-next").click();
		await refusesToLeaveAlarm(page);
	});

	test("a returning learner sees the slide where they stopped", async ({ page }) => {
		const sent = await open(page, "written", address("leave-1"));
		await showsOnly(page, "Lights");
		await page.locator("#deck-next").click();
		await showsOnly(page, "Keys");
		await page.goto(`${url}/written/site/index.html`);
		await showsOnly(page, "Keys");
		await page.locator("#deck-next").click();
		await refusesToLeaveAlarm(page);
		expect(new Set(sent)).toEqual(new Set(["lesson-opened leave"]));
	});

	test("a locked lesson sends the learner to the self-check that opens it", async ({ page }) => {
		const sent = await open(page, "written", address("after-1"));
		await showsOnly(page, "Alarm");
		await expect(page.locator("#deck-status")).toHaveText(
			"Complete the required activity to continue.",
		);
		await expect.poll(() => sent).toEqual(["lesson-opened leave"]);
		await refusesToLeaveAlarm(page);
	});
});

test("a lesson counts as opened when its slides can't start", async ({ page }) => {
	await page.route("**/island-deck-*.js", (route) => route.abort("failed"));
	const sent = await open(page, "slides");
	await expect(heading(page, "Doors")).toBeVisible();
	await expect(heading(page, "Coats")).toBeVisible();
	await expect.poll(() => sent).toEqual(["lesson-opened arrive"]);
});
