import { expect, type Locator, type Page, test } from "@playwright/test";
import { drawnText } from "../drawn-text";
import { expectForcedEmulationInert, forcedPalette } from "../focus-assertions";
import { STEPS_LESSONS } from "./fixtures/steps-layout-fixture";
import { readTestEnv, seedPageProgress, waitForHydration } from "./helpers";
import { applyTextSpacing } from "./layout-overrides";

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
		const overlay = (part: "::before" | "::after") => {
			const style = bar ? getComputedStyle(bar, part) : null;
			return style && style.display !== "none" && Number(style.opacity) > 0
				? Number.parseFloat(style.height)
				: 0;
		};
		const top = document.querySelector<HTMLElement>(".praxity-top-bar-fallback");
		const topEdge =
			top && ["sticky", "fixed"].includes(getComputedStyle(top).position)
				? top.getBoundingClientRect().bottom
				: 0;
		return {
			aboveBar:
				(bar?.getBoundingClientRect().top ?? innerHeight) -
				(bar?.hasAttribute("data-more") ? overlay("::after") : 0) -
				overlay("::before") -
				(rect.bottom + ring),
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

		test("tabbing through the bar does not scroll the page", async ({ page, browserName }) => {
			await open(page, "long-page");
			await page.evaluate(() => window.scrollTo(0, 600));
			await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
			const tab = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
			await page
				.locator("#praxity-page-nav")
				.evaluate((element) => (element as HTMLElement).focus({ preventScroll: true }));
			for (const control of [
				"a.praxity-nav-prev",
				...(width < 1024 ? ["#praxity-page-nav [data-nav-menu-toggle]"] : []),
				"a.praxity-nav-next",
			]) {
				await page.keyboard.press(tab);
				await expect(page.locator(control)).toBeFocused();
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
	expect(await barPart(page, "::before", "display")).toBe("none");
	expect(await barPart(page, "::after", "display")).toBe("none");
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.locator("#praxity-page-nav")).toHaveCSS("position", "sticky");
	expect(await barPart(page, "::before", "display")).toBe("block");
});

function barPart(page: Page, part: "::before" | "::after", property: string) {
	return page
		.locator("#praxity-page-nav")
		.evaluate((bar, [part, property]) => getComputedStyle(bar, part).getPropertyValue(property), [
			part,
			property,
		] as const);
}

async function linePixels(page: Page) {
	const points = await page.locator("#praxity-page-nav").evaluate((bar) => {
		const rect = bar.getBoundingClientRect();
		const probe = document.createElement("span");
		probe.style.color = "var(--praxity-color-accent)";
		document.body.append(probe);
		const accent = getComputedStyle(probe).color;
		probe.remove();
		return {
			accent,
			y: rect.top - 1.5,
			xs: [rect.left + rect.width * 0.15, rect.left + rect.width * 0.85],
		};
	});
	const screenshot = await page.screenshot({ scale: "css" });
	return page.evaluate(
		async ({ png, accent, y, xs }) => {
			const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
			const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
			const canvas = document.createElement("canvas");
			canvas.width = bitmap.width;
			canvas.height = bitmap.height;
			const context = canvas.getContext("2d");
			if (!context) throw new Error("Canvas 2D context unavailable");
			context.drawImage(bitmap, 0, 0);
			bitmap.close();
			const hex = (data: Uint8ClampedArray) =>
				`#${Array.from(data.slice(0, 3))
					.map((channel) => channel.toString(16).padStart(2, "0"))
					.join("")}`;
			const [start, end] = xs.map((x) =>
				hex(context.getImageData(Math.floor(x), Math.floor(y), 1, 1).data),
			);
			context.fillStyle = accent;
			context.fillRect(0, 0, 1, 1);
			return { start, end, accent: hex(context.getImageData(0, 0, 1, 1).data) };
		},
		{ png: screenshot.toString("base64"), ...points },
	);
}

async function scrollTo(page: Page, at: "middle" | "end") {
	await page.evaluate((at) => {
		const room = document.documentElement.scrollHeight - innerHeight;
		window.scrollTo(0, at === "end" ? room : Math.round(room / 2));
	}, at);
}

test.describe("scroll line and fade on the bar at 1280x800", () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
	});

	test("the line follows the scroll and the fade shows only while more is below", async ({
		page,
	}) => {
		await open(page, "long-page");
		const bar = page.locator("#praxity-page-nav");
		const read = () => bar.evaluate((node) => Number(node.style.getPropertyValue("--read")));
		await expect(page.getByRole("progressbar")).toHaveCount(0);
		expect(await bar.ariaSnapshot()).not.toContain("progressbar");
		expect(await barPart(page, "::before", "content")).toBe('""');
		expect(await barPart(page, "::before", "height")).toBe("3px");
		await expect(bar).toHaveAttribute("data-more", "");
		await expect.poll(() => barPart(page, "::after", "opacity")).toBe("1");
		expect(await read()).toBe(0);

		await scrollTo(page, "middle");
		await expect.poll(read).toBeGreaterThan(0.4);
		expect(await read()).toBeLessThan(0.6);
		await expect(bar).toHaveAttribute("data-more", "");
		expect(await barPart(page, "::after", "opacity")).toBe("1");
		const painted = await linePixels(page);
		expect(painted.start, JSON.stringify(painted)).toBe(painted.accent);
		expect(painted.end, JSON.stringify(painted)).not.toBe(painted.accent);

		await scrollTo(page, "end");
		await expect(bar).not.toHaveAttribute("data-more");
		await expect.poll(read).toBe(1);
		await expect.poll(() => barPart(page, "::after", "opacity")).toBe("0");
		await expect(page.getByRole("progressbar")).toHaveCount(0);
	});

	test("the fade appears without a transition when motion is reduced", async ({ page }) => {
		await open(page, "long-page");
		expect(await barPart(page, "::after", "transition-duration")).not.toBe("0s");
		await page.evaluate(() =>
			document.documentElement.setAttribute("data-praxity-reduced-motion", "true"),
		);
		expect(await barPart(page, "::after", "transition-duration")).toBe("0s");
		await page.evaluate(() =>
			document.documentElement.removeAttribute("data-praxity-reduced-motion"),
		);
		await page.emulateMedia({ reducedMotion: "reduce" });
		expect(await barPart(page, "::after", "transition-duration")).toBe("0s");
		await scrollTo(page, "middle");
		await expect
			.poll(() =>
				page
					.locator("#praxity-page-nav")
					.evaluate((node) => Number(node.style.getPropertyValue("--read"))),
			)
			.toBeGreaterThan(0.4);
		await scrollTo(page, "end");
		await expect(page.locator("#praxity-page-nav")).not.toHaveAttribute("data-more");
		expect(await barPart(page, "::after", "opacity")).toBe("0");
	});

	test("Tab to a link sitting just under the fade scrolls it clear", async ({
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
		await page.getByRole("link", { name: "Read the agenda" }).evaluate((link) => {
			const bar = document.querySelector("#praxity-page-nav");
			if (!bar) throw new Error("Missing Back/Next bar");
			window.scrollBy(
				0,
				link.getBoundingClientRect().bottom - bar.getBoundingClientRect().top + 12,
			);
		});
		await expect(page.locator("#praxity-page-nav")).toHaveAttribute("data-more", "");
		await expect.poll(() => barPart(page, "::after", "opacity")).toBe("1");
		const tab = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
		await tabTo(page, tab, "Read the agenda");
	});

	test("forced colours hide the line and the fade", async ({ page }) => {
		await page.emulateMedia({ forcedColors: "active" });
		await open(page, "long-page");
		const bar = page.locator("#praxity-page-nav");
		await expect(bar).toHaveAttribute("data-more", "");
		if (!(await forcedPalette(page))) {
			await expect.poll(() => barPart(page, "::after", "opacity")).toBe("1");
			await expectForcedEmulationInert(page, [
				{ locator: bar, pseudo: "::before" },
				{ locator: bar, pseudo: "::after" },
			]);
		} else {
			expect(await barPart(page, "::after", "display")).toBe("none");
			expect(await barPart(page, "::before", "display")).toBe("none");
		}
	});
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

const pageTitles = ["Welcome", "Short page", "Long page", "Last page"];

async function foldOutline(page: Page) {
	const fold = page.locator("#course-nav-sidebar [data-sidebar-collapse]");
	await fold.click();
	await expect(page.locator("body")).toHaveClass(/\bpraxity-sidebar-collapsed\b/);
	await expect(fold).toBeFocused();
	return fold;
}

test.describe("folded steps outline at 1280x800", () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
	});

	test("one button folds the outline to an operable strip and opens it again", async ({
		page,
		browserName,
	}) => {
		await page.clock.setFixedTime(new Date("2026-01-01T00:00:00Z"));
		await open(page, "short-page");
		await seedPageProgress(page, { Welcome: "started", "Long page": "done" });
		await page.reload();
		await waitForHydration(page);
		const sidebar = page.locator("#course-nav-sidebar");
		const fold = page.locator("#course-nav-sidebar [data-sidebar-collapse]");
		const openBox = await fold.boundingBox();
		await foldOutline(page);
		await expect(fold).toHaveAccessibleName("Expand sidebar");
		await expect(fold).toHaveAttribute("aria-expanded", "false");
		await expect(page.locator(".praxity-top-bar [data-sidebar-expand]")).toBeHidden();
		expect(await fold.boundingBox()).toEqual(openBox);
		expect(await sidebar.evaluate((element) => element.getBoundingClientRect().width)).toBe(44);
		await expect(sidebar).not.toHaveAttribute("inert");

		const links = sidebar.locator("a[data-page-id]");
		await expect(links).toHaveCount(pageTitles.length);
		const tab = browserName === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab";
		for (const [index, title] of pageTitles.entries()) {
			await page.keyboard.press(tab);
			const link = links.nth(index);
			await expect(link).toBeFocused();
			await expect(link).toBeVisible();
			const state = (
				{ Welcome: "started", "Short page": "started", "Long page": "done" } as Record<
					string,
					string
				>
			)[title];
			await expect(link).toHaveAccessibleName(
				new RegExp(
					`^${title}${state === "done" ? " ?, Done" : state === "started" ? " ?, In progress" : ""}$`,
				),
			);
			if (state) await expect(link).toHaveAttribute("data-progress", state);
			else await expect(link).not.toHaveAttribute("data-progress");
			const marker = await link.evaluate((node) => ({
				content: getComputedStyle(node, "::before").content,
				border: getComputedStyle(node, "::before").borderTopStyle,
			}));
			const ticked = state === "done" && title !== "Short page";
			expect(marker.content).toMatch(ticked ? /^"✓"/ : /^counter\(praxity-step\)/);
			expect(marker.border).toBe(state === "started" && title !== "Short page" ? "dashed" : "none");
		}
		const current = sidebar.locator('a[aria-current="page"]');
		await expect(current).toHaveAccessibleName(/^Short page/);
		await expect(current).toHaveAttribute("data-progress", "started");
		const fill = (link: Locator) =>
			link.evaluate((node) => getComputedStyle(node, "::before").backgroundColor);
		expect(await fill(current)).not.toBe("rgba(0, 0, 0, 0)");
		expect(await fill(current)).not.toBe(await fill(links.nth(2)));

		await fold.click();
		await expect(page.locator("body")).not.toHaveClass(/\bpraxity-sidebar-collapsed\b/);
		await expect(fold).toBeFocused();
		await expect(fold).toHaveAccessibleName("Collapse sidebar");
		expect(await sidebar.evaluate((element) => element.getBoundingClientRect().width)).toBe(260);
	});

	test("forced colours draw every page number and mark the current page", async ({ page }) => {
		await page.emulateMedia({ forcedColors: "active" });
		await open(page, "short-page");
		await seedPageProgress(page, { "Long page": "done" });
		await page.reload();
		await waitForHydration(page);
		await foldOutline(page);
		const links = page.locator("#course-nav-sidebar a[data-page-id]");
		await expect(links).toHaveCount(pageTitles.length);
		const edges: string[] = [];
		for (const [index, title] of pageTitles.entries()) {
			const box = await links.nth(index).boundingBox();
			if (!box) throw new Error(`Missing ${title} in the strip`);
			const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
			const number = await drawnText(
				page,
				{ x: middle.x - 11, y: middle.y },
				{ x: middle.x - 4, y: middle.y - 6, width: 8, height: 12 },
			);
			expect(number.surfaceShare, `${title}: the number sits on its square`).toBeGreaterThan(0.2);
			expect(number.contrast, `${title}: the number against its square`).toBeGreaterThanOrEqual(
				4.5,
			);
			const edge = await drawnText(
				page,
				{ x: middle.x - 14, y: middle.y },
				{ x: middle.x - 11, y: middle.y, width: 1, height: 1 },
			);
			if (edge.surface !== number.surface) edges.push(title);
		}
		if (!(await forcedPalette(page)))
			await expectForcedEmulationInert(page, [{ locator: links, pseudo: "::before" }]);
		else expect(edges).toEqual(["Short page"]);
	});

	test("a reload keeps the fold and the page does not shift on load", async ({ page }) => {
		await open(page, "short-page");
		await foldOutline(page);
		await page.addInitScript(() => {
			const record = () => {
				const column = document.getElementById("praxity-page-nav");
				if (!column) {
					requestAnimationFrame(record);
					return;
				}
				(window as unknown as { firstPaint?: number[] }).firstPaint = [
					column.getBoundingClientRect().left,
					document.getElementById("course-nav-sidebar")?.getBoundingClientRect().width ?? -1,
				];
			};
			requestAnimationFrame(record);
		});
		await page.reload();
		await waitForHydration(page);
		await expect(page.locator("body")).toHaveClass(/\bpraxity-sidebar-collapsed\b/);
		const geometry = await page.evaluate(() => ({
			first: (window as unknown as { firstPaint?: number[] }).firstPaint,
			loaded: [
				document.getElementById("praxity-page-nav")?.getBoundingClientRect().left,
				document.getElementById("course-nav-sidebar")?.getBoundingClientRect().width,
			],
		}));
		expect(geometry.loaded).toEqual([44, 44]);
		expect(geometry.first).toEqual(geometry.loaded);
	});
});

test("the outline header never covers the focused link in a short window", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 800 });
	await open(page, "short-page");
	await applyTextSpacing(page);
	const header = page.locator(".praxity-native-sidebar-header");
	await header.locator(".praxity-sidebar-title").evaluate((title) => {
		title.textContent = "Preparing and running a community meeting with several partner groups";
	});
	await expect(header).toHaveCSS("position", "sticky");
	await page.setViewportSize({ width: 320, height: 256 });
	await page.locator("#praxity-page-nav [data-nav-menu-toggle]").click();
	const current = page.locator('#course-nav-sidebar a[aria-current="page"]');
	await expect(current).toBeFocused();
	await expect
		.poll(() =>
			current.evaluate((link) => {
				const { left, right, top, bottom } = link.getBoundingClientRect();
				return [
					[left + 2, top + 2],
					[right - 2, top + 2],
					[left + 2, bottom - 2],
					[right - 2, bottom - 2],
				].every(([x, y]) => link.contains(document.elementFromPoint(x, y)));
			}),
		)
		.toBe(true);
	const close = page.locator("[data-nav-menu-close]");
	await close.focus();
	await expect(close).toBeInViewport({ ratio: 1 });
});

test("the outline sits beside the page from 1024 pixels and opens as a panel below", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1023, height: 800 });
	await open(page, "short-page");
	const sidebar = page.locator("#course-nav-sidebar");
	const toggle = page.getByRole("button", { name: "2 of 4, course outline" });
	await expect(page.locator(".praxity-top-bar [data-nav-menu-toggle]")).toHaveCount(0);
	await expect(page.locator(".praxity-pages-position")).toBeHidden();
	await expect(sidebar).toHaveAttribute("inert");
	await expect(page.locator("#course-nav-sidebar [data-sidebar-collapse]")).toBeHidden();
	expect(await sidebar.evaluate((nav) => nav.getBoundingClientRect().right)).toBeLessThanOrEqual(0);
	await toggle.click();
	await expect(sidebar.locator('a[aria-current="page"]')).toBeFocused();
	await page.keyboard.press("Escape");
	await expect(toggle).toBeFocused();

	await page.setViewportSize({ width: 1024, height: 800 });
	await expect(sidebar).not.toHaveAttribute("inert");
	await expect(toggle).toBeHidden();
	await expect(page.locator("#praxity-page-nav .praxity-pages-position")).toHaveText("Page 2 of 4");
	await expect(page.locator("#praxity-page-nav .praxity-pages-position")).toBeVisible();
	await expect(page.locator("#course-nav-sidebar [data-sidebar-collapse]")).toBeVisible();
	await expect.poll(() => sidebar.evaluate((nav) => nav.getBoundingClientRect().right)).toBe(260);
});

for (const [width, height] of [
	[390, 844],
	[320, 640],
]) {
	test(`the "2 of 4" counter in the bar opens the outline at ${width}x${height}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await open(page, "short-page");
		const toggles = page.locator("[data-nav-menu-toggle]");
		await expect(toggles).toHaveCount(1);
		const toggle = page.locator("#praxity-page-nav").getByRole("button", {
			name: "2 of 4, course outline",
		});
		await expect(toggle).toBeVisible();
		await expect(toggle).toHaveText("2 of 4");
		await expect(toggle).toHaveAttribute("aria-controls", "course-nav-sidebar");
		await expect(toggle).toHaveAttribute("aria-expanded", "false");
		await expect(page.locator(".praxity-pages-position")).toBeHidden();
		const box = await toggle.boundingBox();
		expect(box?.height).toBeGreaterThanOrEqual(44);
		expect(box?.width).toBeGreaterThanOrEqual(44);

		await toggle.click();
		await expect(toggle).toHaveAttribute("aria-expanded", "true");
		const current = page.locator('#course-nav-sidebar a[aria-current="page"]');
		await expect(current).toBeFocused();
		await expect(current).toHaveAccessibleName(/^Short page/);
		await page.keyboard.press("Escape");
		await expect(toggle).toBeFocused();
		await expect(toggle).toHaveAttribute("aria-expanded", "false");
		await expect(page.locator("#course-nav-sidebar")).toHaveAttribute("inert");
	});
}

for (const [width, height] of [
	[390, 844],
	[320, 640],
	[1024, 600],
	[1440, 900],
] as const)
	test(`the bar keeps Previous, the page number and Next on one row at ${width}x${height}`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height });
		await open(page, "short-page");
		const bar = page.locator("#praxity-page-nav");
		expect((await bar.boundingBox())?.height).toBeLessThanOrEqual(60);
		const items = await bar
			.locator(
				".praxity-nav-prev, .praxity-steps-outline-toggle, .praxity-pages-position, .praxity-nav-next",
			)
			.evaluateAll((elements) =>
				elements
					.filter((element) => element.getClientRects().length)
					.map((element) => {
						const box = element.getBoundingClientRect();
						return {
							name: element.classList.contains("praxity-nav-prev")
								? "previous"
								: element.classList.contains("praxity-nav-next")
									? "next"
									: "position",
							left: box.left,
							middle: box.top + box.height / 2,
						};
					}),
			);
		expect(items.map(({ name }) => name)).toEqual(["previous", "position", "next"]);
		expect(items.map(({ left }) => left)).toEqual(
			items.map(({ left }) => left).sort((a, b) => a - b),
		);
		for (const { middle } of items)
			expect(Math.abs(middle - (items[0]?.middle ?? 0))).toBeLessThan(2);
		for (const direction of ["prev", "next"]) {
			const link = bar.locator(`.praxity-nav-${direction}`);
			const title = link.locator(".praxity-pagination-title");
			expect((await title.boundingBox())?.width === 1).toBe(width < 480);
			const name = await title.textContent();
			expect(name).toBeTruthy();
			await expect(link).toHaveAccessibleName(
				`${direction === "prev" ? "Previous" : "Next"} ${name}`,
			);
		}
		await bar.locator(".praxity-pagination-title").evaluateAll((titles) => {
			for (const title of titles)
				title.textContent =
					"Distinguish the facts, opinions and interpretations before preparing your conversation";
		});
		expect(
			(await bar.boundingBox())?.height,
			"a long page name stays on one line",
		).toBeLessThanOrEqual(60);
	});

async function openLessonPage(page: Page, route: string, index: number) {
	await page.goto(`${readTestEnv().url}/${route}/index.html`);
	await page.waitForSelector("#praxity-config", { state: "attached" });
	const pages: Array<{ slug: string }> = await page
		.locator("#praxity-config")
		.evaluate((element) => JSON.parse(element.textContent ?? "{}").pages);
	const target = pages[index];
	if (!target) throw new Error(`No page ${index} in ${route}`);
	await page.goto(`${readTestEnv().url}/${route}/${target.slug}.html`);
	await waitForHydration(page);
	await expect(page.locator("body")).toHaveClass(/\bpraxity-layout-steps\b/);
}

for (const width of [768, 1024, 1440])
	for (const [index, direction] of [
		[1, "next"],
		[2, "prev"],
	] as const)
		test(`a long lesson name on ${direction} keeps the bar on one row at ${width}px`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 600 });
			await openLessonPage(page, "steps-lessons", index);
			const label = page.locator(
				`#praxity-page-nav .praxity-nav-${direction} .praxity-nav-label-full`,
			);
			await expect(label).toHaveAttribute("title", (await label.textContent()) ?? "");
			await label.evaluate((element) => {
				element.textContent =
					"Next: Distinguish the facts, opinions and interpretations before preparing your conversation";
			});
			expect((await page.locator("#praxity-page-nav").boundingBox())?.height).toBeLessThanOrEqual(
				60,
			);
		});

for (const width of [360, 390])
	test(`the bar keeps one row with Larger text at ${width}px`, async ({ page }) => {
		await page.setViewportSize({ width, height: 844 });
		await open(page, "short-page");
		await page.getByRole("button", { name: "Larger text" }).click();
		await expect(page.locator("html")).toHaveCSS("font-size", "20px");
		expect((await page.locator("#praxity-page-nav").boundingBox())?.height).toBeLessThanOrEqual(75);
		await applyTextSpacing(page);
		expect((await page.locator("#praxity-page-nav").boundingBox())?.height).toBeLessThanOrEqual(75);
	});

for (const width of [360, 480])
	test(`French labels and the page number fit with Larger text and wide spacing at ${width}px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 844 });
		await open(page, "short-page");
		await page.getByRole("button", { name: "Larger text" }).click();
		await applyTextSpacing(page);
		const spilled = await page.locator("#praxity-page-nav").evaluate((bar) => {
			const parts = [
				[".praxity-nav-prev", "Précédent "],
				[".praxity-steps-outline-toggle", "Page 10 sur 12"],
				[".praxity-nav-next", "Suivant "],
			].map(([selector, text]) => {
				const element = bar.querySelector<HTMLElement>(selector);
				if (!element?.firstChild) throw new Error(`No ${selector}`);
				if (selector === ".praxity-steps-outline-toggle") element.textContent = text;
				else element.firstChild.textContent = text;
				return element;
			});
			return parts
				.filter(
					(element) =>
						element.scrollWidth > element.clientWidth + 1 ||
						element.scrollHeight > element.clientHeight + 1,
				)
				.map((element) => element.className);
		});
		expect(spilled).toEqual([]);
	});

test.describe("folded steps outline in a two-lesson course", () => {
	test.beforeEach(async ({ page }) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await openLessonPage(page, "steps-lessons", 3);
	});

	test("the outline header counts done pages across both lessons", async ({ page }) => {
		const meta = page.locator(".praxity-native-sidebar-meta");
		await expect(meta).toHaveText(["0 of 4 pages done", "~1 min"]);
		await seedPageProgress(page, {
			[`${STEPS_LESSONS[0]} step 1`]: "done",
			[`${STEPS_LESSONS[0]} step 2`]: "started",
			[`${STEPS_LESSONS[1]} step 1`]: "done",
		});
		await page.reload();
		await waitForHydration(page);
		await expect(meta).toHaveText(["2 of 4 pages done", "~1 min"]);
	});

	test("numbers the current lesson's pages from 1, like the bar", async ({ page }) => {
		await expect(page.locator(".praxity-pages-position")).toHaveText("Page 2 of 2");
		await foldOutline(page);
		const sidebar = page.locator("#course-nav-sidebar");
		for (const row of await sidebar.locator(".praxity-native-module > a").all())
			await expect(row).toBeHidden();
		const steps = sidebar.locator("a[data-page-id]");
		await expect(steps).toHaveCount(2);
		for (const [index, step] of (await steps.all()).entries()) {
			await expect(step).toBeVisible();
			await expect(step).toHaveAccessibleName(
				new RegExp(`^${STEPS_LESSONS[1]} step ${index + 1}( ?, (In progress|Done))?$`),
			);
			expect(
				await step.evaluate((node) => ({
					reset: getComputedStyle(node.closest("ol") as Element).counterReset,
					increment: getComputedStyle(node).counterIncrement,
					marker: getComputedStyle(node, "::before").content,
				})),
			).toEqual({
				reset: "praxity-step 0",
				increment: "praxity-step 1",
				marker: expect.stringMatching(/^counter\(praxity-step\)/),
			});
		}
		await expect(steps.nth(1)).toHaveAttribute("aria-current", "page");
	});

	test("[ moves focus to the fold button only when folding hides the focused link", async ({
		page,
	}) => {
		const sidebar = page.locator("#course-nav-sidebar");
		const fold = sidebar.locator("[data-sidebar-collapse]");
		const glossary = sidebar.locator("[data-nav-utility]").first();
		await glossary.focus();
		await page.keyboard.press("[");
		await expect(page.locator("body")).toHaveClass(/\bpraxity-sidebar-collapsed\b/);
		await expect(glossary).toBeHidden();
		await expect(fold).toBeFocused();

		await page.keyboard.press("[");
		await expect(page.locator("body")).not.toHaveClass(/\bpraxity-sidebar-collapsed\b/);
		const current = sidebar.locator('a[aria-current="page"]');
		await current.focus();
		await page.keyboard.press("[");
		await expect(page.locator("body")).toHaveClass(/\bpraxity-sidebar-collapsed\b/);
		await expect(current).toBeFocused();
	});
});

for (const width of [767, 768, 1023]) {
	test(`with the top bar off, the menu button opens the outline at ${width} pixels`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 800 });
		await openLessonPage(page, "steps-lessons-no-top-bar", 0);
		const toggle = page.locator("[data-nav-menu-toggle]");
		await expect(toggle).toBeVisible();
		await expect(toggle).toHaveText("1 of 2");
		await expect(page.locator("#praxity-page-nav [data-nav-menu-toggle]")).toBeVisible();
		await toggle.click();
		await expect(page.locator('#course-nav-sidebar a[aria-current="page"]')).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(toggle).toBeFocused();
		await expect(page.locator("#course-nav-sidebar")).toHaveAttribute("inert");
	});
}
