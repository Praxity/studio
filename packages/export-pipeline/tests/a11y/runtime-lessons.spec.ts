import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { readLesson } from "@praxity/grammar";
import AdmZip from "adm-zip";
import { compileCourse, deployCourse } from "../../src/build";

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
type Layout = "pages" | "slides" | "skipping";
const slugs = {} as Record<Layout, string[]>;
let directory: string, url: string, server: ReturnType<typeof createServer>;

test.beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), "runtime-lessons-"));
	for (const layout of ["pages", "slides", "skipping"] as const) {
		const artifact = await compileCourse({
			id: `runtime-lessons-${layout}`,
			title: "Opening hours",
			sourceLocale: "en",
			content: (layout === "skipping" ? skipping : lessons).flatMap(({ id, title, source }) =>
				readLesson(source).pages.map((page) => ({
					...page,
					lessonId: id,
					lessonTitle: title,
				})),
			),
			...(layout === "slides" ? { navigationStyle: "slides" as const, moduleDeck: {} } : {}),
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

async function open(page: Page, layout: Layout): Promise<string[]> {
	const sent: string[] = [];
	await page.route("**/api/course-events", async (route) => {
		const { kind, lessonId } = route.request().postDataJSON();
		sent.push(`${kind} ${lessonId}`);
		await route.fulfill({ status: 204 });
	});
	await page.goto(`${url}/${layout}/site/${slugs[layout][0]}.html`);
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
