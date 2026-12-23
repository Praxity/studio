import { expect, test } from "@playwright/test";
import { getCoursePages, readTestEnv, waitForHydration } from "./helpers";

for (const [locale, previous, next] of [
	["en", "Previous Start", "Next End"],
	["fr", "Précédent Start", "Suivant End"],
] as const) {
	test(`code in lists, notes, quotes and cards fits a 320px page in ${locale}`, async ({
		page,
	}) => {
		const base = `${readTestEnv().url}/code-reflow-${locale}`;
		const meta = (await getCoursePages(page, base)).find((entry) => entry.title === "Code");
		if (!meta) throw new Error("Missing code page");
		await page.setViewportSize({ width: 320, height: 256 });
		await page.goto(`${base}/${meta.slug}.html`);
		await waitForHydration(page);

		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
		const boxes = page.locator("main pre");
		await expect(boxes).toHaveCount(7);
		for (const box of await boxes.all()) {
			const size = await box.evaluate((element) => ({
				content: element.scrollWidth,
				width: element.clientWidth,
				tabIndex: element.tabIndex,
			}));
			expect(size.width).toBeLessThan(320);
			if (size.content <= size.width) continue;
			expect(size.tabIndex).toBe(0);
			await box.focus();
			await page.keyboard.press("ArrowRight");
			await expect.poll(() => box.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
		}
		await expect(page.locator("main pre[tabindex]")).toHaveCount(3);

		const navigation = page.locator("#praxity-page-nav");
		await expect(navigation.getByRole("link", { name: previous, exact: true })).toBeVisible();
		await expect(navigation.getByRole("link", { name: next, exact: true })).toBeVisible();
	});
}
