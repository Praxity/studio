import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type FrameLocator, type Page, test } from "@playwright/test";
import { readLesson, readSelfCheckContent } from "@praxity/grammar";
import AdmZip from "adm-zip";
import { compileCourse, deployCourse, selfCheckContentInput } from "../../src/build";

const refused = {
	en: "Your progress could not be saved. To continue, close this course and open it again.",
	fr: "Votre progression n’a pas pu être enregistrée. Pour continuer, fermez ce cours et ouvrez-le de nouveau.",
};
const answerRefused = "This answer could not be saved. Your previously saved progress is kept.";
const pages = "# First page\n\nText.\n\n# Second page\n\nMore text.\n\n# Third page\n\nThe end.\n";
const choice =
	"::: choice Choose safely {scored points=10 attempts=1}\n(x) Stop\n( ) Continue\n:::\n";
const question = `# First page\n\n${choice}\n# Second page\n\nText.\n`;
const slides = `# First page\n\nText.\n\n# Second page\n\n${choice.replace("points=10 attempts=1", "required=false")}\n# Third page\n\nThe end.\n`;
const steps = (from: number, to: number) =>
	Array.from({ length: to - from }, (_, n) => `## Step ${from + n}\n\nCheck the machine.\n`).join(
		"\n",
	);
const long = `---\nvariables:\n  ready: false\n---\n\n# First page\n\n${steps(1, 20)}\n::: checklist {name=checks}\n- [ ] Turn it off\n:::\n\n${steps(20, 40)}\n::: rule\nif: block:checks.isCompleted is true\nthen: set ready = true\n:::\n\n# Second page\n\n${steps(1, 20)}`;
const waiting =
	'# First page\n\n::: self-check Explain why. {name=why}\nmodel: It is safer.\n:: Reason\nmissed: Give the reason.\n:::\n\n# Waiting page\n\nText.\n\n::: rule\nif: block:why.isCompleted is false\nthen: disableCompletion because "Finish the first page."\n:::\n\n# Third page\n\nThe end.\n';
const early = `---
variables:
  done: 0
---

# First page

::: checklist Before you start {name=checks}
- [ ] Turn it off
- [ ] Lock it
:::

::: rating How sure are you? {name=sure}
1. Not sure
2. Fairly sure
3. Very sure
:::

::: rating How ready are you? {name=ready style=slider}
1. Not ready
2. Nearly ready
3. Ready
:::

::: signature I have read the steps {name=signed mode=type}
:::

::: rule
if: block:checks.isCompleted is true
then: add done + 1
:::

Times finished: {{done}}.

::: note Rated {name=rated hide}
You rated it.
:::

::: rule
if: block:sure.isCompleted is true
then: show @rated
:::

# Second page

More text.
`;
const courses = {
	scorm12: { source: pages, format: "scorm12", lang: "en" },
	scorm2004: { source: pages, format: "scorm2004", lang: "fr" },
	deck: { source: slides, format: "scorm12", lang: "en" },
	question12: { source: question, format: "scorm12", lang: "en" },
	question2004: { source: question, format: "scorm2004", lang: "en" },
	long: { source: long, format: "scorm2004", lang: "en" },
	waiting: { source: waiting, format: "scorm2004", lang: "en" },
	early12: { source: early, format: "scorm12", lang: "en" },
	early2004: { source: early, format: "scorm2004", lang: "en" },
} as const;
type Course = keyof typeof courses;
type Refusal = "Initialize" | "Commit";

let directory: string;
const slugs = {} as Record<Course, string[]>;

test.beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), "save-refused-"));
	await Promise.all(
		Object.entries(courses).map(async ([name, { source, format, lang }]) => {
			const read = readLesson(source);
			expect(read.errors).toEqual([]);
			const artifact = await compileCourse({
				id: `save-refused-${name}`,
				title: "Practice",
				sourceLocale: lang,
				content: read.pages.map((page) => ({
					...page,
					lessonId: "practice",
					lessonTitle: "Practice",
				})),
				selfCheckContents: read.blocks
					.filter((block) => block.type === "selfCheck")
					.map((block) => selfCheckContentInput(block.id, readSelfCheckContent(read, block.id))),
				...(name === "deck" ? { navigationStyle: "slides" as const, moduleDeck: {} } : {}),
			});
			try {
				new AdmZip((await deployCourse(artifact, { format })).zip).extractAllTo(
					join(directory, name),
				);
				slugs[name as Course] = artifact.manifest.pages.map((page) => page.slug);
			} finally {
				await artifact.dispose();
			}
		}),
	);
});
test.afterAll(() => rm(directory, { recursive: true, force: true }));

function heldScripts(matching = /\/island-(?:checklist|rating|signature)-/) {
	let release = () => {};
	const scripts = {
		matching,
		fail: false,
		held: undefined as Promise<void> | undefined,
		hold() {
			scripts.held = new Promise((resolve) => {
				release = resolve;
			});
		},
		release() {
			scripts.held = undefined;
			release();
		},
	};
	scripts.hold();
	return scripts;
}

async function launch(
	page: Page,
	course: Course,
	refuses?: Refusal,
	...scripts: ReturnType<typeof heldScripts>[]
): Promise<FrameLocator> {
	await page.route("https://lms.example/**", async (route) => {
		const { pathname } = new URL(route.request().url());
		if (pathname === "/launch") {
			await route.fulfill({
				contentType: "text/html; charset=utf-8",
				body: `<!doctype html><title>LMS</title><style>body{margin:0}iframe{border:0;width:100vw;height:100vh}</style><script>
const values = {};
const lms = { refuses: ${JSON.stringify(refuses ?? "")}, calls: [] };
let error = "0";
let started = false;
const call = (name, result) => {
	lms.calls.push(name);
	const refused = lms.refuses === name;
	if (name === "Initialize") started = !refused;
	error = refused ? "101" : started ? "0" : "301";
	return error === "0" ? result() : name === "GetValue" ? "" : "false";
};
const api = {
	Initialize: () => call("Initialize", () => "true"),
	Commit: () => call("Commit", () => "true"),
	GetValue: (key) => call("GetValue", () => values[key] ?? ""),
	SetValue: (key, value) => call("SetValue", () => ((values[key] = value), "true")),
	GetLastError: () => error,
	GetErrorString: () => "",
	GetDiagnostic: () => "",
};
api.Terminate = () => call("Terminate", () => "true");
window.API_1484_11 = api;
window.API = Object.fromEntries(Object.entries(api).map(([name, run]) => ["LMS" + (name === "Terminate" ? "Finish" : name), run]));
</script><iframe src="/${course}/${slugs[course][0]}.html"></iframe>`,
			});
			return;
		}
		const script = scripts.find(({ matching }) => matching.test(pathname));
		await script?.held;
		if (script?.fail) return route.abort();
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
	});
	await page.goto("https://lms.example/launch", { waitUntil: scripts.length ? "commit" : "load" });
	return page.frameLocator("iframe");
}

const lms = (page: Page) =>
	page.evaluate(() => {
		const { calls } = Function("return lms")() as { calls: string[] };
		return [...calls];
	});
const refuse = (page: Page, name: Refusal) =>
	page.evaluate((name) => {
		(Function("return lms")() as { refuses: string }).refuses = name;
	}, name);
const next = (course: FrameLocator, pageNumber: number) =>
	course.locator(`#praxity-page-nav [data-page-number="${pageNumber}"]`).first();
const notice = (course: FrameLocator) => course.locator("[data-save-notice]");

for (const name of ["scorm12", "scorm2004"] as const) {
	const text = refused[courses[name].lang];

	test(`${name}: every page after a refused save says so, and the LMS gets no more calls`, async ({
		page,
	}) => {
		const course = await launch(page, name);
		await expect.poll(() => lms(page)).toContain("Initialize");
		await expect(notice(course)).toHaveCount(0);
		await refuse(page, "Commit");
		await next(course, 2).click();
		await expect(course.getByText("More text.")).toBeVisible();
		await expect(notice(course)).toHaveText(text);
		await expect(notice(course)).toBeInViewport({ ratio: 1 });
		await expect(notice(course)).toHaveRole("status");
		const calls = await lms(page);
		expect(calls.at(-1)).toBe("Commit");
		await next(course, 3).click();
		await expect(course.getByText("The end.")).toBeVisible();
		await expect(notice(course)).toHaveText(text);
		expect(await lms(page)).toEqual(calls);
	});

	test(`${name}: the page says so when the LMS refuses to start`, async ({ page }) => {
		const course = await launch(page, name, "Initialize");
		await expect(notice(course)).toHaveText(text);
		expect(await lms(page)).not.toContain("SetValue");
		if (process.env.NOTICE_SHOTS)
			await page.screenshot({ path: `${process.env.NOTICE_SHOTS}/${name}-start.png` });
	});
}

for (const name of ["question12", "question2004"] as const)
	test(`${name}: a refused start stops the question and the page says so`, async ({ page }) => {
		const course = await launch(page, name, "Initialize");
		const activity = course.locator('[data-island="assessment"]');
		await expect(activity).toContainText(answerRefused);
		await activity.getByRole("radio", { name: /Stop/ }).check();
		await expect(activity.getByRole("button", { name: "Submit", exact: true })).toBeDisabled();
		await expect(notice(course)).toHaveText(refused.en);
		expect(await lms(page)).not.toContain("SetValue");
	});

test("a refusal while the learner answers leaves the question's message alone", async ({
	page,
}) => {
	const course = await launch(page, "question2004");
	const activity = course.locator('[data-island="assessment"]');
	await activity.getByRole("radio", { name: /Stop/ }).check();
	await refuse(page, "Commit");
	await activity.getByRole("button", { name: "Submit", exact: true }).click();
	await expect(activity).toContainText(answerRefused);
	await expect(notice(course)).toHaveCount(0);
	await next(course, 2).click();
	await expect(notice(course)).toHaveText(refused.en);
});

test("in a deck, the page message follows a refused answer on the next slide", async ({ page }) => {
	const course = await launch(page, "deck");
	await course.locator("#deck-next").click();
	const activity = course.locator('[data-island="assessment"]');
	await activity.getByRole("radio", { name: /Stop/ }).check();
	await refuse(page, "Commit");
	await activity.getByRole("button", { name: "Submit", exact: true }).click();
	await expect(activity).toContainText(answerRefused);
	await expect(notice(course)).toHaveCount(0);
	await course.locator("#deck-previous").click();
	await expect(notice(course)).toHaveText(refused.en);
	await expect(course.locator("#deck-status")).toBeEmpty();
});

test("a deck says so above its slides, once, on a slide with a question too", async ({ page }) => {
	const course = await launch(page, "deck");
	await expect(course.locator(".praxity-deck[data-ready='true']")).toBeVisible();
	await expect(notice(course)).toHaveCount(0);
	await refuse(page, "Commit");
	await course.locator("#deck-next").click();
	await expect(course.locator('[data-island="assessment"]')).toContainText(answerRefused);
	await expect(notice(course)).toHaveText(refused.en);
	await expect(notice(course)).toBeInViewport({ ratio: 1 });
	await course.locator("#deck-next").click();
	await expect(
		course.locator("[data-deck-slide]:not([hidden])").getByText("The end."),
	).toBeVisible();
	await expect(notice(course)).toHaveCount(1);
	await expect(course.locator("#deck-status")).toBeEmpty();
	if (process.env.NOTICE_SHOTS)
		await page.screenshot({ path: `${process.env.NOTICE_SHOTS}/deck.png` });
});

test("the message fits a 320-pixel window at 200% text", async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 568 });
	for (const name of ["scorm2004", "deck"] as const) {
		const course = await launch(page, name, "Initialize");
		await expect(notice(course)).toBeVisible();
		await course.locator("html").evaluate((root) => {
			root.style.fontSize = "200%";
		});
		const box = await notice(course).boundingBox();
		if (!box) throw new Error("Nothing to measure");
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(320);
		await page.unroute("https://lms.example/**");
	}
});

for (const width of [320, 1280])
	test(`when a rule's save is refused far down a long page, nothing the learner uses moves (${width} px)`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 720 });
		const course = await launch(page, "long");
		await expect.poll(() => lms(page)).toContain("Commit");
		const task = course.getByRole("checkbox", { name: "Turn it off" });
		await expect(task).toBeEnabled();
		await task.evaluate((box) => box.scrollIntoView({ block: "center", behavior: "instant" }));
		await task.focus();
		const before = await task.boundingBox();
		await refuse(page, "Commit");
		await page.keyboard.press("Space");
		await expect(notice(course)).toHaveText(refused.en);
		await expect(task).toBeFocused();
		await expect(task).toBeChecked();
		await page.waitForTimeout(300);
		const after = await task.boundingBox();
		expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0))).toBeLessThanOrEqual(1);
	});

for (const width of [320, 1280])
	test(`the message is in view on arrival at a long page after a refused save (${width} px)`, async ({
		page,
	}) => {
		await page.setViewportSize({ width, height: 720 });
		const course = await launch(page, "long");
		await expect.poll(() => lms(page)).toContain("Commit");
		await refuse(page, "Commit");
		await next(course, 2).click();
		await expect(course.getByRole("heading", { name: "Second page" })).toBeVisible();
		await expect(notice(course)).toHaveText(refused.en);
		await expect(notice(course)).toBeInViewport({ ratio: 1 });
		const covered = await notice(course).evaluate((element) => {
			const { left, top, width, height } = element.getBoundingClientRect();
			return document.elementFromPoint(left + width / 2, top + height / 2) !== element;
		});
		expect(covered).toBe(false);
		if (process.env.NOTICE_SHOTS)
			await page.screenshot({ path: `${process.env.NOTICE_SHOTS}/long-${width}.png` });
	});

for (const refusal of ["Initialize", "Commit"] as const)
	test(`Next on a page that waits for an earlier self-check ${refusal === "Initialize" ? "goes on" : "gives a reason"} after a refused ${refusal}`, async ({
		page,
	}) => {
		const course = await launch(page, "waiting");
		await expect(course.locator("[data-self-check] textarea")).toBeEditable();
		await refuse(page, "Commit");
		if (refusal === "Initialize")
			await page.evaluate((src) => {
				const { API_1484_11: api } = window as unknown as {
					API_1484_11: Record<string, unknown>;
				};
				delete api.__praxityScormSession;
				(Function("return lms")() as { refuses: string }).refuses = "Initialize";
				const frame = document.querySelector("iframe");
				if (frame) frame.src = src;
			}, `/waiting/${slugs.waiting[1]}.html`);
		else await next(course, 2).click();
		await expect(course.getByText("Text.", { exact: true })).toBeVisible();
		await expect(notice(course)).toHaveText(refused.en);
		if (refusal === "Initialize") {
			await next(course, 3).click();
			await expect(course.getByText("The end.")).toBeVisible();
		} else {
			await expect(next(course, 3)).toHaveAttribute("aria-disabled", "true");
			await expect(next(course, 3)).toHaveAccessibleDescription(/Finish the first page\./);
			await expect(course.locator("[data-completion-reason]")).toBeVisible();
		}
	});

const answers = (course: FrameLocator) => ({
	off: course.getByRole("checkbox", { name: "Turn it off" }),
	lock: course.getByRole("checkbox", { name: "Lock it" }),
	sure: course.getByRole("radio", { name: "Very sure" }),
	ready: course.getByRole("slider"),
	name: course.getByRole("textbox"),
	signature: course.locator('[data-island="signature"]'),
});

for (const name of ["early12", "early2004"] as const) {
	test(`${name}: answers given before their scripts run are saved, and rules count them once`, async ({
		page,
	}) => {
		const scripts = heldScripts();
		const course = await launch(page, name, undefined, scripts);
		const { off, lock, sure, ready, name: signer, signature } = answers(course);
		await off.click();
		await lock.focus();
		await page.keyboard.press("Space");
		await sure.focus();
		await page.keyboard.press("Space");
		await ready.focus();
		await page.keyboard.press("End");
		await signer.focus();
		await page.keyboard.type("Ada");
		await expect.poll(() => lms(page)).toContain("Commit");
		await expect(course.getByText("You rated it.")).toBeHidden();
		scripts.release();
		await expect(course.getByText("Times finished: 1.")).toBeVisible();
		await expect(course.getByText("You rated it.")).toBeVisible();
		const kept = async () => {
			for (const input of [off, lock, sure]) await expect(input).toBeChecked();
			await expect(ready).toHaveValue("3");
			await expect(signer).toHaveValue("Ada");
			await expect(signature).toHaveAttribute("data-completed", "true");
		};
		await kept();
		await next(course, 2).click();
		await expect(course.getByText("More text.")).toBeVisible();
		await next(course, 1).click();
		await expect(course.getByText("Times finished: 1.")).toBeVisible();
		await kept();
	});

	test(`${name}: the page says so when the LMS refuses an early tick`, async ({ page }) => {
		const scripts = heldScripts();
		const course = await launch(page, name, undefined, scripts);
		const { off, lock } = answers(course);
		await expect.poll(() => lms(page)).toContain("Commit");
		await off.click();
		await lock.click();
		await refuse(page, "Commit");
		scripts.release();
		await expect(notice(course)).toHaveText(refused.en);
		await expect(off).toBeChecked();
		await expect(lock).toBeChecked();
	});
}

test("answers that only the browser put back are neither shown nor saved", async ({
	page,
	browserName,
}) => {
	const scripts = heldScripts();
	const course = await launch(page, "early2004", undefined, scripts);
	const { off, sure, ready, name, signature } = answers(course);
	await off.click();
	await sure.focus();
	await page.keyboard.press("Space");
	await ready.focus();
	await page.keyboard.press("End");
	await name.focus();
	await page.keyboard.type("Ada");
	await next(course, 2).click();
	await expect(course.getByText("More text.")).toBeVisible();
	await page.evaluate(() => history.back());
	await page.frames()[1].waitForURL(`**/${slugs.early2004[0]}.html`, { waitUntil: "commit" });
	await expect(off).toBeVisible();
	if (browserName === "firefox") {
		await expect(off).toBeChecked();
		await expect(sure).toBeChecked();
		await expect(ready).toHaveValue("3");
		await expect(name).toHaveValue("Ada");
	}
	scripts.release();
	await expect(course.locator('[data-island="rating"][data-hydrated]')).toHaveCount(2);
	await expect(course.locator('[data-island="checklist"][data-hydrated]')).toHaveCount(1);
	await expect(off).not.toBeChecked();
	await expect(sure).not.toBeChecked();
	await expect(ready).toHaveValue("1");
	await expect(signature).toHaveAttribute("data-hydrated", "");
	await expect(name).toHaveValue("");
	await expect(course.getByText("You rated it.")).toBeHidden();
});

test("a view-only reopening shows an early tick and saves nothing", async ({ page }) => {
	const scripts = heldScripts();
	const course = await launch(page, "early2004", undefined, scripts);
	const { off, lock } = answers(course);
	scripts.release();
	await expect(course.locator('[data-island="checklist"][data-hydrated]')).toHaveCount(1);
	await off.click();
	await next(course, 2).click();
	await expect(course.getByText("More text.")).toBeVisible();
	scripts.hold();
	const before = await page.evaluate((src) => {
		(Function("return values")() as Record<string, string>)["cmi.completion_status"] = "completed";
		const { API_1484_11: api } = window as unknown as { API_1484_11: Record<string, unknown> };
		delete api.__praxityScormSession;
		const frame = document.querySelector("iframe");
		if (frame) frame.src = src;
		return (Function("return lms")() as { calls: string[] }).calls.length;
	}, `/early2004/${slugs.early2004[0]}.html`);
	await lock.click();
	await expect(course.locator("[data-course-review-notice]")).not.toBeEmpty();
	const reopened = (await lms(page)).slice(before).lastIndexOf("Initialize") + before;
	scripts.release();
	await expect(course.getByText("Times finished: 1.")).toBeVisible();
	await expect(off).toBeChecked();
	await expect(lock).toBeChecked();
	const calls = (await lms(page)).slice(reopened);
	expect(calls).toContain("Initialize");
	expect(calls).not.toContain("SetValue");
	expect(calls).not.toContain("Commit");
});

test("early ticks wait for the rules' script, then go in and count once", async ({ page }) => {
	const activities = heldScripts();
	const rules = heldScripts(/\/island-logic-/);
	const course = await launch(page, "early2004", undefined, activities, rules);
	const { off, lock } = answers(course);
	const checklist = course.locator('[data-island="checklist"]');
	await off.focus();
	await page.keyboard.press("Space");
	await lock.click();
	activities.release();
	await expect(checklist).toHaveAttribute("data-hydrated", "");
	await expect(off).not.toBeChecked();
	await expect(lock).not.toBeChecked();
	rules.release();
	await expect(course.getByText("Times finished: 1.")).toBeVisible();
	await expect(off).toBeChecked();
	await expect(lock).toBeChecked();
	await next(course, 2).click();
	await expect(course.getByText("More text.")).toBeVisible();
	await next(course, 1).click();
	await expect(course.getByText("Times finished: 1.")).toBeVisible();
	await expect(off).toBeChecked();
	await expect(lock).toBeChecked();
});

test("an early tick is saved when the rules' script fails", async ({ page }) => {
	const activities = heldScripts();
	const rules = heldScripts(/\/island-logic-/);
	const course = await launch(page, "early2004", undefined, activities, rules);
	const { off, lock } = answers(course);
	await off.click();
	activities.release();
	await expect(course.locator('[data-island="checklist"]')).toHaveAttribute("data-hydrated", "");
	await expect(off).not.toBeChecked();
	rules.fail = true;
	rules.release();
	await expect(off).toBeChecked();
	rules.fail = false;
	await next(course, 2).click();
	await expect(course.getByText("More text.")).toBeVisible();
	await next(course, 1).click();
	await expect(course.getByText("Times finished: 0.")).toBeVisible();
	await expect(off).toBeChecked();
	await expect(lock).not.toBeChecked();
});

test("a name typed while the signature's script arrives keeps its letters and caret", async ({
	page,
}) => {
	const scripts = heldScripts();
	const course = await launch(page, "early2004", undefined, scripts);
	const { name, signature } = answers(course);
	await name.focus();
	await page.keyboard.type("Ada Lovelac");
	await page.keyboard.press("ArrowLeft");
	scripts.release();
	await page.keyboard.type("-B-", { delay: 40 });
	await expect(signature).toHaveAttribute("data-completed", "true");
	await page.keyboard.type("x");
	await expect(name).toHaveValue("Ada Lovela-B-xc");
	await expect(name).toBeFocused();
	await next(course, 2).click();
	await expect(course.getByText("More text.")).toBeVisible();
	await next(course, 1).click();
	await expect(name).toHaveValue("Ada Lovela-B-xc");
});

test("a name being composed when the signature's script arrives is kept", async ({
	page,
	browserName,
}) => {
	test.skip(browserName !== "chromium", "Only Chromium lets a test compose text.");
	const scripts = heldScripts();
	const course = await launch(page, "early2004", undefined, scripts);
	const { name, signature } = answers(course);
	const keyboard = await page.context().newCDPSession(page);
	const compose = (text: string) =>
		keyboard.send("Input.imeSetComposition", {
			text,
			selectionStart: text.length,
			selectionEnd: text.length,
		});
	await name.focus();
	await compose("に");
	await expect(name).toHaveValue("に");
	scripts.release();
	await expect(signature).toHaveAttribute("data-completed", "true");
	await compose("にほん");
	await keyboard.send("Input.insertText", { text: "日本" });
	await expect(name).toHaveValue("日本");
	await expect(signature).toHaveAttribute("data-completed", "true");
});
