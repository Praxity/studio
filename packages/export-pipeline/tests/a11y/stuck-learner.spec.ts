import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { readLesson, readSelfCheckContent } from "@praxity/grammar";
import { flattenLogicBlocks } from "@praxity/shared-blocks/logic/flatten-blocks";
import AdmZip from "adm-zip";
import { compileCourse, deployCourse, selfCheckContentInput } from "../../src/build";

const partFailed =
	"Part of this page didn't load. Your answers here may not be saved, and you may not be able to continue. Copy any text you want to keep, then reload the page.";
const selfCheck =
	"::: self-check Explain why. {required=true}\nmodel: It is safer.\n:: Reason\nmissed: Give the reason.\n:::\n";
const tabs = "::: tabs\n:: Before\nTurn it off.\n:: After\nTurn it on.\n:::\n";
const rule =
	'::: rule\nif: block:sure.value is 2\nthen: disableCompletion because "Pick another."\n:::\n';
const rating = "::: rating Rate it {name=sure}\n1. Low\n2. High\n:::\n";
const lines = Array.from({ length: 40 }, (_, index) => `Line ${index + 1}.`).join("\n\n");
const second = "\n# Second page\n\nThe end.\n";
const courses = {
	tabs: `# Practice\n\n${selfCheck}\n${tabs}${second}`,
	rules: `# Practice\n\n${selfCheck}\n${tabs}\n${rating}\n${rule}${second}`,
	accordion: `# Practice\n\n::: accordion\n:: First\n${lines}\n:: Second\n${lines}\n\n::: checklist {required=true}\n- [ ] Only task\n:::\n:::\n${second}`,
	cards: `# Practice\n\n::: cards {layout=slides}\n:: One\nFront one.\n::: back\nBack one.\n:::\n:: Two\n${lines}\n::: back\n::: checklist {required=true}\n- [ ] Only task\n:::\n:::\n:::\n${second}`,
	grid: `# Practice\n\n${rating}\n::: cards {name=supplies layout=grid}\n:: One\nFront one.\n::: back\nBack one.\n:::\n:: Two\nFront two.\n::: back\nBack two.\n:::\n:::\n\n::: rule\nif: block:sure.value isNot 2\nthen: require @supplies\n:::\n${second}`,
	holder: `# Practice\n\n${rating}\n::: accordion {name=reasons}\n:: First\n${selfCheck.replace(" {required=true}", "")}:::\n\n::: rule\nif: block:sure.value isNot 2\nthen: require @reasons\n:::\n${second}`,
	group: `# Practice\n\n::: group Check {passingScore=80}\n::: choice First {name=first scored attempts=1}\n(x) Yes\n( ) No\n:::\n::: choice Second {scored attempts=1 visible="block:first.isCorrect is true"}\n(x) Up\n( ) Down\n:::\n:::\n${second}`,
	earlier: `# First page\n\n${selfCheck.replace("required=true", "name=why")}\n# Waiting page\n\n${lines}\n\n::: rule\nif: block:why.isCompleted is false\nthen: disableCompletion because "Finish the first page."\n:::\n${second}`,
} as const;
type Course = keyof typeof courses;

let directory: string;
let waitingPage: string;
const paths = {} as Record<Course, string>;

test.beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), "stuck-learner-"));
	for (const [name, source] of Object.entries(courses)) {
		const read = readLesson(source);
		expect(read.errors).toEqual([]);
		const artifact = await compileCourse({
			id: `stuck-learner-${name}`,
			title: "Practice",
			sourceLocale: "en",
			content: read.pages.map((page) => ({
				...page,
				lessonId: "practice",
				lessonTitle: "Practice",
			})),
			selfCheckContents: flattenLogicBlocks(read.blocks)
				.filter((block) => block.type === "selfCheck")
				.map((block) => selfCheckContentInput(block.id, readSelfCheckContent(read, block.id))),
		});
		try {
			new AdmZip((await deployCourse(artifact, { format: "html" })).zip).extractAllTo(
				join(directory, name),
			);
			paths[name as Course] = `${name}/${artifact.manifest.pages[0].slug}.html`;
			if (name === "earlier") waitingPage = `${name}/${artifact.manifest.pages[1].slug}.html`;
		} finally {
			await artifact.dispose();
		}
	}
});
test.afterAll(() => rm(directory, { recursive: true, force: true }));

test.beforeEach(({ page }) =>
	page.route("https://course.example/**", async (route) => {
		const { pathname } = new URL(route.request().url());
		const body = await readFile(join(directory, pathname)).catch(() => undefined);
		const type = pathname.match(/\.(\w+)$/)?.[1] ?? "";
		await route.fulfill(
			body
				? {
						body,
						contentType:
							{ html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css" }[type] ??
							"application/octet-stream",
					}
				: { status: 404 },
		);
	}),
);

const open = (page: Page, course: Course, waitUntil: "load" | "domcontentloaded" = "load") =>
	page.goto(`https://course.example/${paths[course]}`, { waitUntil });
const fail = (page: Page, script: string) =>
	page.route(`**/${script}-*.js`, (route) => route.abort("failed"));
const devicePixelsCutOff = (target: Locator) =>
	target.evaluate(
		(element) =>
			new Promise<number>((resolve) => {
				const observer = new IntersectionObserver(
					([{ boundingClientRect: all, intersectionRect }]) => {
						observer.disconnect();
						const { top, right, bottom, left } = intersectionRect;
						resolve(
							Math.max(top - all.top, all.right - right, all.bottom - bottom, left - all.left) *
								devicePixelRatio,
						);
					},
				);
				observer.observe(element);
				requestAnimationFrame(() => {});
			}),
	);
const next = (page: Page) => page.locator("#praxity-page-nav [data-page-number='2']").first();
const answer = (page: Page) => page.locator("[data-self-check] textarea");
const complete = async (page: Page) => {
	await answer(page).fill("It is safer.");
	await page.locator('[data-self-check-action="check"]').click();
	await page.locator('[data-self-check-action="show-feedback"]').click();
};

for (const course of ["tabs", "rules"] as const)
	test(`${course}: the learner finishes the self-check and goes on when the tabs file fails`, async ({
		page,
	}) => {
		await fail(page, "island-tabs");
		await open(page, course);
		await expect(answer(page)).toBeEditable();
		await complete(page);
		await expect(page.locator("[data-completion-reason]")).toHaveCount(0);
		await next(page).click();
		await expect(page.getByText("The end.")).toBeVisible();
	});

test("a course with rules opened as a file can be finished", async ({ page }) => {
	await page.goto(pathToFileURL(join(directory, paths.rules)).href);
	await expect(answer(page)).toBeEditable();
	await complete(page);
	await expect(page.locator("[data-completion-reason]")).toHaveCount(0);
	await next(page).click();
	await expect(page.getByText("The end.")).toBeVisible();
});

test("when the rules file fails, Next says so and Retry brings the page back", async ({ page }) => {
	await fail(page, "island-logic");
	await open(page, "rules");
	const reason = page.locator("[data-completion-reason]");
	await expect(reason).toContainText(partFailed);
	await expect(next(page)).toHaveAttribute("aria-disabled", "true");
	await page.unroute("**/island-logic-*.js");
	await reason.getByRole("button", { name: "Retry", exact: true }).click();
	await expect(answer(page)).toBeEditable();
	await expect(reason).toHaveCount(0);
	await expect(next(page)).not.toHaveAttribute("aria-disabled", "true");
});

test("Check keeps unsaved text the browser puts back after Back", async ({ page, browserName }) => {
	test.skip(browserName === "webkit", "Not measured in WebKit");
	await fail(page, "island-self-check");
	await open(page, "tabs");
	await expect(answer(page)).toBeEditable();
	await answer(page).pressSequentially("It is safer.");
	await page.unroute("**/island-self-check-*.js");
	await open(page, "accordion");
	await page.goBack();
	await expect(page.locator("[data-self-check-comparison]")).toBeAttached();
	await expect(answer(page)).toBeEditable();
	await expect(answer(page)).toHaveValue("It is safer.");
	await page.locator('[data-self-check-action="check"]').click();
	await expect(page.locator("[data-self-check-parts]")).toBeVisible();
	await expect(answer(page)).toHaveValue("It is safer.");
});

test("Next opens the closed section that holds a required activity and shows the message", async ({
	page,
}) => {
	await open(page, "accordion");
	const sections = page.locator('[data-island="accordion"] [data-disclosure-trigger]');
	await sections.first().click();
	await expect(sections.first()).toHaveAttribute("aria-expanded", "true");
	await next(page).click();
	await expect(sections.last()).toHaveAttribute("aria-expanded", "true");
	await expect(sections.first()).toHaveAttribute("aria-expanded", "false");
	await expect(page.locator(".praxity-required-message")).toBeInViewport({ ratio: 1 });
	await expect(page.locator('[data-block-type="checklist"] :focus')).toBeInViewport();
});

test("a keyboard learner is led to a required activity on the back of another slide", async ({
	page,
}) => {
	await open(page, "cards");
	const turn = page.locator('[data-card-index="1"] [data-card-flip]');
	const message = page.locator(".praxity-required-message");
	const task = page.locator('[data-block-type="checklist"] input');
	const goNext = async () => {
		await next(page).focus();
		await page.keyboard.press("Enter");
	};
	await expect(turn).toHaveAttribute("aria-expanded", "false");
	await expect(page.locator('[data-island="nav"]').first()).toHaveAttribute("data-hydrated", "");
	await goNext();
	await expect(turn).toBeFocused();
	await expect(turn).toBeInViewport();
	await expect(turn).toHaveAttribute("aria-expanded", "false");
	await expect(turn).toHaveAccessibleDescription("Please complete this checklist");
	await expect(message).toBeInViewport();
	await expect.poll(() => devicePixelsCutOff(message)).toBeLessThan(1);
	await page.keyboard.press("Enter");
	await expect(turn).toHaveAttribute("aria-expanded", "true");
	await expect(page.locator('[data-island="checklist"]')).toHaveAttribute("data-hydrated", "");
	await goNext();
	await expect(task).toBeFocused();
	await expect(message).toBeInViewport();
	await expect.poll(() => devicePixelsCutOff(message)).toBeLessThan(1);
	await page.keyboard.press("Space");
	await goNext();
	await expect(page.getByText("The end.")).toBeVisible();
});

test("a rule that requires a grid of cards lets the learner go on once each card is turned", async ({
	page,
}) => {
	await open(page, "grid");
	const cards = page.locator("[data-card-flip]");
	const message = page.locator(".praxity-required-message");
	await expect(cards.last()).toHaveAttribute("aria-expanded", "false");
	await expect(page.locator('[data-island="nav"]').first()).toHaveAttribute("data-hydrated", "");
	await expect(page.locator('[data-required="true"]')).toBeVisible();
	await next(page).click();
	await expect(message).toHaveText("Please review these cards");
	await cards.first().click();
	await next(page).click();
	await expect(message).toHaveText("Please review these cards");
	await cards.last().click();
	await next(page).click();
	await expect(page.getByText("The end.")).toBeVisible();
});

test("a rule that requires an accordion lets the learner go on once the self-check in it is done", async ({
	page,
}) => {
	await open(page, "holder");
	await expect(page.locator('[data-island="nav"]').first()).toHaveAttribute("data-hydrated", "");
	await expect(page.locator('[data-required="true"]')).toBeVisible();
	await next(page).click();
	await expect(page.locator(".praxity-required-message")).toHaveText(
		"Write an answer, check its parts, then show feedback to complete this activity.",
	);
	await page.locator('[data-island="accordion"] [data-disclosure-trigger]').click();
	await expect(answer(page)).toBeEditable();
	await complete(page);
	await next(page).click();
	await expect(page.getByText("The end.")).toBeVisible();
});

const groupPage = (page: Page) => ({
	submit: page.getByRole("button", { name: "Submit all" }),
	results: page.locator("[data-assessment-group-results]"),
	later: page.locator(".praxity-block", { hasText: "Second" }).last(),
	pick: (name: string) => page.getByRole("radio", { name, exact: true }).check(),
});

test("a group gives its result without the question that stays hidden, and keeps it after a reload", async ({
	page,
}) => {
	await open(page, "group");
	const { submit, results, later, pick } = groupPage(page);
	await expect(submit).toBeEnabled();
	await expect(later).toBeHidden();
	await pick("No");
	await submit.click();
	for (const visit of ["submitted", "reopened"]) {
		await expect(results, visit).toContainText("0 of 1 correct · Score: 0% - Not passed");
		await expect(results, visit).not.toContainText("Second");
		await expect(later, visit).toBeHidden();
		if (visit === "submitted") await page.reload();
	}
	await next(page).click();
	await expect(page.getByText("The end.")).toBeVisible();
});

for (const slow of [false, true])
	test(`a group counts the question its own answers reveal${slow ? " when the rules script is slow" : ""}`, async ({
		page,
	}) => {
		let release = () => {};
		if (slow) {
			const held = new Promise<void>((resolve) => {
				release = resolve;
			});
			await page.route("**/island-logic-*.js", async (route) => {
				await held;
				await route.fallback();
			});
		}
		await open(page, "group", slow ? "domcontentloaded" : "load");
		const { submit, results, later, pick } = groupPage(page);
		await expect(submit).toBeEnabled();
		await pick("Yes");
		await submit.click();
		if (slow) {
			await expect(page.locator('[data-result="correct"]').first()).toBeVisible();
			await page.waitForTimeout(300);
			await expect(later).toBeHidden();
			await expect(results).toBeEmpty();
			release();
		} else {
			await expect(
				page.getByText("Answer all required questions before submitting.").first(),
			).toBeVisible();
		}
		await expect(later).toBeVisible();
		await expect(results).not.toContainText("correct");
		await pick("Down");
		await submit.click();
		await expect(results).toContainText("1 of 2 correct · Score: 50% - Not passed");
		await page.reload();
		await expect(results).toContainText("1 of 2 correct · Score: 50% - Not passed");
	});

for (const width of [320, 1280])
	test(`a page that waits for an earlier self-check says when its script fails, at ${width} px`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 720 });
		const notice = page.locator("[data-load-notice]");
		const bar = page.locator("#praxity-page-nav");
		const goOn = bar.locator("[data-page-number='3']").first();
		await fail(page, "island-self-check");
		await page.goto(`https://course.example/${waitingPage}`);
		await expect(notice).toHaveText(partFailed);
		await expect(page.locator("#praxity-live-region")).toHaveText(partFailed);
		for (const press of ["first", "second"]) {
			await page.evaluate(() => window.scrollTo(0, 0));
			await expect(notice, press).not.toBeInViewport();
			if (press === "first") await expect(notice).not.toBeFocused();
			await goOn.click();
			await expect(notice, press).toBeFocused();
			await expect(notice, press).toBeInViewport({ ratio: 1 });
			const [text, nav] = [await notice.boundingBox(), await bar.boundingBox()];
			expect((text?.y ?? 0) + (text?.height ?? 0), press).toBeLessThanOrEqual(nav?.y ?? 0);
		}
		await expect(page).toHaveURL(`https://course.example/${waitingPage}`);

		await page.unroute("**/island-self-check-*.js");
		await page.reload();
		await expect(page.locator("[data-completion-reason]")).toContainText("Finish the first page.");
		await expect(notice).toHaveCount(0);
	});
