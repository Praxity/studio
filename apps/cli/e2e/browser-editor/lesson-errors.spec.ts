import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { startJourney } from "./global-setup";

const texts = {
	en: {
		title: "Fix 2 errors in this course",
		again: "Check again",
		anyway: "Open the preview anyway",
	},
	fr: {
		title: "Corrigez 2 erreurs dans ce cours",
		again: "Vérifier de nouveau",
		anyway: "Ouvrir l’aperçu quand même",
	},
};
const lesson = (body: string) => `---\ntitle: Lesson\n---\n# Opening\n\nWords.\n\n${body}\n`;
const broken = lesson(
	`::: note Title {nosuch=1}\nText\n:::\n\n::: ${"longblockname".repeat(8)} Title\nText\n:::`,
);

for (const locale of ["en", "fr"] as const) {
	test(`${locale}: lesson errors come before the course and work by keyboard`, async ({
		browser,
		browserName,
		page,
	}) => {
		const text = texts[locale];
		const fixture = await mkdtemp(
			join(process.env.PRAXITY_TEST_ARTIFACTS ?? tmpdir(), "lesson-errors-"),
		);
		let stop: (() => Promise<void>) | undefined;
		try {
			await writeFile(
				join(fixture, "course.yaml"),
				`title: Example\nlocale: ${locale}\nlessons: [lesson.prax]\n`,
			);
			await writeFile(join(fixture, "lesson.prax"), broken);
			stop = await startJourney(browser, { courseFixture: fixture });
			const ready = process.env.PRAXITY_BROWSER_READY_URL ?? "";
			const file = join(process.env.PRAXITY_BROWSER_PROJECT ?? "", "lesson.prax");
			const heading = page.getByRole("heading", { level: 1, name: text.title, exact: true });
			const opening = page.getByRole("heading", { name: "Opening", exact: true });

			for (const colorScheme of ["light", "dark"] as const) {
				await page.emulateMedia({ colorScheme });
				for (const width of [1280, 320]) {
					await page.setViewportSize({ width, height: 900 });
					await page.goto(ready);
					await expect(heading).toBeVisible();
					await expect(page).toHaveTitle(text.title);
					await expect(page.getByRole("list")).toHaveCount(1);
					await expect(page.getByRole("listitem")).toHaveCount(2);
					expect(
						await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
					).toBe(true);
					expect(
						(
							await new AxeBuilder({ page })
								.withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
								.analyze()
						).violations,
					).toEqual([]);
				}
			}

			const tab = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
			await page.keyboard.press(tab);
			await expect(page.getByRole("link", { name: text.again, exact: true })).toBeFocused();
			await Promise.all([page.waitForEvent("load"), page.keyboard.press("Enter")]);
			await expect(heading).toBeVisible();
			await page.keyboard.press(tab);
			await page.keyboard.press(tab);
			await expect(page.getByRole("link", { name: text.anyway, exact: true })).toBeFocused();
			await page.keyboard.press("Enter");
			await expect(opening).toBeVisible();
			await page.reload();
			await expect(page.getByRole("heading", { level: 1, name: /Opening$/ })).toBeVisible();
			await expect(heading).toHaveCount(0);

			await page.goto(ready);
			await expect(heading).toBeVisible();
			await writeFile(file, lesson("Text"));
			await page.getByRole("link", { name: text.again, exact: true }).click();
			await expect(opening).toBeVisible();
		} finally {
			await page.goto("about:blank");
			await stop?.();
			await rm(fixture, { recursive: true });
		}
	});
}
