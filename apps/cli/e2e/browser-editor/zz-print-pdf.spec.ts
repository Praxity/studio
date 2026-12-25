import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { runPraxityCli } from "../../src/main/cli";

for (const deck of [false, true])
	test(`pdf deck=${deck}`, async ({ page }) => {
		const root = await mkdtemp(join(tmpdir(), "review-pdf-"));
		await writeFile(join(root, "course.yaml"), `title: Review print\n${deck ? "moduleDeck: true\n" : ""}lessons: [one.prax]\n`);
		const text = Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1} of the course body, with enough words to wrap on a printed page and show anything that sits over the text.`).join("\n\n");
		await writeFile(join(root, "one.prax"), `# First page\n\n${text}\n\n::: choice Which bed gets the most sun?\n(x) The south bed\n( ) The north bed\n:::\n`);
		const result = await runPraxityCli(["studio", root, "--review", "--no-open"], { appVersion: "0.3.0", exportAssetsDir: resolve(import.meta.dirname, "../../resources/export-assets") });
		try {
			expect(result.exitCode, result.stderr).toBe(0);
			await page.goto(result.stdout.trim());
			await expect(page.locator(".prx-review-sidebar")).toHaveCount(1);
			await page.pdf({ path: `${process.env.PDF_OUT}-${deck ? "deck" : "page"}.pdf`, format: "Letter", printBackground: true });
		} finally {
			await page.goto("about:blank");
			await result.studioServer?.close();
			await rm(root, { recursive: true });
		}
	});
