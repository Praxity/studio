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
		{ name: "320px", width: 320, rtl: false, large: false, spacing: false },
		{ name: "1280px", width: 1280, rtl: false, large: false, spacing: false },
		{ name: "RTL at 320px", width: 320, rtl: true, large: false, spacing: false },
		{ name: "large text at 320px", width: 320, rtl: false, large: true, spacing: false },
		{ name: "text spacing at 320px", width: 320, rtl: false, large: false, spacing: true },
	]) {
		test(`read as one wrapping line of text at ${condition.name}`, async ({ page }) => {
			await page.setViewportSize({ width: condition.width, height: 900 });
			await page.addInitScript(({ large, rtl, spacing }) => {
				localStorage.setItem(
					"praxity-a11y",
					JSON.stringify({ textSize: large ? "large" : "default", focusChoice: false }),
				);
				if (rtl)
					document.addEventListener("DOMContentLoaded", () => {
						document.documentElement.dir = "rtl";
					});
				if (spacing)
					document.addEventListener("DOMContentLoaded", () => {
						const style = document.createElement("style");
						style.textContent =
							"* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }";
						document.head.append(style);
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
			const prose = await text.evaluate((element) => {
				const nodes: Text[] = [];
				const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
				while (walker.nextNode()) nodes.push(walker.currentNode as Text);
				const character = (node: Text, offset: number) => {
					const range = document.createRange();
					range.setStart(node, offset);
					range.setEnd(node, offset + 1);
					const rect = range.getBoundingClientRect();
					return { top: rect.top, bottom: rect.bottom };
				};
				const first = nodes[0];
				const last = nodes.at(-1);
				if (!first || !last) throw new Error("Missing checklist text");
				return { first: character(first, 0), last: character(last, last.data.length - 1) };
			});
			if (condition.width === 320)
				expect(prose.last.top).toBeGreaterThanOrEqual(prose.first.bottom);
			const box = await text.boundingBox();
			const control = await checkbox.boundingBox();
			if (!box || !control) throw new Error("Missing checklist bounds");
			const controlCentre = control.y + control.height / 2;
			expect(controlCentre).toBeGreaterThanOrEqual(prose.first.top);
			expect(controlCentre).toBeLessThanOrEqual(prose.first.bottom);
			if (condition.rtl) expect(control.x).toBeGreaterThanOrEqual(box.x + box.width - 0.5);
			else expect(control.x + control.width).toBeLessThanOrEqual(box.x + 0.5);
			expect(await text.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
				true,
			);
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(condition.width);
		});
	}
});
