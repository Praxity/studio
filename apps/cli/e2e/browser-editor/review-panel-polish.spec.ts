import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import type { ReviewAnchor } from "@praxity/review-share/review";
import { colorToHex, contrastRatio } from "@praxity/shared-blocks/color-math";
import { JSDOM } from "jsdom";
import { runPraxityCli } from "../../src/main/cli";
import { openReviewStore } from "../../src/main/studio/review-store";
import type { StudioServer } from "../../src/main/studio/server";
import { serializeNarrationSidecarV2 } from "../../src/shared/narration-sidecar";
import { narrationFixture } from "../../src/test-utils/narration-fixture";
import { expandCommentsName } from "./review-fixture";

const stem =
	"A grower moves seedlings from the cold frame to the open bed in late spring. Which check should come first before the move?";
const source = `---
title: Growing together
---
# Sort the seedlings

The greenhouse team sorts young plants by their growing needs. Each tray has a label showing when its seeds were planted.

Before moving a tray outdoors, compare the weather with the plants' needs. Keep a small notebook beside the greenhouse door to record observations.

::: choice ${stem} {dontKnow=false}
(x) Check the overnight forecast and harden off the young plants.
( ) Move every tray outside before checking the soil temperature.
( ) Water the leaves heavily and leave the roots completely dry.
( ) Remove all tray labels before deciding where plants should grow.
:::

# Water on a schedule

Check the soil each morning before watering the growing beds.
`;

for (const locale of ["en", "fr"] as const) {
	test.describe(`${locale} review panel polish`, () => {
		let root: string, url: string, projectDir: string, assetsDir: string, server: StudioServer;
		let threadId: string;
		let expandName: string;
		const courseManifest = `title: Greenhouse basics\nlang: ${locale}\ndesign:\n  navArchetype: sidebar\n  colorMode: auto\n  navEdgeArrows: true\nlessons: [beds.prax]\n`;
		const copy =
			locale === "fr"
				? {
						close: "Fermer les commentaires",
						choose: "Commenter…",
						pin: "Repère",
						whole: "Toute la page",
						next: "Suivant",
						title: "Commentaire sur toute la page",
						field: "Commentaire",
						current: "Page actuelle",
					}
				: {
						close: "Close comments",
						choose: "Comment on…",
						pin: "Pin",
						whole: "Whole page",
						next: "Next",
						title: "Comment on whole page",
						field: "Comment",
						current: "Current page",
					};

		test.beforeAll(async () => {
			root = await mkdtemp(
				join(process.env.PRAXITY_TEST_ARTIFACTS ?? tmpdir(), "review-panel-polish-"),
			);
			projectDir = join(root, "course");
			assetsDir = join(root, "assets");
			await mkdir(projectDir);
			await cp(resolve(import.meta.dirname, "../../resources/export-assets"), assetsDir, {
				recursive: true,
			});
			for (const file of ["review-comments.js", "review-comments.css"])
				await cp(
					resolve(import.meta.dirname, `../../../../packages/export-pipeline/template/${file}`),
					join(assetsDir, file),
				);
			await writeFile(join(projectDir, "course.yaml"), courseManifest);
			await writeFile(
				join(projectDir, "beds.prax"),
				source.replace("title: Growing together", `title: Growing together\nlang: ${locale}`),
			);
			await startServer();
			const response = await fetch(url);
			url = response.url;
			const parsed = new JSDOM(await response.text());
			const config = JSON.parse(
				parsed.window.document.querySelector("#praxity-review-config")?.textContent ?? "null",
			);
			const questionId = parsed.window.document
				.querySelector('[data-block-type="assessment"][data-node-id]')
				?.getAttribute("data-node-id");
			parsed.window.close();
			if (!questionId) throw new Error("Missing question identity");
			const store = await openReviewStore(projectDir);
			const reviewer = await store.principalFor("reviewer", "local-preview"),
				agent = await store.principalFor("author", "local-cli");
			const anchor: ReviewAnchor = {
				courseId: null,
				lessonId: config.page.lessonId,
				pageId: config.page.pageId,
				nodeId: null,
				blockId: null,
				revision: config.page.revision,
				quote: null,
				pin: null,
				tab: null,
				revealPath: [],
				cssPath: null,
				context: { pageTitle: "Predict the seedlings", targetLabel: null },
			};
			for (const [index, target] of [
				anchor,
				{
					...anchor,
					nodeId: questionId,
					context: { pageTitle: "Predict the seedlings", targetLabel: stem },
				},
				{
					...anchor,
					pageId: "removed-compost-page",
					context: { pageTitle: "Compost notes", targetLabel: null },
				},
			].entries()) {
				const created = await store.create(reviewer, {
					reviewId: store.reviewId,
					requestId: randomUUID(),
					anchor: target,
					body: [
						"Could we explain how to sort the trays?",
						"Keep the question beside its context.",
						"Keep these compost notes for the next planting.",
					][index],
				});
				if (!created.ok || !created.thread) throw new Error(JSON.stringify(created));
				if (index === 0) {
					threadId = created.thread.id;
					const replied = await store.reply(agent, {
						reviewId: store.reviewId,
						threadId,
						expectVersion: created.thread.version,
						requestId: randomUUID(),
						body: "I checked the sequence against our greenhouse notebook. The trays should stay together until we have compared their labels and checked the overnight forecast. We can add a short example showing how two growers share this work, then ask learners to explain their own choice. That will keep the instructions useful when the weather changes during the week.",
					});
					if (!replied.ok) throw new Error(JSON.stringify(replied));
				} else if (index === 1) {
					const resolved = await store.resolve(agent, {
						body: "The question now stays beside its context.",
						reviewId: store.reviewId,
						threadId: created.thread.id,
						expectVersion: created.thread.version,
						requestId: randomUUID(),
					});
					if (!resolved.ok) throw new Error(JSON.stringify(resolved));
				}
			}
		});
		test.afterAll(async () => {
			await server?.close();
			if (root) await rm(root, { recursive: true });
		});
		async function startServer() {
			const started = await runPraxityCli(["studio", projectDir, "--review", "--no-open"], {
				appVersion: "test",
				exportAssetsDir: assetsDir,
			});
			expect(started.exitCode, started.stderr).toBe(0);
			if (!started.studioServer) throw new Error(started.stderr);
			expandName = expandCommentsName(locale, started.stderr);
			server = started.studioServer;
			url = (await fetch(server.readyUrl)).url;
		}
		async function setTheme(page: Page, theme: "light" | "dark") {
			await page.emulateMedia({ colorScheme: "light" });
			await expect(page.locator("html")).toHaveAttribute("data-praxity-mode", "light");
			const light = await page
				.locator(".prx-review-sidebar")
				.evaluate((node) => getComputedStyle(node).backgroundColor);
			if (theme === "dark") {
				await page.emulateMedia({ colorScheme: "dark" });
				await expect(page.locator("html")).toHaveAttribute("data-praxity-mode", "dark");
				await expect(page.locator(".prx-review-sidebar")).not.toHaveCSS("background-color", light);
			}
		}
		async function expectOneRow(page: Page, selector: string) {
			const tops = await page
				.locator(selector)
				.evaluateAll((nodes) =>
					nodes
						.filter((node) => node.getClientRects().length)
						.map((node) => node.getBoundingClientRect().top),
				);
			expect(tops.length).toBeGreaterThan(1);
			expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
		}
		const sequence = `::: sequence {style=timeline orientation=horizontal width=breakout scrollable=true}\n${Array.from(
			{ length: 8 },
			(_, index) =>
				`:: Week ${index + 1}\nTurn the compost in bed ${index + 1} and note its temperature.\n`,
		).join("\n")}:::`;
		const longPage = `\n# Plan the beds\n\n${sequence}\n\n${Array.from(
			{ length: 30 },
			(_, index) =>
				`Bed ${index + 1} gets compost in autumn and a label showing what grows there next spring.`,
		).join("\n\n")}\n`;
		async function useLayout(
			archetype: "bottomBar" | "steps" | "sidebar",
			{ narration = false, topBar = true } = {},
		) {
			await server.close();
			await writeFile(
				join(projectDir, "course.yaml"),
				courseManifest.replace(
					"navArchetype: sidebar",
					`navArchetype: ${archetype}${topBar ? "" : "\n  navTopBar: false"}`,
				) + (narration ? "narrationEnabled: true\n" : ""),
			);
			await writeFile(
				join(projectDir, "beds.prax"),
				source
					.replace("title: Growing together", `title: Growing together\nlang: ${locale}`)
					.replace("\n# Water on a schedule", `${longPage}\n# Water on a schedule`),
			);
			if (narration) {
				const seeded = await narrationFixture(projectDir, "beds.prax");
				const [first] = seeded.items;
				if (!first) throw new Error("Missing narration segment");
				await mkdir(join(projectDir, "assets"), { recursive: true });
				await writeFile(
					join(projectDir, "assets/clip-0.mp3"),
					await readFile(
						resolve(
							import.meta.dirname,
							"../../../../docs/test-fixtures/assets/narration-sample.mp3",
						),
					),
				);
				seeded.update(first.segment.target, {
					audio: "assets/clip-0.mp3",
					reviewedRevision: first.segment.revision,
					audioFor: { script: first.segment.script, language: locale, voice: "Maya", speed: 1 },
				});
				await writeFile(
					join(projectDir, "narration.yaml"),
					serializeNarrationSidecarV2(seeded.sidecar),
				);
			}
			await startServer();
		}
		async function openFresh(page: Page, target: string) {
			await page.goto(target);
			await page.evaluate(() => {
				localStorage.clear();
				sessionStorage.clear();
			});
			await page.reload();
		}
		async function middlePage(page: Page, base: string) {
			await openFresh(page, base);
			const href = await page
				.locator('#praxity-page-nav a[data-page-direction="next"]')
				.getAttribute("href");
			if (!href) throw new Error("Missing link to the middle page");
			return new URL(href, base).href;
		}
		async function expectLinksClear(page: Page) {
			const toolbarBox = await page
				.locator(".prx-review-sidebar--local.prx-review-sidebar--collapsed")
				.boundingBox();
			if (!toolbarBox) throw new Error("Missing toolbar geometry");
			for (const direction of ["previous", "next"]) {
				const link = page.locator(`#praxity-page-nav a[data-page-direction="${direction}"]`);
				await expect(link).toBeVisible();
				const box = await link.boundingBox();
				if (!box) throw new Error(`Missing ${direction} link geometry`);
				expect(
					box.x + box.width <= toolbarBox.x ||
						toolbarBox.x + toolbarBox.width <= box.x ||
						box.y + box.height <= toolbarBox.y ||
						toolbarBox.y + toolbarBox.height <= box.y,
				).toBe(true);
				expect(
					await link.evaluate((node) => {
						const rect = node.getBoundingClientRect();
						return node.contains(
							document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2),
						);
					}),
				).toBe(true);
			}
		}
		async function focusInView(page: Page, className: string) {
			return page.evaluate((className) => {
				const focused = document.activeElement;
				const rect = focused?.getBoundingClientRect();
				return Boolean(
					focused?.classList.contains(className) &&
						rect &&
						rect.bottom > 0 &&
						rect.top < innerHeight &&
						rect.right > 0 &&
						rect.left < innerWidth,
				);
			}, className);
		}
		async function openPanel(page: Page) {
			await page.goto(url);
			await page.getByRole("button", { name: expandName, exact: true }).click();
			await page.locator('.prx-review-filters input[value="all"]').check();
			await expect(page.locator(".prx-review-comment")).toHaveCount(3);
		}
		async function expandComments(page: Page) {
			const tools = page.locator(".prx-review-tools");
			if (await tools.isVisible()) await tools.click();
			await page.getByRole("button", { name: expandName, exact: true }).click();
		}
		async function compose(page: Page, block = false) {
			await page.getByRole("button", { name: copy.choose, exact: true }).click();
			await page
				.getByRole("radio", { name: block ? /A grower moves seedlings/ : copy.whole, exact: true })
				.check();
			await page
				.locator(".prx-review-picker")
				.getByRole("button", { name: copy.next, exact: true })
				.click();
		}

		test("current titles, composer names and header keyboard order", async ({ page }) => {
			await openPanel(page);
			await expect(page.locator(".prx-review-page-heading")).toHaveText([
				`Sort the seedlings · ${copy.current}`,
				"Compost notes",
			]);
			const controls = [
				page.getByRole("button", { name: copy.close, exact: true }),
				page.getByRole("button", { name: copy.choose, exact: true }),
				page.getByRole("button", { name: copy.pin, exact: true }),
			];
			await controls[0].focus();
			for (const control of controls.slice(1)) {
				await page.keyboard.press("Tab");
				await expect(control).toBeFocused();
			}
			for (const control of controls) {
				await expect(control).toHaveCSS("font-weight", "600");
				const box = await control.boundingBox();
				expect(box?.height).toBeGreaterThanOrEqual(44);
			}
			await expect(page.locator(".prx-review-header-actions")).toHaveCSS("gap", "8px");
			await expect(page.locator(".prx-review-header-actions")).toHaveCSS(
				"justify-content",
				"flex-start",
			);
			const titleBox = await page.locator(".prx-review-title").boundingBox();
			const closeBox = await controls[0].boundingBox();
			expect(
				titleBox &&
					closeBox &&
					titleBox.y < closeBox.y + closeBox.height &&
					closeBox.y < titleBox.y + titleBox.height,
			).toBe(true);
			const chooseBox = await controls[1].boundingBox(),
				pinBox = await controls[2].boundingBox();
			expect(chooseBox?.y).toBe(pinBox?.y);
			await compose(page);
			const dialog = page.getByRole("dialog", { name: copy.title, exact: true });
			await expect(dialog).toBeVisible();
			await expect(dialog.locator(".prx-review-target-preview")).toBeHidden();
			await expect(dialog.locator(".prx-review-count-text")).toHaveText("0 / 2000");
			await expect(dialog).not.toHaveAttribute("aria-describedby");
			await expect(dialog.getByRole("textbox", { name: copy.field, exact: true })).toBeFocused();
			await expect(dialog.locator("label")).toHaveClass(/prx-review-visually-hidden/);
			for (const theme of ["light", "dark"] as const) {
				await setTheme(page, theme);
				const buttons = await dialog
					.locator(".prx-review-actions > button:visible")
					.evaluateAll((nodes) =>
						nodes.map((node) => {
							const style = getComputedStyle(node);
							return {
								weight: style.fontWeight,
								flex: style.flexGrow,
								height: node.getBoundingClientRect().height,
								width: node.getBoundingClientRect().width,
								color: style.color,
								background: style.backgroundColor,
								border: style.borderTopColor,
								panel: getComputedStyle(node.closest("dialog")!).backgroundColor,
							};
						}),
					);
				expect(buttons).toHaveLength(2);
				for (const button of buttons) {
					expect(button.weight).toBe("600");
					expect(button.flex).toBe("0");
					expect(button.height).toBeGreaterThanOrEqual(44);
					expect(
						contrastRatio(colorToHex(button.color)!, colorToHex(button.background)!),
					).toBeGreaterThanOrEqual(4.5);
					expect(
						contrastRatio(colorToHex(button.border)!, colorToHex(button.panel)!),
					).toBeGreaterThanOrEqual(3);
				}
				expect(buttons[0].height).toBe(buttons[1].height);
				expect(buttons[0].background).not.toBe(buttons[1].background);
			}
			await page.emulateMedia({ forcedColors: "active" });
			await page.keyboard.press("Tab");
			await page.keyboard.press("Tab");
			await expect(dialog.locator(".prx-review-cancel")).toBeFocused();
			await expect(dialog.locator(".prx-review-cancel")).toHaveCSS("outline-style", "solid");
			for (const button of await dialog.locator(".prx-review-actions > button:visible").all())
				await expect(button).toHaveCSS("border-top-style", "solid");
			await page.emulateMedia({ forcedColors: "none" });
			await page.keyboard.press("Escape");
			await compose(page, true);
			await expect(page.locator(".prx-review-target-preview")).toBeVisible();
			await expect(page.locator(".prx-review-target-preview")).toContainText(stem);
		});

		if (locale === "en")
			test("panel reserves wide content and releases it on close; narrow layouts reflow", async ({
				page,
			}) => {
				await openPanel(page);
				for (const width of [1024, 1025, 1280, 1440, 1920, 1023, 320, 640]) {
					await page.setViewportSize({ width, height: width === 640 ? 450 : 900 });
					const geometry = await page.locator(".praxity-layout-wrapper").evaluate((wrapper) => ({
						right: wrapper.getBoundingClientRect().right,
						panelLeft: document.querySelector(".prx-review-sidebar")!.getBoundingClientRect().left,
						margin: getComputedStyle(wrapper).marginRight,
						scroll: document.documentElement.scrollWidth,
						viewport: innerWidth,
					}));
					expect(geometry.scroll).toBeLessThanOrEqual(geometry.viewport);
					if (width >= 1024) {
						expect(geometry.right).toBeLessThanOrEqual(geometry.panelLeft);
						expect(geometry.margin).toBe("360px");
						const next = page.locator(".praxity-edge-arrow--next");
						await expect(next).toHaveCSS("right", "376px");
						if (width === 1024) await expect(next).toBeHidden();
						else {
							await expect(next).toBeVisible();
							const arrow = await next.boundingBox();
							expect(arrow && arrow.x + arrow.width <= geometry.panelLeft).toBe(true);
						}
					} else expect(geometry.margin).toBe("0px");
					if (width === 640) {
						await expectOneRow(page, ".prx-review-header button, .prx-review-header a");
						const header = await page.locator(".prx-review-header").boundingBox();
						const panel = await page.locator(".prx-review-sidebar").boundingBox();
						expect(header?.height).toBeLessThanOrEqual(64);
						expect(panel && header && panel.height - header.height).toBeGreaterThanOrEqual(180);
					}
				}
				await page.setViewportSize({ width: 1280, height: 900 });
				await page.getByRole("button", { name: copy.close, exact: true }).click();
				await expect(page.locator(".praxity-layout-wrapper")).toHaveCSS("margin-right", "0px");
				await expectOneRow(page, ".prx-review-header button, .prx-review-header a");
			});

		test("C12 panel screenshots", async ({ page }) => {
			const shots = process.env.PRAXITY_C12_PANEL_SCREENSHOTS;
			if (!shots) return;
			await mkdir(shots, { recursive: true });
			for (const theme of ["light", "dark"] as const) {
				await openPanel(page);
				await page.setViewportSize({ width: 1280, height: 900 });
				await setTheme(page, theme);
				const shot = async (
					item: number,
					state: string,
					width: number | string = 1280,
					header = false,
				) => {
					const path = join(shots, `${item}-${state}-${width}-${theme}-${locale}.png`);
					if (header) await page.locator(".prx-review-header").screenshot({ path });
					else await page.screenshot({ path });
				};
				await shot(4, "header", 1280, true);
				if (theme === "light") {
					await shot(2, "groups");
					await page.locator(".prx-review-page-heading").last().scrollIntoViewIfNeeded();
					await shot(2, "groups-missing");
					await page.locator(".prx-review-content").evaluate((node) => {
						node.scrollTop = 0;
					});
				}
				await compose(page);
				await shot(1, "composer-page");
				await page.keyboard.press("Escape");
				if (locale === "en") {
					if (theme === "light") {
						await compose(page, true);
						await shot(1, "composer-block");
						await page.keyboard.press("Escape");
					}
					const thread = page.locator(`[data-thread-id="${threadId}"]`);
					await thread.locator(".prx-review-reply-toggle").click();
					await thread.locator("textarea").fill("Please keep the tray labels visible.");
					await shot(1, "thread-actions");
					await thread.locator(".prx-review-reply-cancel").click();
					await page.locator(".prx-review-content").evaluate((node) => {
						node.scrollTop = 0;
					});
					for (const width of theme === "light" ? [1024, 1280, 1440, 1920, 320, 640] : [1440]) {
						await page.setViewportSize({ width, height: width === 640 ? 450 : 900 });
						await page
							.locator(".praxity-native-outline")
							.evaluate((node) =>
								Promise.all(node.getAnimations().map((animation) => animation.finished)),
							);
						if (width <= 640)
							await page.locator('[data-block-type="assessment"]').scrollIntoViewIfNeeded();
						else await page.evaluate(() => window.scrollTo(0, 0));
						await shot(3, "panel-open", width === 640 ? "640x450" : width);
					}
					if (theme === "light") {
						await page.setViewportSize({ width: 1280, height: 900 });
						await page.emulateMedia({ forcedColors: "active" });
						await page.getByRole("button", { name: copy.close, exact: true }).focus();
						await page.keyboard.press("Tab");
						await expect(page.getByRole("button", { name: copy.choose, exact: true })).toHaveCSS(
							"outline-style",
							"solid",
						);
						await shot(4, "forced", 1280, true);
						await compose(page);
						await shot(1, "forced");
						await page.keyboard.press("Escape");
						await page.emulateMedia({ forcedColors: "none" });
						await page.getByRole("button", { name: copy.close, exact: true }).click();
						await page.evaluate(() => window.scrollTo(0, 0));
						await shot(3, "collapsed");
					}
				}
			}
		});

		if (locale === "en")
			for (const archetype of ["bottomBar", "steps"] as const)
				test(`${archetype} collapsed toolbar sits above a bar that stays where learners see it`, async ({
					page,
				}) => {
					await useLayout(archetype);
					const learner = await runPraxityCli(["studio", projectDir, "--no-open"], {
						appVersion: "test",
						exportAssetsDir: assetsDir,
					});
					expect(learner.exitCode, learner.stderr).toBe(0);
					if (!learner.studioServer) throw new Error(learner.stderr);
					const learnerServer = learner.studioServer;
					try {
						const learnerUrl = await middlePage(page, (await fetch(learnerServer.readyUrl)).url);
						const reviewUrl = await middlePage(page, url);
						const bar = page.locator("#praxity-page-nav");
						const toolbar = page.locator(
							".prx-review-sidebar--local.prx-review-sidebar--collapsed",
						);
						const scrollTo = (fraction: number) =>
							page.evaluate((fraction) => {
								const root = document.documentElement;
								window.scrollTo(0, Math.round((root.scrollHeight - root.clientHeight) * fraction));
							}, fraction);
						for (const [width, height] of [
							[1280, 800],
							[390, 844],
							[320, 640],
							[640, 400],
							[320, 320],
							...(archetype === "steps"
								? ([
										[320, 400],
										[390, 480],
										[390, 481],
									] as const)
								: []),
						] as const) {
							await page.setViewportSize({ width, height });
							await openFresh(page, learnerUrl);
							await expect(page.locator(".prx-review-sidebar")).toHaveCount(0);
							await expect(bar).toBeVisible();
							const learnerPosition = await bar.evaluate((node) => getComputedStyle(node).position);
							const learnerBars = [];
							for (const fraction of [0.5, 1]) {
								await scrollTo(fraction);
								learnerBars.push(await bar.boundingBox());
							}
							await openFresh(page, reviewUrl);
							await expect(toolbar).toBeVisible();
							await expect
								.poll(() =>
									page.evaluate(() =>
										Number.parseFloat(
											getComputedStyle(document.documentElement).getPropertyValue(
												"--prx-review-toolbar-space",
											),
										),
									),
								)
								.toBeGreaterThan(0);
							await expect(bar).toHaveCSS("position", learnerPosition);
							const sticky =
								(await toolbar.evaluate((node) => getComputedStyle(node).position)) === "fixed";
							if (learnerPosition !== "sticky") expect(sticky).toBe(false);
							for (const [index, fraction] of (sticky ? [0.5, 1] : [1]).entries()) {
								await scrollTo(fraction);
								await expectLinksClear(page);
								if (!sticky) continue;
								const learnerBar = learnerBars[index];
								const barBox = await bar.boundingBox();
								const toolbarBox = await toolbar.boundingBox();
								if (!learnerBar || !barBox || !toolbarBox)
									throw new Error("Missing review geometry");
								for (const key of ["x", "y", "width", "height"] as const)
									expect(barBox[key]).toBeCloseTo(learnerBar[key], 0);
								expect(Math.abs(barBox.y + barBox.height - height)).toBeLessThanOrEqual(1);
								expect(toolbarBox.y + toolbarBox.height).toBeLessThanOrEqual(barBox.y);
								const overlayEnd = await page.evaluate(() =>
									Number.parseFloat(
										getComputedStyle(document.documentElement).getPropertyValue(
											"--praxity-scroll-overlay-end",
										),
									),
								);
								expect(barBox.height + overlayEnd).toBeGreaterThanOrEqual(height - toolbarBox.y);
								expect(toolbarBox.x).toBeCloseTo(barBox.x + 16, 0);
								expect(toolbarBox.x + toolbarBox.width).toBeLessThanOrEqual(width);
							}
							if (width === 1280)
								await expectOneRow(page, ".prx-review-header button, .prx-review-header a");
						}
						const shots = process.env.PRAXITY_C12_PANEL_SCREENSHOTS;
						if (shots)
							await page.screenshot({
								path: join(shots, `3-collapsed-${archetype.toLowerCase()}-320-light-en.png`),
							});
					} finally {
						await learnerServer.close();
					}
				});

		async function startLearner() {
			const learner = await runPraxityCli(["studio", projectDir, "--no-open"], {
				appVersion: "test",
				exportAssetsDir: assetsDir,
			});
			expect(learner.exitCode, learner.stderr).toBe(0);
			if (!learner.studioServer) throw new Error(learner.stderr);
			return learner.studioServer;
		}
		const settle = (page: Page) =>
			page.evaluate(
				() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
			);
		const rectOf = (page: Page, selector: string) =>
			page
				.locator(selector)
				.first()
				.evaluate((node) => {
					const rect = node.getBoundingClientRect();
					return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
				});
		const toMiddle = (page: Page) =>
			page.evaluate(() => {
				const root = document.documentElement;
				window.scrollTo(0, Math.round((root.scrollHeight - root.clientHeight) / 2));
			});
		const centreHits = (page: Page, selector: string) =>
			page
				.locator(selector)
				.first()
				.evaluate((node) => {
					const rect = node.getBoundingClientRect();
					return node.contains(
						document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2),
					);
				});
		const barsHeight = (page: Page) =>
			page.evaluate(() =>
				["#praxity-page-nav", ".praxity-top-bar-fallback"].reduce(
					(sum, selector) =>
						sum + (document.querySelector(selector)?.getBoundingClientRect().height ?? 0),
					0,
				),
			);
		const linkSelectors = ["previous", "next"].map(
			(direction) => `#praxity-page-nav a[data-page-direction="${direction}"]`,
		);
		const panelSelector = ".prx-review-sidebar--local";

		if (locale === "en")
			for (const archetype of ["bottomBar", "steps"] as const)
				test(`${archetype} open Comments panel leaves Back, Next, the top bar and the reading column clear`, async ({
					page,
				}) => {
					await useLayout(archetype);
					const learnerServer = await startLearner();
					try {
						const learnerUrl = await middlePage(page, (await fetch(learnerServer.readyUrl)).url);
						const reviewUrl = await middlePage(page, url);
						const panel = page.locator(panelSelector);
						for (const [width, height] of [
							[1280, 800],
							[1024, 800],
							[800, 800],
							[390, 844],
							[640, 400],
						] as const) {
							await page.setViewportSize({ width, height });
							await openFresh(page, learnerUrl);
							await expect(page.locator(".prx-review-sidebar")).toHaveCount(0);
							await toMiddle(page);
							const learnerBar = await rectOf(page, "#praxity-page-nav");
							const learnerLinks = await Promise.all(
								linkSelectors.map((selector) => rectOf(page, selector)),
							);
							await openFresh(page, reviewUrl);
							await expect(panel).toHaveClass(/prx-review-sidebar--collapsed/);
							await settle(page);
							const collapsedPosition = await panel.evaluate(
								(node) => getComputedStyle(node).position,
							);
							await expandComments(page);
							await expect(panel).not.toHaveClass(/prx-review-sidebar--collapsed/);
							await settle(page);
							if (height === 400) {
								expect(collapsedPosition).toBe("static");
								await expect(panel).toHaveCSS("position", "static");
								for (const position of ["middle", "end"] as const) {
									if (position === "middle") await toMiddle(page);
									else
										await page.evaluate(() =>
											window.scrollTo(0, document.documentElement.scrollHeight),
										);
									const topBar = await rectOf(page, ".praxity-top-bar-fallback");
									const inFlowPanel = await rectOf(page, panelSelector);
									expect(
										inFlowPanel.top >= topBar.bottom - 1 || inFlowPanel.bottom <= topBar.top + 1,
									).toBe(true);
									if (topBar.bottom > 0)
										expect(await centreHits(page, ".praxity-top-bar-fallback")).toBe(true);
									await page
										.locator("#praxity-page-nav")
										.evaluate((node) => node.scrollIntoView({ block: "nearest" }));
									for (const selector of linkSelectors)
										expect(await centreHits(page, selector)).toBe(true);
									const barBox = await rectOf(page, "#praxity-page-nav");
									const panelBox = await rectOf(page, panelSelector);
									expect(panelBox.top).toBeGreaterThanOrEqual(barBox.bottom - 1);
								}
								continue;
							}
							await toMiddle(page);
							const barBox = await rectOf(page, "#praxity-page-nav");
							const panelBox = await rectOf(page, panelSelector);
							for (const key of ["left", "right", "top", "bottom"] as const)
								expect(barBox[key]).toBeCloseTo(learnerBar[key], 0);
							expect(panelBox.bottom).toBeLessThanOrEqual(barBox.top + 1);
							for (const [index, selector] of linkSelectors.entries()) {
								const box = await rectOf(page, selector);
								for (const key of ["left", "right", "top", "bottom"] as const)
									expect(box[key]).toBeCloseTo(learnerLinks[index][key], 0);
								expect(await centreHits(page, selector)).toBe(true);
							}
							if (width <= 720) {
								const topBar = await rectOf(page, ".praxity-top-bar-fallback");
								expect(panelBox.top).toBeGreaterThanOrEqual(topBar.bottom + 47);
							}
							if (width >= 1024) {
								const endButton = page.locator(".praxity-sequence-scroll-button--end");
								await expect(endButton).toBeVisible();
								for (const selector of [
									"#main-content",
									'[data-block-type="sequence"]',
									".praxity-sequence-scroll-button--end",
								])
									expect((await rectOf(page, selector)).right).toBeLessThanOrEqual(
										panelBox.left + 1,
									);
							}
						}
					} finally {
						await learnerServer.close();
					}
				});

		if (locale === "en")
			test("bottomBar docks review controls only with 18rem between the top bar and the bar", async ({
				page,
			}) => {
				await useLayout("bottomBar");
				await page.setViewportSize({ width: 640, height: 800 });
				const reviewUrl = await middlePage(page, url);
				await openFresh(page, reviewUrl);
				const bars = await barsHeight(page);
				const panel = page.locator(panelSelector);
				for (const [room, docked] of [
					[286, false],
					[290, true],
				] as const) {
					await page.setViewportSize({ width: 640, height: Math.ceil(bars + room) });
					await openFresh(page, reviewUrl);
					await expect(panel).toHaveClass(/prx-review-sidebar--collapsed/);
					await expect(panel).toHaveCSS("position", docked ? "fixed" : "static");
					await toMiddle(page);
					if (docked)
						expect((await rectOf(page, panelSelector)).bottom).toBeLessThanOrEqual(
							(await rectOf(page, "#praxity-page-nav")).top + 1,
						);
					await expandComments(page);
					await expect(panel).not.toHaveClass(/prx-review-sidebar--collapsed/);
					await expect(panel).toHaveCSS("position", docked ? "fixed" : "static");
					if (!docked) continue;
					const panelBox = await rectOf(page, panelSelector);
					expect(panelBox.top).toBeGreaterThanOrEqual(
						(await rectOf(page, ".praxity-top-bar-fallback")).bottom + 47,
					);
					expect(panelBox.bottom).toBeLessThanOrEqual(
						(await rectOf(page, "#praxity-page-nav")).top + 1,
					);
				}
			});

		if (locale === "en")
			test("steps docked panel stays docked when the top bar grows beside it", async ({ page }) => {
				await useLayout("steps");
				await page.setViewportSize({ width: 1024, height: 800 });
				await openFresh(page, await middlePage(page, url));
				const panel = page.locator(panelSelector);
				await expandComments(page);
				await expect(panel).not.toHaveClass(/prx-review-sidebar--collapsed/);
				await expect(panel).toHaveCSS("position", "fixed");
				await page.addStyleTag({ content: ".praxity-top-bar-fallback { min-height: 400px; }" });
				for (let frame = 0; frame < 2; ++frame) {
					await settle(page);
					expect(await panel.evaluate((node) => getComputedStyle(node).position)).toBe("fixed");
				}
				expect((await rectOf(page, ".praxity-top-bar-fallback")).bottom).toBeGreaterThanOrEqual(
					399,
				);
			});

		if (locale === "en")
			test("steps embed mode: the open panel leaves the embed bar's Back and Next uncovered", async ({
				page,
			}) => {
				await useLayout("steps");
				await page.setViewportSize({ width: 390, height: 844 });
				const embedUrl = new URL(await middlePage(page, url));
				embedUrl.searchParams.set("embed", "1");
				await openFresh(page, embedUrl.href);
				const panel = page.locator(panelSelector);
				await expandComments(page);
				await expect(panel).not.toHaveClass(/prx-review-sidebar--collapsed/);
				await settle(page);
				await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
				for (const direction of ["previous", "next"]) {
					const selector = `#praxity-embed-nav a[data-page-direction="${direction}"]`;
					await expect(page.locator(selector)).toBeVisible();
					await page
						.locator(selector)
						.evaluate((node) => node.scrollIntoView({ block: "nearest" }));
					expect(await centreHits(page, selector)).toBe(true);
				}
			});

		if (locale === "en")
			test("steps right-to-left: the open panel keeps clear of the reading column and the outline", async ({
				page,
			}) => {
				await useLayout("steps");
				const learnerServer = await startLearner();
				try {
					await page.setViewportSize({ width: 1280, height: 800 });
					const learnerUrl = await middlePage(page, (await fetch(learnerServer.readyUrl)).url);
					const reviewUrl = await middlePage(page, url);
					const toRtl = async () => {
						await page.evaluate(() => {
							document.documentElement.dir = "rtl";
						});
						await settle(page);
					};
					await openFresh(page, learnerUrl);
					await toRtl();
					await toMiddle(page);
					const learnerBar = await rectOf(page, "#praxity-page-nav");
					await openFresh(page, reviewUrl);
					await toRtl();
					await expandComments(page);
					await expect(page.locator(panelSelector)).not.toHaveClass(
						/prx-review-sidebar--collapsed/,
					);
					await settle(page);
					await toMiddle(page);
					const barBox = await rectOf(page, "#praxity-page-nav");
					for (const key of ["left", "right", "top", "bottom"] as const)
						expect(barBox[key]).toBeCloseTo(learnerBar[key], 0);
					const panelBox = await rectOf(page, panelSelector);
					expect(panelBox.bottom).toBeLessThanOrEqual(barBox.top + 1);
					for (const selector of [
						"#main-content",
						'[data-block-type="sequence"]',
						".praxity-outline-fallback",
					]) {
						const box = await rectOf(page, selector);
						expect(
							box.right <= panelBox.left + 1 || box.left >= panelBox.right - 1,
							`${selector} overlaps the panel`,
						).toBe(true);
					}
				} finally {
					await learnerServer.close();
				}
			});

		if (locale === "en")
			test("bottomBar short window: the capped sheet scrolls its last thread into view above the bar", async ({
				page,
			}) => {
				await useLayout("bottomBar");
				await page.setViewportSize({ width: 640, height: 800 });
				const reviewUrl = await middlePage(page, url);
				await openFresh(page, reviewUrl);
				await page.setViewportSize({
					width: 640,
					height: Math.ceil((await barsHeight(page)) + 300),
				});
				await openFresh(page, reviewUrl);
				const panel = page.locator(panelSelector);
				const content = panel.locator(".prx-review-content");
				await expandComments(page);
				await page.locator('.prx-review-filters input[value="all"]').check();
				await expect(page.locator(".prx-review-comment")).toHaveCount(3);
				await expect(panel).toHaveCSS("position", "fixed");
				const panelBox = await rectOf(page, panelSelector);
				expect(panelBox.bottom).toBeLessThanOrEqual(
					(await rectOf(page, "#praxity-page-nav")).top + 1,
				);
				expect(panelBox.top).toBeGreaterThanOrEqual(
					(await rectOf(page, ".praxity-top-bar-fallback")).bottom + 47,
				);
				expect(
					await content.evaluate((scroller) => scroller.scrollHeight > scroller.clientHeight),
				).toBe(true);
				await page.getByRole("button", { name: copy.close, exact: true }).focus();
				const inLastThread = () =>
					page.evaluate(() => {
						const threads = document.querySelectorAll(".prx-review-comment");
						return threads[threads.length - 1]?.contains(document.activeElement) === true;
					});
				for (let step = 0; step < 80 && !(await inLastThread()); ++step)
					await page.keyboard.press("Tab");
				expect(await inLastThread()).toBe(true);
				expect(
					await content.evaluate((scroller) => {
						const focused = document.activeElement?.getBoundingClientRect();
						const visible = scroller.getBoundingClientRect();
						return Boolean(
							focused && focused.top >= visible.top - 1 && focused.bottom <= visible.bottom + 1,
						);
					}),
				).toBe(true);
			});

		if (locale === "en")
			test("steps short window keeps the focused review control in view after closing Comments or cancelling the pin", async ({
				page,
			}) => {
				await useLayout("steps");
				await page.setViewportSize({ width: 640, height: 400 });
				await page.goto(await middlePage(page, url));
				const toggle = page.locator(".prx-review-toggle");
				const pinButton = page.locator(".prx-review-pin");
				await expect(page.locator(".prx-review-sidebar--collapsed")).toHaveCSS(
					"position",
					"static",
				);
				const toEnd = () =>
					page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
				const toTop = () => page.evaluate(() => window.scrollTo(0, 0));
				const tools = page.locator(".prx-review-tools");
				await toEnd();
				await tools.click();
				await toggle.focus();
				await toTop();
				await page.keyboard.press("Escape");
				await expect(tools).toHaveAttribute("aria-expanded", "false");
				expect(await focusInView(page, "prx-review-tools")).toBe(true);
				await toEnd();
				await tools.click();
				await toggle.focus();
				await page.keyboard.press("Enter");
				await expect(toggle).toHaveAttribute("aria-expanded", "true");
				await toTop();
				await page.keyboard.press("Enter");
				expect(await focusInView(page, "prx-review-toggle")).toBe(true);
				await expect(toggle).toHaveAttribute("aria-expanded", "false");
				await toEnd();
				await pinButton.focus();
				await page.keyboard.press("Enter");
				await expect(pinButton).toHaveAttribute("aria-pressed", "true");
				await toTop();
				await page.keyboard.press("Escape");
				expect(await focusInView(page, "prx-review-pin")).toBe(true);
				await expect(pinButton).toHaveAttribute("aria-pressed", "false");
			});

		if (locale === "en")
			test("steps review mode keeps focus and Check feedback clear of the bar and toolbar", async ({
				page,
			}) => {
				await useLayout("steps");
				const bar = page.locator("#praxity-page-nav");
				const toolbar = page.locator(".prx-review-sidebar--local.prx-review-sidebar--collapsed");
				const card = page.locator('[data-island="assessment"]');
				const submit = card.locator("[data-assessment-submit]");
				const clearOfOverlays = (locator: typeof submit) =>
					locator.evaluate((node) => {
						const rect = node.getBoundingClientRect();
						const overlayTop = Math.min(
							...["#praxity-page-nav", ".prx-review-sidebar--collapsed"].map(
								(selector) =>
									document.querySelector(selector)?.getBoundingClientRect().top ?? innerHeight,
							),
						);
						return rect.bottom > 0 && rect.top < overlayTop;
					});
				for (const [width, height] of [
					[390, 844],
					[320, 640],
				] as const) {
					await page.setViewportSize({ width, height });
					await page.goto(url);
					await page.evaluate(() => {
						localStorage.clear();
						sessionStorage.clear();
					});
					await page.reload();
					await expect(toolbar).toBeVisible();
					await expect(bar).toHaveCSS("position", "sticky");
					await expect(card).toHaveAttribute("data-hydrated", "");
					await card.getByRole("radio").nth(1).check();
					await page.evaluate(() => window.scrollTo(0, 0));
					for (
						let step = 0;
						step < 40 && !(await submit.evaluate((node) => document.activeElement === node));
						++step
					)
						await page.keyboard.press("Tab");
					await expect(submit).toBeFocused();
					await expect.poll(() => clearOfOverlays(submit)).toBe(true);
					await submit.press("Enter");
					const retry = card.locator("[data-assessment-retry]");
					await expect(retry).toBeFocused();
					await expect.poll(() => clearOfOverlays(retry)).toBe(true);
				}
			});

		if (locale === "en")
			for (const archetype of ["bottomBar", "steps"] as const)
				test(`${archetype} folds the review controls under one Review tools button below 1024px`, async ({
					page,
				}) => {
					await useLayout(archetype);
					const reviewUrl = await middlePage(page, url);
					const tools = page.locator(".prx-review-tools");
					const stack = [
						page.getByRole("button", { name: expandName, exact: true }),
						page.getByRole("button", { name: copy.choose, exact: true }),
						page.getByRole("button", { name: copy.pin, exact: true }),
					];
					const pinButton = page.locator(".prx-review-pin");
					const clearOfBar = async () => {
						const bar = await rectOf(page, "#praxity-page-nav");
						for (const control of [tools, ...stack]) {
							if (!(await control.isVisible())) continue;
							const box = await control.evaluate((node) => {
								const rect = node.getBoundingClientRect();
								return { top: rect.top, bottom: rect.bottom };
							});
							expect(box.bottom <= bar.top + 0.5 || box.top >= bar.bottom - 0.5).toBe(true);
						}
						await expectLinksClear(page);
					};
					for (const [width, height] of [
						[390, 844],
						[320, 640],
					] as const) {
						await page.setViewportSize({ width, height });
						await openFresh(page, reviewUrl);
						await expect(page.locator(".prx-review-tools:visible")).toHaveCount(1);
						await expect(
							page.getByRole("button", { name: "Review tools, open comments: 2", exact: true }),
						).toBeVisible();
						await expect(tools.locator(".prx-review-count")).toHaveText("2");
						await expect(tools).toHaveAttribute("aria-expanded", "false");
						for (const control of stack) await expect(control).toBeHidden();
						await tools.focus();
						await page.keyboard.press("Tab");
						expect(await page.evaluate(() => document.activeElement?.className ?? "")).not.toMatch(
							/prx-review-(toggle|choose|pin)/,
						);
						await settle(page);
						await clearOfBar();
						await tools.click();
						await expect(tools).toHaveAttribute("aria-expanded", "true");
						for (const control of stack) {
							await expect(control).toBeVisible();
							expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
							expect(
								(await control.evaluate((node) => (node as HTMLElement).innerText)).trim(),
							).not.toBe("");
						}
						await settle(page);
						for (const fraction of [0.5, 1]) {
							await page.evaluate((fraction) => {
								const root = document.documentElement;
								window.scrollTo(0, Math.round((root.scrollHeight - root.clientHeight) * fraction));
							}, fraction);
							await clearOfBar();
						}
						await tools.click();
						await expect(tools).toHaveAttribute("aria-expanded", "false");
						await expect(tools).toBeFocused();
						for (const control of stack) await expect(control).toBeHidden();
						await tools.press("Enter");
						await expect(tools).toHaveAttribute("aria-expanded", "true");
						await stack[1].focus();
						await page.keyboard.press("Escape");
						await expect(tools).toHaveAttribute("aria-expanded", "false");
						await expect(tools).toBeFocused();
						for (const control of stack) await expect(control).toBeHidden();
						await tools.click();
						await pinButton.click();
						await expect(pinButton).toHaveAttribute("aria-pressed", "true");
						await tools.click();
						await expect(tools).toHaveAttribute("aria-expanded", "false");
						await expect(pinButton).toBeVisible();
						await expect(stack[0]).toBeHidden();
						await expect(stack[1]).toBeHidden();
						await settle(page);
						await clearOfBar();
						await page.keyboard.press("Tab");
						await expect(pinButton).toBeFocused();
						await page.keyboard.press("Escape");
						await expect(pinButton).toHaveAttribute("aria-pressed", "false");
						await expect(pinButton).toBeHidden();
						await expect(tools).toBeFocused();
					}
					await page.setViewportSize({ width: 1023, height: 800 });
					await openFresh(page, reviewUrl);
					await expect(page.locator(".prx-review-tools:visible")).toHaveCount(1);
					await page.setViewportSize({ width: 1024, height: 800 });
					await openFresh(page, reviewUrl);
					await expect(page.locator(".prx-review-tools:visible")).toHaveCount(0);
					for (const control of stack) await expect(control).toBeVisible();
					await expectOneRow(page, ".prx-review-header button");
					await page.setViewportSize({ width: 1280, height: 800 });
					await openFresh(page, reviewUrl);
					await expect(page.locator(".prx-review-tools:visible")).toHaveCount(0);
					for (const control of stack) await expect(control).toBeVisible();
					await expectOneRow(page, ".prx-review-header button");
					const bar = await rectOf(page, "#praxity-page-nav");
					const toolbar = await rectOf(page, ".prx-review-sidebar--collapsed");
					expect(toolbar.bottom).toBeLessThanOrEqual(bar.top + 0.5);
					expect(toolbar.left).toBeCloseTo(bar.left + 16, 0);
				});

		if (locale === "en")
			test("steps in flow: Review tools keeps its place, takes focus on activation and folds where it was", async ({
				page,
			}) => {
				await useLayout("steps");
				await page.setViewportSize({ width: 640, height: 400 });
				await page.goto(await middlePage(page, url));
				const tools = page.locator(".prx-review-tools");
				const pinButton = page.locator(".prx-review-pin");
				await expect(page.locator(".prx-review-sidebar--collapsed")).toHaveAttribute(
					"data-dock",
					"flow",
				);
				await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
				const before = await tools.boundingBox();
				if (!before) throw new Error("Missing Review tools geometry");
				const centre = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
				await page.mouse.click(centre.x, centre.y);
				await expect(tools).toHaveAttribute("aria-expanded", "true");
				const after = await tools.boundingBox();
				for (const key of ["x", "y", "width", "height"] as const)
					expect(after?.[key]).toBeCloseTo(before[key], 0);
				expect(await focusInView(page, "prx-review-tools")).toBe(true);
				await page.mouse.click(centre.x, centre.y);
				await expect(tools).toHaveAttribute("aria-expanded", "false");
				await expect(pinButton).toHaveAttribute("aria-pressed", "false");
				await tools.click();
				await tools.focus();
				await page.keyboard.press("Tab");
				await page.keyboard.press("Tab");
				await expect(page.locator(".prx-review-choose")).toBeFocused();
				await page.evaluate(() =>
					(document.querySelector(".prx-review-tools") as HTMLButtonElement).click(),
				);
				await expect(tools).toHaveAttribute("aria-expanded", "false");
				await expect(tools).toBeFocused();
			});

		if (locale === "en")
			test("review focus moves to a visible control when the window crosses 1024px", async ({
				page,
			}) => {
				await useLayout("steps");
				await page.setViewportSize({ width: 1000, height: 800 });
				await openFresh(page, await middlePage(page, url));
				const tools = page.locator(".prx-review-tools");
				await tools.focus();
				await page.setViewportSize({ width: 1100, height: 800 });
				await expect
					.poll(() =>
						page.evaluate(() => {
							const focused = document.activeElement;
							return Boolean(
								focused?.closest(".prx-review-header") && focused.getClientRects().length,
							);
						}),
					)
					.toBe(true);
				await page.locator(".prx-review-toggle").focus();
				await page.setViewportSize({ width: 1000, height: 800 });
				await expect(tools).toBeFocused();
			});

		const authoringButton = (page: Page) => page.locator(".prx-review-authoring-button");
		const authoringMenu = (page: Page) => page.locator(".prx-review-authoring-menu");
		const menuAnswers = (page: Page) =>
			page.locator(".prx-review-authoring-menu > .prx-review-show-answers");
		const stackAnswers = (page: Page) =>
			page.locator(".prx-review-header-actions > .prx-review-show-answers");
		const answersOn = (page: Page) =>
			page.evaluate(() => document.documentElement.classList.contains("prx-review-answers"));
		async function authoringOverlaps(page: Page) {
			return page.evaluate(() => {
				const box = (node: Element) => {
					const rect = node.getBoundingClientRect();
					return rect.width > 0 && rect.height > 0 && getComputedStyle(node).visibility !== "hidden"
						? rect
						: null;
				};
				const own = [
					...document.querySelectorAll(".prx-review-authoring-button, .prx-review-authoring-menu"),
				]
					.map(box)
					.filter((rect): rect is DOMRect => rect !== null);
				const hits: string[] = [];
				for (const node of document.querySelectorAll(
					'a[href], button, input, select, summary, [role="toolbar"], .praxity-a11y-pill, .praxity-toolbar-context, .praxity-brand-title, .praxity-narration-controls, .prx-review-sidebar--local',
				)) {
					if (node.closest(".prx-review-authoring")) continue;
					const rect = box(node);
					if (!rect) continue;
					for (const mine of own)
						if (
							rect.left < mine.right - 0.5 &&
							mine.left < rect.right - 0.5 &&
							rect.top < mine.bottom - 0.5 &&
							mine.top < rect.bottom - 0.5
						)
							hits.push(
								`${node.tagName.toLowerCase()}.${String(node.className).split(" ")[0]} ${node.getAttribute("aria-label") ?? node.textContent?.trim().slice(0, 30)}`,
							);
				}
				const inside = own.every(
					(rect) =>
						rect.left >= 0 &&
						rect.top >= 0 &&
						rect.right <= innerWidth &&
						rect.bottom <= innerHeight,
				);
				return { own: own.length, hits, inside };
			});
		}
		async function expectAuthoringClear(page: Page, open: boolean) {
			await settle(page);
			for (const fraction of [0, 0.5]) {
				await page.evaluate((fraction) => {
					const root = document.documentElement;
					window.scrollTo(0, Math.round((root.scrollHeight - root.clientHeight) * fraction));
				}, fraction);
				await settle(page);
				const result = await authoringOverlaps(page);
				expect(result.own).toBe(open ? 2 : 1);
				expect(result.hits).toEqual([]);
				expect(result.inside).toBe(true);
			}
			await page.evaluate(() => window.scrollTo(0, 0));
		}
		const focusOnVisibleControl = (page: Page) =>
			page.evaluate(() => {
				const focused = document.activeElement;
				return Boolean(
					focused &&
						focused !== document.body &&
						focused.getClientRects().length &&
						getComputedStyle(focused).visibility !== "hidden",
				);
			});
		async function closeComments(page: Page) {
			const close = page.getByRole("button", { name: copy.close, exact: true });
			if (await close.isVisible()) await close.click();
			await expect(page.locator(".prx-review-sidebar--collapsed")).toHaveCount(1);
		}

		if (locale === "en")
			for (const archetype of ["sidebar", "bottomBar", "steps"] as const)
				test(`${archetype} Authoring at 1280x800 opens and closes by keyboard and pointer, toggles Show answers and stays clear of learner controls`, async ({
					page,
				}) => {
					await useLayout(archetype, { narration: true });
					await page.setViewportSize({ width: 1280, height: 800 });
					const button = authoringButton(page);
					const menu = authoringMenu(page);
					const item = menuAnswers(page);
					for (const dir of ["ltr", "rtl"] as const) {
						await openFresh(page, url);
						if (dir === "rtl")
							await page.evaluate(() => {
								document.documentElement.dir = "rtl";
							});
						await expect(button).toBeVisible();
						await expect(stackAnswers(page)).toBeHidden();
						await expect(menu).toBeHidden();
						await expectAuthoringClear(page, false);

						await button.focus();
						await page.keyboard.press("Enter");
						await expect(button).toHaveAttribute("aria-expanded", "true");
						await expect(item).toBeFocused();
						await expectAuthoringClear(page, true);
						await page.keyboard.press("Escape");
						await expect(menu).toBeHidden();
						await expect(button).toBeFocused();

						await button.click();
						await expect(menu).toBeVisible();
						await button.click();
						await expect(menu).toBeHidden();
						await expect(button).toBeFocused();

						await button.click();
						await expect(item).toBeFocused();
						const heading = await page.locator("#main-content h1").first().boundingBox();
						if (!heading) throw new Error("Missing heading geometry");
						const outside = {
							x: dir === "rtl" ? heading.x + heading.width - 4 : heading.x + 4,
							y: heading.y + heading.height / 2,
						};
						expect(
							await page.evaluate(
								({ x, y }) => !document.elementFromPoint(x, y)?.closest(".prx-review-authoring"),
								outside,
							),
						).toBe(true);
						await page.mouse.click(outside.x, outside.y);
						await expect(menu).toBeHidden();
						await expect(button).toHaveAttribute("aria-expanded", "false");
						await expect(page.locator("#main-content")).toBeFocused();

						await expandComments(page);
						await expect(page.locator(panelSelector)).not.toHaveClass(
							/prx-review-sidebar--collapsed/,
						);
						await expectAuthoringClear(page, false);
						await button.click();
						await expectAuthoringClear(page, true);
						await page.keyboard.press("Escape");
						await closeComments(page);

						const listen = page.locator(".praxity-narration-toggle").first();
						await expect(listen).toBeVisible();
						await listen.click();
						await expect(page.locator(".praxity-narration-controls").first()).toBeVisible();
						await expectAuthoringClear(page, false);
						await button.click();
						await expectAuthoringClear(page, true);
						await page.keyboard.press("Escape");
						await expandComments(page);
						await expectAuthoringClear(page, false);
						await button.click();
						await expectAuthoringClear(page, true);
						await page.keyboard.press("Escape");
						await closeComments(page);
					}

					await openFresh(page, url);
					const key = page.locator("[data-praxity-answer-key]").first();
					await expect(key).toBeHidden();
					await button.click();
					await item.click();
					expect(await answersOn(page)).toBe(true);
					await expect(item).toHaveAttribute("aria-pressed", "true");
					await expect(key).toBeVisible();
					await expect(key).toContainText("Check the overnight forecast");
					await page.keyboard.press("Escape");
					await page.locator('a[data-page-direction="next"]').first().click();
					await expect(page.locator("h1").first()).not.toHaveText("Sort the seedlings");
					await expect(button).toHaveCount(0);
					await page.locator('a[data-page-direction="previous"]').first().click();
					await expect(key).toBeVisible();
					expect(await answersOn(page)).toBe(true);
					await button.click();
					await expect(item).toHaveAttribute("aria-pressed", "true");
					await item.click();
					await expect(key).toBeHidden();
				});

		if (locale === "en")
			test("steps without a top bar: Authoring sits at the top and stays clear of learner controls", async ({
				page,
			}) => {
				await useLayout("steps", { topBar: false });
				await page.setViewportSize({ width: 1280, height: 800 });
				await openFresh(page, url);
				await expect(page.locator(".praxity-top-bar")).toHaveCount(0);
				const button = authoringButton(page);
				await expect(button).toBeVisible();
				expect((await button.boundingBox())?.y).toBeCloseTo(16, 0);
				await expectAuthoringClear(page, false);
				await button.click();
				await expectAuthoringClear(page, true);
				await page.keyboard.press("Escape");
				await expandComments(page);
				await expectAuthoringClear(page, false);
				await button.click();
				await expectAuthoringClear(page, true);
			});

		if (locale === "en")
			for (const archetype of ["sidebar", "bottomBar", "steps"] as const)
				test(`${archetype} phone sizes: Show answers is a 44px Review tools item clear of the learner bar`, async ({
					page,
				}) => {
					await useLayout(archetype);
					const tools = page.locator(".prx-review-tools");
					const item = stackAnswers(page);
					for (const [width, height] of [
						[390, 844],
						[320, 640],
					] as const) {
						await page.setViewportSize({ width, height });
						await openFresh(page, url);
						await expect(authoringButton(page)).toBeHidden();
						await expect(item).toBeHidden();
						await tools.click();
						await expect(item).toBeVisible();
						expect((await item.boundingBox())?.height).toBeGreaterThanOrEqual(44);
						expect((await item.innerText()).trim()).toBe("Show answers");
						const bar = page.locator("#praxity-page-nav");
						if (await bar.isVisible()) {
							const barBox = await rectOf(page, "#praxity-page-nav");
							for (const control of await page
								.locator(".prx-review-tools, .prx-review-header-actions > button")
								.all()) {
								if (!(await control.isVisible())) continue;
								const box = await control.evaluate((node) => {
									const rect = node.getBoundingClientRect();
									return { top: rect.top, bottom: rect.bottom };
								});
								expect(box.bottom <= barBox.top + 0.5 || box.top >= barBox.bottom - 0.5).toBe(true);
							}
						}
						await item.click();
						expect(await answersOn(page)).toBe(true);
						await expect(item).toHaveAttribute("aria-pressed", "true");
						await expect(page.locator("[data-praxity-answer-key]").first()).toBeVisible();
						if (await tools.getAttribute("aria-expanded").then((value) => value === "true"))
							await tools.click();
						await expect(item).toBeHidden();
						const menuToggle = page.locator(".praxity-native-menu-toggle:visible").first();
						if (await menuToggle.count()) {
							await menuToggle.click();
							await expect(page.locator("body")).toHaveClass(/praxity-nav-open/);
							await expect(authoringButton(page)).toBeHidden();
						}
					}
					await page.setViewportSize({ width: 1024, height: 800 });
					await openFresh(page, url);
					await expect(item).toBeHidden();
					await expect(authoringButton(page)).toBeVisible();
				});

		if (locale === "en")
			test("Authoring focus moves to a visible control when the window crosses 1024px", async ({
				page,
			}) => {
				await useLayout("steps");
				for (const comments of [false, true]) {
					await page.setViewportSize({ width: 1280, height: 800 });
					await openFresh(page, url);
					if (comments) await expandComments(page);
					await authoringButton(page).click();
					await expect(menuAnswers(page)).toBeFocused();
					await page.setViewportSize({ width: 1000, height: 800 });
					await expect.poll(() => focusOnVisibleControl(page)).toBe(true);
					await expect(authoringMenu(page)).toBeHidden();

					await openFresh(page, url);
					if (comments) await expandComments(page);
					const tools = page.locator(".prx-review-tools");
					if ((await tools.getAttribute("aria-expanded")) !== "true") await tools.click();
					await stackAnswers(page).focus();
					await expect(stackAnswers(page)).toBeFocused();
					await page.setViewportSize({ width: 1100, height: 800 });
					await expect.poll(() => focusOnVisibleControl(page)).toBe(true);
				}
			});

		if (locale === "en")
			test("Guided slides: Show answers in More reveals and hides the answer key", async ({
				page,
			}) => {
				await server.close();
				await writeFile(
					join(projectDir, "course.yaml"),
					courseManifest.replace("lessons:", "moduleDeck: true\nlessons:"),
				);
				await writeFile(
					join(projectDir, "beds.prax"),
					source.replace("title: Growing together", `title: Growing together\nlang: ${locale}`),
				);
				await startServer();
				try {
					await page.setViewportSize({ width: 1280, height: 800 });
					await openFresh(page, url);
					await expect(page.locator(".praxity-deck")).toHaveAttribute("data-ready", "true");
					const key = page.locator(".deck-slide:not([hidden]) [data-praxity-answer-key]");
					await expect(key).toHaveCount(1);
					await expect(key).toBeHidden();
					const more = page.locator("#deck-more-toggle");
					const item = page.locator("#deck-more-panel > .prx-review-show-answers");
					await more.click();
					await item.click();
					expect(await answersOn(page)).toBe(true);
					await expect(item).toHaveAttribute("aria-pressed", "true");
					await expect(key).toBeVisible();
					await expect(key).toContainText("Check the overnight forecast");
					if (!(await item.isVisible())) await more.click();
					await item.click();
					expect(await answersOn(page)).toBe(false);
					await expect(key).toBeHidden();
				} finally {
					await server.close();
					await writeFile(join(projectDir, "course.yaml"), courseManifest);
					await startServer();
				}
			});

		const longAddress = `https://example.com/${"seedlings".repeat(24)}`;
		const notedLinks = `Read [the planting plan](#), [the tray guide](#), [the frost chart](https://example.com/frost), [the label sheet](https://example.org/labels) and [the long checklist](${longAddress}). Keep a small notebook`;
		async function useNotes(archetype: "sidebar" | "steps") {
			await server.close();
			await writeFile(
				join(projectDir, "course.yaml"),
				courseManifest.replace("navArchetype: sidebar", `navArchetype: ${archetype}`),
			);
			await writeFile(
				join(projectDir, "beds.prax"),
				source
					.replace("title: Growing together", `title: Growing together\nlang: ${locale}`)
					.replace("Keep a small notebook", notedLinks),
			);
			await startServer();
		}
		async function dropNotes() {
			await server.close();
			await writeFile(join(projectDir, "course.yaml"), courseManifest);
			await writeFile(
				join(projectDir, "beds.prax"),
				source.replace("title: Growing together", `title: Growing together\nlang: ${locale}`),
			);
			await startServer();
		}
		const notesButton = (page: Page) => page.locator(".prx-review-notes-toggle");
		const openWithNotes = (page: Page) =>
			page.getByRole("button", { name: `${expandName}, Reviewer notes: 5`, exact: true });
		async function expandWithNotes(page: Page) {
			const tools = page.locator(".prx-review-tools");
			if (await tools.isVisible()) await tools.click();
			await openWithNotes(page).click();
		}
		const focusInPanel = (page: Page) =>
			page.evaluate(() =>
				Boolean(document.activeElement?.closest(".prx-review-sidebar:not([hidden])")),
			);
		async function tabToNotes(page: Page) {
			for (let step = 0; step < 12; step++) {
				if (await notesButton(page).evaluate((node) => node === document.activeElement)) return;
				await page.keyboard.press("Tab");
				expect(await focusInPanel(page)).toBe(true);
			}
			throw new Error("Tab never reached Reviewer notes");
		}
		const scrollMoving = (page: Page) =>
			page.evaluate(
				() =>
					new Promise<boolean>((done) => {
						const read = () =>
							scrollY + (document.querySelector(".prx-review-content")?.scrollTop ?? 0);
						const first = read();
						requestAnimationFrame(() => requestAnimationFrame(() => done(read() !== first)));
					}),
			);
		const shownWhole = (page: Page, index: number) =>
			page
				.locator(".prx-review-note")
				.nth(index)
				.evaluate((note) => {
					const rect = note.getBoundingClientRect();
					const area = note.closest(".prx-review-content")?.getBoundingClientRect();
					const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 2);
					const bottom = document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 2);
					return Boolean(
						area &&
							rect.top >= Math.max(0, area.top) &&
							rect.bottom <= Math.min(innerHeight, area.bottom) &&
							top &&
							note.contains(top) &&
							bottom &&
							note.contains(bottom),
					);
				});

		if (locale === "en")
			test("Reviewer notes: at 1280x260 on Steps the last note can be reached and read by keyboard", async ({
				page,
			}) => {
				await useNotes("steps");
				try {
					await page.setViewportSize({ width: 1280, height: 260 });
					await openFresh(page, url);
					await openWithNotes(page).focus();
					await page.keyboard.press("Enter");
					await tabToNotes(page);
					await expect(notesButton(page)).toHaveText("Reviewer notes (5)");
					await page.keyboard.press("Enter");
					await expect(notesButton(page)).toHaveAttribute("aria-expanded", "true");
					await expect(page.locator(".prx-review-note")).toHaveCount(5);
					for (let step = 0; step < 120 && !(await shownWhole(page, 4)); step++) {
						await page.keyboard.press("ArrowDown");
						await expect.poll(() => scrollMoving(page)).toBe(false);
					}
					expect(await shownWhole(page, 4)).toBe(true);
					await expect(page.locator(".prx-review-note").nth(4)).toContainText("the long checklist");
					await expect(notesButton(page)).toBeFocused();
				} finally {
					await dropNotes();
				}
			});

		if (locale === "en")
			test("Reviewer notes: at 320 CSS px long descriptions and locations wrap without horizontal scrolling", async ({
				page,
			}) => {
				await useNotes("sidebar");
				try {
					await page.setViewportSize({ width: 320, height: 640 });
					await openFresh(page, url);
					await expandWithNotes(page);
					await notesButton(page).click();
					await expect(page.locator(".prx-review-note")).toHaveCount(5);
					await expect(page.locator(".prx-review-note").nth(4)).toContainText(longAddress);
					const parts = await page
						.locator(".prx-review-note-text, .prx-review-note-where")
						.evaluateAll((nodes) =>
							nodes.map((node) => {
								const rect = node.getBoundingClientRect();
								return rect.left >= 0 && rect.right <= innerWidth;
							}),
						);
					expect(parts).toEqual(Array(10).fill(true));
					expect(
						await page.evaluate(() => {
							const area = document.querySelector(".prx-review-content");
							return Boolean(
								area &&
									area.scrollWidth <= area.clientWidth &&
									document.documentElement.scrollWidth <= innerWidth,
							);
						}),
					).toBe(true);
				} finally {
					await dropNotes();
				}
			});

		if (locale === "en")
			test("Reviewer notes: at 800x800 opening, reading and closing Comments by keyboard keeps focus in the panel", async ({
				page,
			}) => {
				await useNotes("sidebar");
				try {
					await page.setViewportSize({ width: 800, height: 800 });
					await openFresh(page, url);
					const tools = page.locator(".prx-review-tools");
					if (await tools.isVisible()) {
						await tools.focus();
						await page.keyboard.press("Enter");
					}
					await openWithNotes(page).focus();
					await page.keyboard.press("Enter");
					expect(await focusInPanel(page)).toBe(true);
					await tabToNotes(page);
					await page.keyboard.press("Enter");
					await expect(page.locator(".prx-review-note-text")).toHaveText([
						"Link “the planting plan” goes to “#”, which is a placeholder address.",
						"Link “the tray guide” goes to “#”, which is a placeholder address.",
						"Link “the frost chart” goes to “https://example.com/frost”, which is a placeholder address.",
						"Link “the label sheet” goes to “https://example.org/labels”, which is a placeholder address.",
						`Link “the long checklist” goes to “${longAddress}”, which is a placeholder address.`,
					]);
					await expect(page.locator(".prx-review-note-where").first()).toHaveText(
						/^In the block that starts “Before moving a tray outdoors/,
					);
					await expect(notesButton(page)).toBeFocused();
					await page.keyboard.press("Enter");
					await expect(page.locator(".prx-review-notes-list")).toBeHidden();
					await expect(notesButton(page)).toBeFocused();
					const close = page.getByRole("button", { name: copy.close, exact: true });
					for (
						let step = 0;
						step < 6 && !(await close.evaluate((node) => node === document.activeElement));
						step++
					) {
						await page.keyboard.press("Shift+Tab");
						expect(await focusInPanel(page)).toBe(true);
					}
					await expect(close).toBeFocused();
					await page.keyboard.press("Enter");
					await expect(page.locator(".prx-review-sidebar--collapsed")).toHaveCount(1);
					await expect.poll(() => focusOnVisibleControl(page)).toBe(true);
				} finally {
					await dropNotes();
				}
			});

		if (locale === "en")
			test("Reviewer notes: crossing 720 CSS px with the disclosure focused keeps focus on it", async ({
				page,
			}) => {
				await useNotes("sidebar");
				try {
					await page.setViewportSize({ width: 800, height: 800 });
					await openFresh(page, url);
					await expandWithNotes(page);
					await notesButton(page).focus();
					await page.keyboard.press("Enter");
					await expect(page.locator(".prx-review-note")).toHaveCount(5);
					for (const width of [700, 800, 700]) {
						await page.setViewportSize({ width, height: 800 });
						await expect(notesButton(page)).toBeVisible();
						await expect(notesButton(page)).toBeFocused();
					}
				} finally {
					await dropNotes();
				}
			});
	});
}
