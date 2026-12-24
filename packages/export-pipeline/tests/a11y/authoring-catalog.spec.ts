import { expect, test } from "@playwright/test";
import {
	AUTHORING_CATALOG,
	AUTHORING_VISUAL_CASES,
	catalogSlug,
	visualCaseSlug,
} from "../fixtures/authoring-catalog";
import { readTestEnv } from "./helpers";

for (const serialized of [false, true]) {
	for (const mode of ["full", "no-js"] as const) {
		test.describe(`hotspot ${serialized ? "saved" : "heading"} ${mode}`, () => {
			test.use({ javaScriptEnabled: mode !== "no-js" });
			test("retains a real learner question and named response group", async ({ page }) => {
				await page.goto(
					`${readTestEnv().url}/authoring-catalog/${catalogSlug("hotspot", serialized)}.html`,
				);
				const block = page.locator('[data-block-type="assessment"]');
				if (mode === "full") await expect(block).toHaveAttribute("data-hydrated", "");
				await expect(block.locator(".praxity-assessment-stem")).toContainText(
					"Select the relevant areas on the image.",
				);
				await expect(
					block.getByRole("group", { name: /^Select the relevant areas on the image\./ }),
				).toBeVisible();
				await expect(block).not.toContainText("No question text");
				await expect(block.locator(".praxity-required-indicator")).toHaveText("Required");
				await expect(block.getByRole("button", { name: "Correct area", exact: true })).toBeEnabled({
					enabled: mode === "full",
				});
			});
		});
	}
}

test("equation starter renders one visible named MathML expression", async ({ page }) => {
	await page.goto(`${readTestEnv().url}/authoring-catalog/${catalogSlug("equation")}.html`);
	const block = page.locator('[data-block-type="equation"]');
	await expect(block.locator("math")).toHaveCount(1);
	await expect(block.locator("math")).toBeVisible();
	await expect(block.locator(".katex-html")).toHaveCount(0);
	await expect(block.locator('[role="math"]')).toHaveAttribute("aria-label", /.+/);
});

for (const keyword of ["card", "columns", "comparison", "sequence", "tabs", "accordion"]) {
	test(`${keyword} stays inside the content area`, async ({ page }) => {
		const entry = AUTHORING_CATALOG.find((item) => item.keyword === keyword);
		if (!entry) throw new Error(`Missing ${keyword} catalog entry`);
		await page.goto(`${readTestEnv().url}/authoring-catalog/${catalogSlug(keyword)}.html`);
		const block = page.locator(`[data-block-type="${entry.type}"]`).first();
		await block.scrollIntoViewIfNeeded();
		const bounds = await block.evaluate((element) => {
			const parent = element.parentElement;
			if (!parent) throw new Error("Block has no content parent");
			const style = getComputedStyle(parent);
			const area = parent.getBoundingClientRect();
			const rect = element.getBoundingClientRect();
			return {
				left: rect.left,
				right: rect.right,
				start: area.left + Number.parseFloat(style.paddingLeft),
				end: area.right - Number.parseFloat(style.paddingRight),
				overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
			};
		});
		expect(bounds.left).toBeGreaterThanOrEqual(bounds.start - 1);
		expect(bounds.right).toBeLessThanOrEqual(bounds.end + 1);
		expect(bounds.overflow).toBeLessThanOrEqual(1);
	});
}

test("matrix starter works by keyboard after hydration", async ({ page }) => {
	await page.goto(`${readTestEnv().url}/authoring-catalog/${catalogSlug("matrix")}.html`);
	const block = page.locator('[data-block-type="assessment"]');
	await block.scrollIntoViewIfNeeded();
	await expect(block).toHaveAttribute("data-hydrated", "");
	const radio = block.getByRole("radio", { name: "Using the first skill: Not confident" });
	await radio.focus();
	await page.keyboard.press("Space");
	await expect(radio).toBeChecked();
});

test("matching starter opens its choices after hydration", async ({ page }) => {
	await page.goto(`${readTestEnv().url}/authoring-catalog/${catalogSlug("match")}.html`);
	const block = page.locator('[data-block-type="assessment"]');
	await block.scrollIntoViewIfNeeded();
	await expect(block).toHaveAttribute("data-hydrated", "");
	const input = block.getByRole("combobox").first();
	await input.click();
	await page.getByRole("option", { name: "Right item 1", exact: true }).click();
	await expect(input).toHaveValue("Right item 1");
});

for (const entry of AUTHORING_CATALOG.filter((entry) => entry.type === "assessment")) {
	test(`${entry.keyword}: assessment looks the same before and after its script loads`, async ({
		page,
	}) => {
		const url = `${readTestEnv().url}/authoring-catalog/${catalogSlug(entry.keyword)}.html`;
		const appearances = [];
		const bodies = [];
		let releaseLoader = () => {};
		const loaderGate = new Promise<void>((resolve) => {
			releaseLoader = resolve;
		});
		await page.route("**/island-loader-*.js", async (route) => {
			await loaderGate;
			await route.continue();
		});
		for (const beforeLoad of [true, false]) {
			if (!beforeLoad) releaseLoader();
			await page.goto(url, { waitUntil: beforeLoad ? "commit" : "load" });
			const block = page.locator('[data-island="assessment"]');
			await expect(block).toBeVisible();
			await block.scrollIntoViewIfNeeded();
			if (beforeLoad) {
				await page.waitForFunction(
					() =>
						document.readyState !== "loading" &&
						Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).every(
							(link) => link.sheet !== null,
						),
				);
			} else {
				await expect(block).toHaveAttribute("data-hydrated", "");
			}
			const card = block.locator(".praxity-block-assessment:not(.praxity-block)");
			await expect(card).toBeVisible();
			appearances.push(
				await card.evaluate((node) => {
					const style = getComputedStyle(node);
					const stem = node.querySelector(".praxity-assessment-stem");
					if (!stem) throw new Error("Assessment heading missing");
					const headingStyle = getComputedStyle(stem);
					const input = node.querySelector('textarea, input[type="text"], input[type="number"]');
					const inputStyle = input ? getComputedStyle(input) : null;
					const points = node.querySelector(".praxity-assessment-points");
					const pointsStyle = points ? getComputedStyle(points) : null;
					return {
						border: style.border,
						borderRadius: style.borderRadius,
						background: style.backgroundColor,
						padding: style.padding,
						fontFamily: style.fontFamily,
						points: pointsStyle ? [pointsStyle.fontSize, pointsStyle.lineHeight] : null,
						heading: {
							tag: stem.tagName,
							fontSize: headingStyle.fontSize,
							fontWeight: headingStyle.fontWeight,
							lineHeight: headingStyle.lineHeight,
						},
						required: node.querySelectorAll(".praxity-required-indicator").length,
						input: inputStyle
							? {
									border: inputStyle.border,
									borderRadius: inputStyle.borderRadius,
									padding: inputStyle.padding,
									fontSize: inputStyle.fontSize,
									lineHeight: inputStyle.lineHeight,
								}
							: null,
					};
				}),
			);
			if (["matrix", "categorize", "order"].includes(entry.keyword)) {
				await page.evaluate(async () => {
					const loading = Array.from(document.fonts).filter((font) => font.status === "loading");
					await Promise.all(loading.map((font) => font.loaded));
				});
				bodies.push(
					await card.evaluate((node) => {
						(node as HTMLElement).style.width = "700px";
						(node as HTMLElement).style.maxWidth = "none";
						return Array.from(
							node.querySelectorAll(
								"table, thead th, tbody th, tbody td, .praxity-order-item, .praxity-order-position, .praxity-order-controls",
							),
						).map((element) => {
							const style = getComputedStyle(element);
							const bounds = element.getBoundingClientRect();
							return {
								width: Math.round(bounds.width),
								height: Math.round(bounds.height),
								padding: style.padding,
								borderInline: element.matches("th, td")
									? [
											style.borderInlineStartWidth,
											style.borderInlineStartStyle,
											style.borderInlineStartColor,
											style.borderInlineEndWidth,
											style.borderInlineEndStyle,
											style.borderInlineEndColor,
										]
									: null,
								background: style.backgroundColor,
								fontSize: style.fontSize,
								fontFamily: style.fontFamily,
								fontWeight: style.fontWeight,
							};
						});
					}),
				);
			}
			if (beforeLoad) await expect(block).not.toHaveAttribute("data-hydrated");
		}
		expect(appearances[0]).toEqual(appearances[1]);
		if (bodies.length) {
			expect(bodies[0].length).toBeGreaterThan(0);
			expect(bodies[0]).toEqual(bodies[1]);
		}
		expect(appearances[0].border).toMatch(/^1px solid /);
		expect(appearances[0].background).not.toBe("rgba(0, 0, 0, 0)");
		expect(Number.parseFloat(appearances[0].padding)).toBeGreaterThan(0);
	});
}

for (const entry of AUTHORING_VISUAL_CASES) {
	test.describe(() => {
		test.use({ javaScriptEnabled: entry.parameter !== "transition" });
		test(`${entry.keyword} ${entry.parameter} respects the current compiled appearance`, async ({
			page,
		}) => {
			const appearances: Record<
				string,
				{
					background: string;
					border: string;
					shadow: string;
					size: string;
					transform: string;
					opacity: string;
					transition: string;
				}
			> = {};
			for (const value of entry.values) {
				await page.goto(
					`${readTestEnv().url}/authoring-catalog/${visualCaseSlug(entry.keyword, entry.parameter, value)}.html`,
				);
				const target = page.locator(entry.selector).first();
				await expect(target).toHaveCount(1);
				appearances[value] = await target.evaluate((element) => {
					const style = getComputedStyle(element);
					return {
						background: style.backgroundColor,
						border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
						shadow: style.boxShadow,
						size: style.fontSize,
						transform: style.transform,
						opacity: style.opacity,
						transition: style.transitionDuration,
					};
				});
			}
			if (entry.keyword === "note") {
				for (const appearance of Object.values(appearances)) {
					expect(appearance.background).toBe("rgba(0, 0, 0, 0)");
					expect(appearance.border).toMatch(/^1px solid /);
					expect(appearance.shadow).toBe("none");
					expect(appearance.size).toBe("19px");
				}
			} else if (entry.keyword === "stats") {
				for (const appearance of Object.values(appearances)) {
					expect(appearance.size).toBe("22px");
					expect(appearance.background).toBe("rgba(0, 0, 0, 0)");
					expect(appearance.shadow).toBe("none");
				}
			} else if (entry.keyword === "card" && ["style", "shadow"].includes(entry.parameter)) {
				expect(
					new Set(Object.values(appearances).map((appearance) => JSON.stringify(appearance))).size,
				).toBe(1);
			} else if (entry.parameter === "shadow") {
				expect(appearances.none.shadow).toBe("none");
				expect(appearances.subtle.shadow).not.toBe("none");
				expect(appearances.elevated.shadow).not.toBe(appearances.subtle.shadow);
			} else if (entry.parameter === "transition") {
				for (const appearance of Object.values(appearances)) {
					expect(appearance.transition).toBe("0s");
					expect(appearance.opacity).toBe("1");
					expect(appearance.transform).toBe("none");
				}
			} else {
				const signatures = Object.values(appearances).map(
					({ background, border }) => `${background};${border}`,
				);
				expect(new Set(signatures).size).toBe(entry.values.length);
			}
		});
	});
}

test.describe("JavaScript unavailable", () => {
	test.use({ javaScriptEnabled: false });
	test("retains the matrix question, rows, choices, and fallback explanation", async ({ page }) => {
		await page.goto(`${readTestEnv().url}/authoring-catalog/${catalogSlug("matrix")}.html`);
		const block = page.locator('[data-block-type="assessment"]');
		await expect(block).toContainText("How confident are you?");
		await expect(block.getByRole("rowheader", { name: "Using the first skill" })).toBeVisible();
		await expect(block.getByRole("radio")).toHaveCount(6);
		await expect(block.getByRole("radio").first()).toBeDisabled();
		await expect(block.locator("noscript")).toBeVisible();
		await expect(block).not.toHaveAttribute("data-hydrated", "");
	});
});
