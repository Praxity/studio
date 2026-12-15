import { expect, test } from "@playwright/test";
import { readLesson } from "@praxity/grammar";
import { publishedCourseServer } from "../fixtures/published-course-server";

const labels = [
	"bartholomew.fitzgerald@northwind-industries-holdings.example.com",
	"Paramètres de confidentialité et de sécurité pour les équipes internationales de Platform Infrastructure",
	"J",
	"王秀英",
	"نور الهدى عبد الرحمن",
	"👩🏽‍💻 Priya",
];

for (const locale of ["en", "fr"]) {
	for (const hydrated of [false, true]) {
		test.describe(`${locale}, ${hydrated ? "hydrated" : "native"}`, () => {
			test.use({ javaScriptEnabled: hydrated });
			let fixture: Awaited<ReturnType<typeof publishedCourseServer>>;
			test.beforeAll(async () => {
				const source = [3, 60]
					.map(
						(count) =>
							`# Checklist ${count}\n\n::: checklist\n${Array.from({ length: count }, (_, i) => `- [ ] ${labels[i % labels.length]}`).join("\n")}\n:::\n`,
					)
					.join("\n");
				fixture = await publishedCourseServer({
					id: "checklist-reflow",
					title: "Checklists",
					sourceLocale: locale,
					content: readLesson(source).pages,
				});
			});
			test.afterAll(async () => {
				await fixture?.close();
			});
			for (const width of [320, 1280]) {
				test(`long checklist labels do not overflow at ${width}px`, async ({ page }) => {
					await page.setViewportSize({ width, height: 900 });
					for (const count of [3, 60]) {
						await page.goto(`${fixture.url}/checklist-${count}.html`);
						const items = page.locator("[data-checklist-item]");
						await expect(items).toHaveCount(count);
						if (hydrated)
							await expect(page.locator('[data-island="checklist"]')).toHaveAttribute(
								"data-hydrated",
								"",
							);
						if (hydrated) await page.evaluate(() => document.fonts.ready);
						expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
						for (const item of await items.all()) {
							const checkbox = await item.getByRole("checkbox").boundingBox();
							expect(checkbox).not.toBeNull();
							if (!checkbox) throw new Error("Missing checkbox bounds");
							expect(checkbox.x).toBeGreaterThanOrEqual(0);
							expect(checkbox.x + checkbox.width).toBeLessThanOrEqual(width);
						}
					}
				});
			}
		});
	}
}

const formatted =
	"Download the [files check pack (zip)](assets/packs/x.zip), run `npm test` in the **`site`** folder and *then* unzip it before the session starts.";
const formattedName =
	"Download the files check pack (zip), run npm test in the site folder and then unzip it before the session starts.";

test.describe("checklist items with inline formatting", () => {
	let fixture: Awaited<ReturnType<typeof publishedCourseServer>>;
	test.beforeAll(async () => {
		fixture = await publishedCourseServer({
			id: "checklist-inline",
			title: "Checklists",
			sourceLocale: "en",
			content: readLesson(`# Formatted\n\n::: checklist\n- [ ] ${formatted}\n:::\n`).pages,
		});
	});
	test.afterAll(async () => {
		await fixture?.close();
	});
	for (const condition of [
		{ name: "320px", width: 320, rtl: false, large: false },
		{ name: "1280px", width: 1280, rtl: false, large: false },
		{ name: "RTL at 320px", width: 320, rtl: true, large: false },
		{ name: "large text at 320px", width: 320, rtl: false, large: true },
	]) {
		test(`read as one wrapping line of text at ${condition.name}`, async ({ page }) => {
			await page.setViewportSize({ width: condition.width, height: 900 });
			await page.addInitScript(({ large, rtl }) => {
				localStorage.setItem(
					"praxity-a11y",
					JSON.stringify({ textSize: large ? "large" : "default", focusChoice: false }),
				);
				if (rtl)
					document.addEventListener("DOMContentLoaded", () => {
						document.documentElement.dir = "rtl";
					});
			}, condition);
			await page.goto(`${fixture.url}/formatted.html`);
			await expect(page.locator('[data-island="checklist"]')).toHaveAttribute("data-hydrated", "");
			await page.evaluate(() => document.fonts.ready);
			const item = page.locator("[data-checklist-item]");
			const checkbox = item.getByRole("checkbox", { name: formattedName, exact: true });
			await expect(checkbox).toBeVisible();
			await expect(item.getByRole("link", { name: "files check pack (zip)" })).toHaveAttribute(
				"href",
				"assets/packs/x.zip",
			);
			const text = item.locator(".praxity-checklist-label");
			expect(
				await text
					.locator("*")
					.evaluateAll((elements) =>
						elements.map((element) => `${element.tagName} ${getComputedStyle(element).display}`),
					),
			).toEqual(["A inline", "CODE inline", "STRONG inline", "CODE inline", "EM inline"]);
			const lines = await text.evaluate((element) => {
				const range = document.createRange();
				range.selectNodeContents(element);
				return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
			});
			expect(lines).toBeGreaterThan(1);
			const box = await text.boundingBox();
			const control = await checkbox.boundingBox();
			if (!box || !control) throw new Error("Missing checklist bounds");
			if (condition.rtl) expect(control.x).toBeGreaterThanOrEqual(box.x + box.width - 0.5);
			else expect(control.x + control.width).toBeLessThanOrEqual(box.x + 0.5);
			expect(await text.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
				true,
			);
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(condition.width);
		});
	}
});
