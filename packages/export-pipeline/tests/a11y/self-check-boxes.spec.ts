import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";
import { readLesson, readSelfCheckContent } from "@praxity/grammar";
import AdmZip from "adm-zip";
import { compileCourse, deployCourse, selfCheckContentInput } from "../../src/build";
import { expectForcedEmulationInert, forcedPalette } from "../focus-assertions";
import { choiceCentres } from "./choice-centres";
import { computedContrast } from "./contrast-helpers";

const source = `# Practice

::: self-check Explain how you would store the ladder. {name=ladder}
model: Fold it, lock it and keep it dry.
:: Fold it
missed: Say that you fold it.
:: Lock it to the wall so that nobody who hasn't had the training can take it down and climb it while the shop is closed
missed: Say that you lock it.
:::
`;
const modes = ["light", "dark"] as const;
let directory: string;
const pages = {} as Record<(typeof modes)[number], string>;

test.beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), "self-check-boxes-"));
	const read = readLesson(source);
	expect(read.errors).toEqual([]);
	for (const colorMode of modes) {
		const artifact = await compileCourse({
			id: `self-check-boxes-${colorMode}`,
			title: "Ladders",
			sourceLocale: "en",
			colorMode,
			content: read.pages,
			selfCheckContents: read.blocks
				.filter((block) => block.type === "selfCheck")
				.map((block) => selfCheckContentInput(block.id, readSelfCheckContent(read, block.id))),
		});
		try {
			new AdmZip((await deployCourse(artifact, { format: "html" })).zip).extractAllTo(
				join(directory, colorMode),
			);
			pages[colorMode] = join(directory, colorMode, `${artifact.manifest.pages[0].slug}.html`);
		} finally {
			await artifact.dispose();
		}
	}
});
test.afterAll(() => rm(directory, { recursive: true, force: true }));

for (const mode of modes)
	test(`an empty self-check box stands out from the page and sits on the first line, ${mode}`, async ({
		page,
	}) => {
		await page.goto(pathToFileURL(pages[mode]).href);
		await expect(page.locator("html")).toHaveAttribute("data-praxity-mode", mode);
		const activity = page.locator("[data-self-check]");
		await activity.locator("textarea").fill("I fold it.");
		await activity.locator('[data-self-check-action="check"]').click();
		const boxes = activity.getByRole("checkbox");
		await expect(boxes).toHaveCount(2);
		const box = boxes.first();

		await expect(box).not.toBeChecked();
		await expect(box).toHaveCSS("appearance", "none");
		await expect(box).toHaveCSS("border-top-style", "solid");
		await expect(box).toHaveCSS("border-top-width", "2px");
		expect(await computedContrast(box, "borderTopColor", false)).toBeGreaterThanOrEqual(3);
		expect(await computedContrast(box, "borderTopColor")).toBeGreaterThanOrEqual(3);

		await page.keyboard.press("Tab");
		await box.focus();
		await expect(box).toHaveCSS("outline-style", "solid");
		const room = await box.evaluate((node) => {
			const clip = node.closest(".praxity-reveal-clip");
			if (!clip) throw new Error("Missing clipping container");
			const style = getComputedStyle(node);
			return {
				start: node.getBoundingClientRect().left - clip.getBoundingClientRect().left,
				ring: Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset),
			};
		});
		expect(room.ring).toBeGreaterThan(0);
		expect(room.start, "the focus ring isn't cut off").toBeGreaterThanOrEqual(room.ring);
		await page.keyboard.press("Space");
		await expect(box).toBeChecked();
		await expect(box).toHaveCSS("print-color-adjust", "exact");
		expect(await box.evaluate((node) => getComputedStyle(node, "::after").opacity)).toBe("1");
		expect(await computedContrast(box, "backgroundColor", false)).toBeGreaterThanOrEqual(3);
		expect(await computedContrast(box, "borderTopColor", true, "::after")).toBeGreaterThanOrEqual(
			3,
		);

		const rows = activity.locator("[data-self-check-parts] label");
		for (const width of [1280, 320]) {
			await page.setViewportSize({ width, height: 900 });
			const [short, long] = await choiceCentres(rows);
			expect(short.lines, `${width}px: the short part is one line`).toBe(1);
			expect(long.lines, `${width}px: the long part wraps`).toBeGreaterThan(1);
			for (const { offsets, sizes, overflow } of [short, long]) {
				expect(Math.max(...offsets), `${width}px: ${offsets}`).toBeLessThanOrEqual(0.5);
				expect(sizes[2][0] / sizes[1][0], "the box grows with the text").toBeCloseTo(4 / 3, 2);
				expect(overflow).toBeLessThanOrEqual(0);
			}
		}
	});

test("the self-check title has a question's size, and Start over waits for an answer", async ({
	page,
}) => {
	await page.goto(pathToFileURL(pages.light).href);
	const activity = page.locator("[data-self-check]");
	const title = activity.locator(".praxity-assessment-stem");
	const size = await title.evaluate((element) => {
		const probe = document.createElement("span");
		probe.style.fontSize = "var(--type-h3)";
		element.parentElement?.append(probe);
		const { fontSize } = getComputedStyle(probe);
		probe.remove();
		return fontSize;
	});
	await expect(title).toHaveCSS("font-size", size);
	const startOver = activity.locator('[data-self-check-action="start-over"]');
	await expect(activity.locator('[data-self-check-action="check"]')).toBeVisible();
	await expect(startOver).toBeHidden();
	await activity.locator("textarea").fill("I fold it.");
	await activity.locator('[data-self-check-action="check"]').click();
	await expect(startOver).toBeVisible();
});

test("every self-check button has a border with forced colours", async ({ page }) => {
	await page.emulateMedia({ forcedColors: "active" });
	await page.goto(pathToFileURL(pages.light).href);
	const activity = page.locator("[data-self-check]");
	await activity.locator("textarea").fill("I fold it.");
	await activity.locator('[data-self-check-action="check"]').click();
	if (!(await forcedPalette(page))) {
		await expectForcedEmulationInert(page, [activity.locator("[data-self-check-action]")]);
		return;
	}
	for (const action of ["check", "show-feedback", "start-over"]) {
		const button = activity.locator(`[data-self-check-action="${action}"]`);
		await expect(button).toBeVisible();
		await expect(button).toHaveCSS("border-top-style", "solid");
		await expect(button).not.toHaveCSS("border-top-width", "0px");
		expect(await computedContrast(button, "borderTopColor", false), action).toBeGreaterThan(3);
	}
});
