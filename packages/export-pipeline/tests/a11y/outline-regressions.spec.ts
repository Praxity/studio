import { expect } from "@playwright/test";
import { test } from "../muted-test";
import { readTestEnv, seedPageProgress, waitForHydration } from "./helpers";

for (const locale of ["en", "fr"] as const) {
	test(`course outline glossary label stays on one line ${locale}`, async ({ page }, info) => {
		await page.setViewportSize({ width: 1280, height: 844 });
		await page.goto(`${readTestEnv().url}/outline-glossary-${locale}/index.html`);
		await expect(page.locator(".praxity-deck")).toHaveAttribute("data-ready", "true");
		const link = page.locator("#deck-outline .deck-glossary-link");
		await expect(link).toBeVisible();
		const label = locale === "fr" ? "Glossaire" : "Glossary";
		await expect(link).toContainText(label);
		const geometry = await link.evaluate((element) => {
			const text = Array.from(element.childNodes).find(
				(node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
			);
			const icon = element.querySelector("svg");
			if (!text || !icon) throw new Error("Missing glossary label or external-link icon");
			const range = document.createRange();
			range.selectNode(text);
			const lines = Array.from(range.getClientRects()).filter((rect) => rect.width > 0);
			const bounds = range.getBoundingClientRect();
			const iconBounds = icon.getBoundingClientRect();
			return {
				lines: new Set(lines.map((rect) => rect.top)).size,
				height: element.getBoundingClientRect().height,
				iconBesideLabel: iconBounds.left >= bounds.right - 1,
			};
		});
		await page.screenshot({ path: info.outputPath(`outline-glossary-${locale}-1280.png`) });
		expect.soft(geometry.lines, "glossary label does not wrap mid-word").toBe(1);
		expect.soft(geometry.height, "glossary link retains normal row height").toBeLessThanOrEqual(48);
		expect.soft(geometry.iconBesideLabel, "external-link icon follows the label").toBe(true);
	});
}

for (const presentation of ["pages", "deck"] as const) {
	for (const direction of ["ltr", "rtl"] as const) {
		for (const width of [1280, 320]) {
			test(`course outline forced colours ${presentation} ${direction} ${width}`, async ({
				page,
				browserName,
			}) => {
				await page.setViewportSize({ width, height: 844 });
				await page.emulateMedia({
					forcedColors: "active",
					contrast: "more",
					reducedMotion: "reduce",
				});
				await page.addInitScript((dir) => {
					document.addEventListener("DOMContentLoaded", () => {
						document.documentElement.dir = dir;
					});
				}, direction);
				await page.goto(`${readTestEnv().url}/outline-${presentation}-ink-light/introduction.html`);
				await waitForHydration(page);
				const sidebar = page.locator(
					presentation === "pages" ? "#course-nav-sidebar" : "#deck-outline-sidebar",
				);
				if (presentation === "deck") {
					await expect(page.locator(".praxity-deck")).toHaveAttribute("data-ready", "true");
					if (!(await sidebar.isVisible())) {
						await page.locator("#deck-more-toggle").click();
						await page.locator("#deck-outline-toggle").click();
					}
				} else if (width === 320) {
					await page.locator("[data-nav-menu-toggle]:visible").click();
					await expect(sidebar.locator('a[aria-current="page"]')).toBeFocused();
				}
				await expect(sidebar).toBeVisible();
				const rows = sidebar.locator(
					presentation === "pages" ? "a[data-page-id]" : "a[data-deck-page]",
				);
				await page.evaluate(() => document.fonts.ready);
				await rows.nth(1).focus();
				const tab = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
				await page.keyboard.press(`Shift+${tab}`);
				await expect(rows.first()).toBeFocused();
				await expect(rows.first()).toHaveCSS("outline-width", "3px");
				await expect(rows.first()).toHaveCSS("outline-style", "solid");
				await page.evaluate(
					() =>
						new Promise<void>((resolve) =>
							requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
						),
				);
				const edges = await rows.first().evaluate((row) => {
					const sidebar = row.closest<HTMLElement>("#course-nav-sidebar, #deck-outline-sidebar");
					if (!sidebar) throw new Error("Missing outline scrollport");
					const scroll = sidebar.querySelector<HTMLElement>(".deck-panel-scroll") ?? sidebar;
					const viewport = scroll.getBoundingClientRect();
					const bounds = row.getBoundingClientRect();
					const style = getComputedStyle(row);
					const outside =
						Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
					return {
						left: bounds.left - outside - (viewport.left + scroll.clientLeft),
						right:
							viewport.left + scroll.clientLeft + scroll.clientWidth - (bounds.right + outside),
						top: bounds.top - outside - (viewport.top + scroll.clientTop),
						bottom:
							viewport.top + scroll.clientTop + scroll.clientHeight - (bounds.bottom + outside),
					};
				});
				for (const [side, clearance] of Object.entries(edges)) {
					expect
						.soft(clearance, `${side} focus edge lies inside the scrollport`)
						.toBeGreaterThanOrEqual(-1);
				}
			});
		}
	}
}

test("folded steps outline keeps the current, done and started steps distinct in forced colours", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
	for (const slug of ["long-page", "short-page"]) {
		await page.goto(`${readTestEnv().url}/steps-layout/${slug}.html`);
		await waitForHydration(page);
	}
	test.skip(
		!(await page.evaluate(() => CSS.supports("forced-color-adjust", "auto"))),
		"The strip's forced-colours rules apply only where forced-color-adjust is supported; Safari has no forced-colours mode.",
	);
	await seedPageProgress(page, { "long-page": "done", "last-page": "started" });
	await page.reload();
	await waitForHydration(page);
	await expect(page.locator('#course-nav-sidebar a[data-page-slug="long-page"]')).toHaveAttribute(
		"data-progress",
		"done",
	);
	await page.locator("#course-nav-sidebar [data-sidebar-collapse]").click();
	await expect(page.locator("body")).toHaveClass(/\bpraxity-sidebar-collapsed\b/);
	const marker = (selector: string) =>
		page.locator(selector).evaluate((link) => {
			const style = getComputedStyle(link, "::before");
			const luminance = (color: string) => {
				const [r = 0, g = 0, b = 0] = (color.match(/[\d.]+/g) ?? []).map((channel) => {
					const value = Number(channel) / 255;
					return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
				});
				return 0.2126 * r + 0.7152 * g + 0.0722 * b;
			};
			const [light, dark] = [luminance(style.color), luminance(style.backgroundColor)].sort(
				(a, b) => b - a,
			);
			return {
				content: style.content,
				border: style.borderTopStyle,
				borderWidth: style.borderTopWidth,
				borderColor: style.borderTopColor,
				background: style.backgroundColor,
				color: style.color,
				contrast: ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05),
			};
		});
	const current = await marker('#course-nav-sidebar a[aria-current="page"]');
	const tick = await marker('#course-nav-sidebar a[data-page-slug="long-page"]');
	const partial = await marker('#course-nav-sidebar a[data-page-slug="last-page"]');
	const other = await marker(
		'#course-nav-sidebar a[data-page-id]:not([data-progress], [aria-current="page"])',
	);
	expect(current.border).toBe("solid");
	expect(current.borderWidth).not.toBe(other.borderWidth);
	expect(current.borderColor).not.toBe(other.borderColor);
	expect(tick.content).toMatch(/^"✓"/);
	expect(partial.content).toMatch(/^counter\(praxity-step\)/);
	expect(partial.border).toBe("dashed");
	expect(other.border).not.toBe("dashed");
	expect(other.content).toMatch(/^counter\(praxity-step\)/);
	for (const mark of [current, tick, partial, other])
		expect(mark.contrast).toBeGreaterThanOrEqual(4.5);
});
