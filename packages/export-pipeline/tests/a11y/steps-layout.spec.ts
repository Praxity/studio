import { expect, type Page, test } from "@playwright/test";
import { readTestEnv, waitForHydration } from "./helpers";

const route = () => `${readTestEnv().url}/steps-layout`;

async function open(page: Page, slug: string) {
	await page.goto(`${route()}/${slug}.html`);
	await waitForHydration(page);
	await expect(page.locator("body")).toHaveClass(/\bpraxity-layout-steps\b/);
}

async function barTop(page: Page): Promise<number> {
	return page
		.locator("#praxity-page-nav")
		.evaluate((element) => element.getBoundingClientRect().top);
}

async function expectClearOfBars(page: Page, name: string) {
	const control = page.getByRole("link", { name });
	await expect(control).toBeFocused();
	const clearance = await control.evaluate((node) => {
		const rect = node.getBoundingClientRect();
		const style = getComputedStyle(node);
		const ring = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
		const bar = document.querySelector<HTMLElement>("#praxity-page-nav");
		const top = document.querySelector<HTMLElement>(".praxity-top-bar-fallback");
		const topEdge =
			top && ["sticky", "fixed"].includes(getComputedStyle(top).position)
				? top.getBoundingClientRect().bottom
				: 0;
		return {
			aboveBar: (bar?.getBoundingClientRect().top ?? innerHeight) - (rect.bottom + ring),
			belowTop: rect.top - ring - topEdge,
		};
	});
	expect(clearance.aboveBar).toBeGreaterThanOrEqual(-1);
	expect(clearance.belowTop).toBeGreaterThanOrEqual(-1);
}

async function tabTo(page: Page, tab: string, name: string) {
	const control = page.getByRole("link", { name });
	for (
		let step = 0;
		step < 10 && !(await control.evaluate((node) => document.activeElement === node));
		++step
	)
		await page.keyboard.press(tab);
	await expectClearOfBars(page, name);
}

async function titleTop(page: Page): Promise<number> {
	return page
		.locator("#main-content h1")
		.first()
		.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
}

for (const [width, height] of [
	[1280, 800],
	[390, 844],
] as const) {
	test.describe(`steps layout at ${width}x${height}`, () => {
		test.beforeEach(async ({ page }) => {
			await page.setViewportSize({ width, height });
		});

		test("the Back/Next bar sits at the same place on a short and a long page", async ({
			page,
		}) => {
			await open(page, "short-page");
			const short = await barTop(page);
			await open(page, "long-page");
			const long = await barTop(page);
			expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(
				height * 2,
			);
			expect(long).toBeCloseTo(short, 0);
			const bar = await page.locator("#praxity-page-nav").boundingBox();
			if (!bar) throw new Error("Back/Next bar has no box");
			expect(bar.y + bar.height).toBeCloseTo(height, 0);
		});

		test("page titles open at the same place on pages after the first", async ({ page }) => {
			await open(page, "short-page");
			const short = await titleTop(page);
			await open(page, "long-page");
			expect(await titleTop(page)).toBeCloseTo(short, 0);
		});

		test("tabbing to Back and Next does not scroll the page", async ({ page, browserName }) => {
			await open(page, "long-page");
			await page.evaluate(() => window.scrollTo(0, 600));
			await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
			const tab = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
			await page
				.locator("#praxity-page-nav")
				.evaluate((element) => (element as HTMLElement).focus({ preventScroll: true }));
			for (const link of ["a.praxity-nav-prev", "a.praxity-nav-next"]) {
				await page.keyboard.press(tab);
				await expect(page.locator(link)).toBeFocused();
				expect(await page.evaluate(() => window.scrollY)).toBe(600);
			}
		});

		test("the last control in the page is not covered by the bar", async ({ page }) => {
			await open(page, "long-page");
			const link = page.getByRole("link", { name: "Read the meeting checklist" });
			await link.focus();
			const control = await link.boundingBox();
			const bar = await page.locator("#praxity-page-nav").boundingBox();
			if (!control || !bar) throw new Error("Missing geometry");
			expect(control.y).toBeGreaterThanOrEqual(0);
			expect(control.y + control.height).toBeLessThanOrEqual(bar.y);
		});

		test("Tab to a link partway through long prose keeps it clear of the bar", async ({
			page,
			browserName,
		}) => {
			await open(page, "long-page");
			await page
				.locator("#main-content h1")
				.first()
				.evaluate((node) => {
					node.setAttribute("tabindex", "-1");
					(node as HTMLElement).focus({ preventScroll: true });
				});
			const tab = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
			await tabTo(page, tab, "Read the agenda");
		});

		test("Tab to the last control in an opened accordion keeps it clear of the bar", async ({
			page,
			browserName,
		}) => {
			await open(page, "long-page");
			const accordion = page.locator('[data-block-type="accordion"]');
			await accordion.scrollIntoViewIfNeeded();
			await expect(accordion).toHaveAttribute("data-hydrated", "");
			const trigger = page.getByRole("button", { name: "Before the meeting" });
			if ((await trigger.getAttribute("aria-expanded")) !== "true") await trigger.click();
			await expect(trigger).toHaveAttribute("aria-expanded", "true");
			await page.evaluate(() => window.scrollTo(0, 0));
			await trigger.evaluate((node) => (node as HTMLElement).focus({ preventScroll: true }));
			const tab = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
			await tabTo(page, tab, "Book the room");
		});

		test("scrolling to the end of a page records no visit or completion", async ({ page }) => {
			await open(page, "long-page");
			const state = () =>
				page.evaluate(() => {
					const runtime = (
						window as unknown as {
							__praxityRuntime?: {
								getVisitedPages?: () => string[];
								getCompletion?: () => string;
							};
						}
					).__praxityRuntime;
					return {
						visited: runtime?.getVisitedPages?.() ?? null,
						completion: runtime?.getCompletion?.() ?? null,
					};
				});
			const before = await state();
			expect(before.visited).not.toBeNull();
			expect(before.completion).not.toBe("completed");
			expect(before.completion).not.toBeNull();
			await page.mouse.wheel(0, 600);
			await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
			await expect
				.poll(() =>
					page.evaluate(
						() =>
							Math.ceil(window.scrollY + window.innerHeight) >=
							document.documentElement.scrollHeight,
					),
				)
				.toBe(true);
			await page.waitForTimeout(500);
			expect(await state()).toEqual(before);
		});
	});
}

test("the bar stops sticking when the window is short", async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 400 });
	await open(page, "long-page");
	await expect(page.locator("#praxity-page-nav")).toHaveCSS("position", "static");
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.locator("#praxity-page-nav")).toHaveCSS("position", "sticky");
});

test("the bar is not sticky without JavaScript", async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.goto(`${route()}/long-page.html`);
	await expect(page.locator("body")).toHaveClass(/\bpraxity-layout-steps\b/);
	await expect(page.locator("#praxity-page-nav")).not.toHaveCSS("position", "sticky");
	await context.close();
});
