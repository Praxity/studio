import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Locator } from "@playwright/test";
import AdmZip from "adm-zip";
import { buildCourseExportInput } from "../../../../apps/cli/src/main/export/build-export-input-from-project";
import { persistFixtureIdentity } from "../../../../apps/cli/src/test-utils/identity-fixture";
import { compileCourse, deployCourse } from "../../src/build";
import { serveFixtureBytes } from "../fixtures/http-bytes";
import { test } from "../muted-test";

const formats = ["html", "scorm12", "scorm2004"] as const;
const types: Record<string, string> = {
	".html": "text/html",
	".js": "text/javascript",
	".css": "text/css",
	".json": "application/json",
	".woff2": "font/woff2",
};
const files = new Map<string, Buffer>();
let server: Server;
let base: string;
let slug: string;

test.beforeAll(async () => {
	const root = await mkdtemp(join(tmpdir(), "glossary-mentions-"));
	try {
		const manifest = "title: Site safety\nlessons: [practice.prax, rules.prax]\n";
		await writeFile(join(root, "course.yaml"), manifest);
		await writeFile(
			join(root, "practice.prax"),
			`# Practice

Check your [PPE]{} first.

::: choice Which [PPE]{} keeps you safe?
(x) Wear [PPE]{}
( ) Run
:::

::: match Match each item
- [PPE]{} -> Stores [PPE]{}
- Tools -> Workshop
:::

::: categorize Sort each item
:: Safe
- Clean [PPE]{}
:: Unsafe
- Bare hands
:::

::: matrix Rate each habit
1. Never
2. Always
- I check [PPE]{}
:::

::: tabs
:: Before [PPE]{}
Check the straps.
:: After
Clean it.
:::
`,
		);
		await writeFile(join(root, "rules.prax"), "# Rules\n\nWear [PPE]{Protective gear} on site.\n");
		await persistFixtureIdentity(root);
		for (const [settings, packages] of [
			["", formats],
			["moduleDeck: true\n", ["html"]],
		] as const) {
			await writeFile(join(root, "course.yaml"), manifest + settings);
			const artifact = await compileCourse(
				await buildCourseExportInput({
					projectDir: root,
					scope: "course",
					viewerVersionPath: join(root, "viewer.version.json"),
					completionThreshold: 0.8,
					manifestPolicy: "read-only",
					inheritWorkspaceSettings: false,
				}),
				{ mode: "source" },
			);
			try {
				slug = artifact.manifest.pages[0].slug;
				for (const format of packages) {
					const deployment = await deployCourse(artifact, { format });
					if (!("zip" in deployment)) throw new Error("Expected a package");
					for (const file of new AdmZip(deployment.zip).getEntries())
						if (!file.isDirectory)
							files.set(`/${settings ? "slides" : format}/${file.entryName}`, file.getData());
				}
			} finally {
				await artifact.dispose();
			}
		}
	} finally {
		await rm(root, { recursive: true, force: true });
	}
	server = createServer((request, response) => {
		const path = new URL(request.url ?? "/", "http://fixture.invalid").pathname;
		const bytes = files.get(path);
		if (!bytes) {
			response.writeHead(404).end();
			return;
		}
		response.setHeader("Content-Type", types[extname(path)] ?? "application/octet-stream");
		serveFixtureBytes(request, response, bytes);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	if (!address || typeof address === "string") throw new Error("Missing fixture address");
	base = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
	if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function opensDefinition(term: Locator) {
	const popover = term.page().locator(".inline-tooltip-popover");
	await expect(term).toHaveAttribute("aria-expanded", "false");
	await term.focus();
	await term.press("Enter");
	await expect(term).toHaveAttribute("aria-expanded", "true");
	await expect(popover).toContainText("Protective gear");
	await term.page().keyboard.press("Escape");
	await expect(popover).toHaveCount(0);
}

for (const format of formats)
	test(`${format}: a term defined in a later lesson opens its definition, and prints it`, async ({
		page,
	}) => {
		await page.goto(`${base}/${format}/${slug}.html`);
		const term = page.locator("p .inline-tooltip-trigger", { hasText: "PPE" }).first();
		await opensDefinition(term);
		await page.emulateMedia({ media: "print" });
		await expect(term.locator(".inline-tooltip-fallback")).toHaveText(" (Protective gear)");
	});

test("live questions define the term in the stem and only name it in answers", async ({ page }) => {
	await page.goto(`${base}/html/${slug}.html`);
	await expect(page.getByRole("radio", { name: "Wear PPE", exact: true })).toBeEnabled();
	await opensDefinition(page.locator(".inline-tooltip-trigger", { hasText: "PPE" }).nth(1));
	await page.getByRole("combobox").first().click();
	await page.getByRole("option", { name: "Stores PPE", exact: true }).click();
	await expect(page.locator(".praxity-matching-value").first()).toHaveText("Stores PPE");
	for (const [family, name] of [
		["categorize", "Clean PPE"],
		["matrix", "I check PPE"],
	]) {
		const table = page.locator(`.praxity-${family}-table`);
		await expect(table.getByRole("radio", { name: new RegExp(`${name}.*`) }).first()).toBeEnabled();
		await expect(table).not.toContainText(/<span|\[PPE|Protective gear/);
	}
	const { violations } = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
		.analyze();
	expect(violations).toEqual([]);
});

test("a keyboard user opens the definition at phone width", async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`${base}/html/${slug}.html`);
	const term = page.locator("p .inline-tooltip-trigger", { hasText: "PPE" }).first();
	await term.focus();
	await term.press("Enter");
	const popover = page.locator(".inline-tooltip-popover");
	await expect(popover).toContainText("Protective gear");
	await expect(popover).toBeInViewport({ ratio: 1 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await page.keyboard.press("Escape");
	await expect(popover).toHaveCount(0);
});

test("guided slides define the term on the slide and only name it in the Transcript panel", async ({
	page,
}) => {
	await page.goto(`${base}/slides/${slug}.html`);
	await expect(page.locator(".praxity-deck")).toHaveAttribute("data-ready", "true");
	await opensDefinition(page.locator("p .inline-tooltip-trigger", { hasText: "PPE" }).first());
	const panel = page.locator("#deck-script");
	const toggle = page.locator("#deck-script-toggle");
	if ((await toggle.getAttribute("aria-expanded")) !== "true") {
		if (!(await toggle.isVisible())) await page.locator("#deck-more-toggle").click();
		await toggle.click();
	}
	await expect(panel).toBeVisible();
	await expect(panel).toContainText("Check your PPE first.");
	await expect(panel.getByText("Before PPE", { exact: true })).toHaveCount(1);
	await expect(panel).not.toContainText(/\[PPE|Protective gear/);
});
