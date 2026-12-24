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
		await writeFile(
			join(root, "course.yaml"),
			"title: Site safety\nlessons: [practice.prax, rules.prax]\n",
		);
		await writeFile(
			join(root, "practice.prax"),
			`# Practice

Check your [PPE]{} first.

::: choice Which one keeps you safe?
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
`,
		);
		await writeFile(join(root, "rules.prax"), "# Rules\n\nWear [PPE]{Protective gear} on site.\n");
		await persistFixtureIdentity(root);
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
			for (const format of formats) {
				const deployment = await deployCourse(artifact, { format });
				if (!("zip" in deployment)) throw new Error("Expected a package");
				for (const file of new AdmZip(deployment.zip).getEntries())
					if (!file.isDirectory) files.set(`/${format}/${file.entryName}`, file.getData());
			}
		} finally {
			await artifact.dispose();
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

test("live questions show the definition and keep plain control names", async ({ page }) => {
	await page.goto(`${base}/html/${slug}.html`);
	await expect(page.getByRole("radio", { name: "Wear PPE (Protective gear)" })).toBeEnabled();
	await opensDefinition(page.locator(".praxity-matching-prompt .inline-tooltip-trigger"));
	await page.getByRole("combobox").first().click();
	await page.getByRole("option", { name: "Stores PPE (Protective gear)" }).click();
	await expect(page.locator(".praxity-matching-value").first()).toHaveText(
		"Stores PPE (Protective gear)",
	);
	for (const [family, name] of [
		["categorize", "Clean PPE"],
		["matrix", "I check PPE"],
	]) {
		const table = page.locator(`.praxity-${family}-table`);
		await expect(table).not.toContainText("<span");
		await expect(table.getByRole("radio", { name: new RegExp(`${name}.*`) }).first()).toBeEnabled();
		await opensDefinition(table.locator(".inline-tooltip-trigger"));
	}
	const { violations } = await new AxeBuilder({ page })
		.withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
		.analyze();
	expect(violations).toEqual([]);
});
