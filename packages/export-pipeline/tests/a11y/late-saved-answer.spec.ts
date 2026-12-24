import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { readLesson, readSelfCheckContent, readWriteDistractorsContent } from "@praxity/grammar";
import AdmZip from "adm-zip";
import {
	compileCourse,
	deployCourse,
	selfCheckContentInput,
	writeDistractorsContentInput,
} from "../../src/build";

const saved = "Sam wrote this";
const typed = "New words";
const copy = {
	en: {
		loading: "Checking for a saved answer. You can write here in a moment.",
		ready: "The answer box is ready.",
		unavailable:
			"An earlier answer may be saved on this device, but it can't be shown right now. What you type now will not be saved. Keep a copy, then reload this page to try again.",
	},
	fr: {
		loading: "Recherche d’une réponse enregistrée. Vous pourrez écrire ici dans un instant.",
		ready: "La zone de réponse est prête.",
		unavailable:
			"Une réponse précédente est peut-être enregistrée sur cet appareil, mais elle ne peut pas être affichée pour le moment. Ce que vous saisissez maintenant ne sera pas enregistré. Gardez-en une copie, puis rechargez cette page pour réessayer.",
	},
} as const;
const cases = [
	["privacy-support", "[data-self-check]"],
	["privacy-support", "[data-write-distractors]"],
	["island-self-check", "[data-self-check]"],
	["island-write-distractors", "[data-write-distractors]"],
	["write-distractors-draft", "[data-write-distractors]"],
] as const;

let directory: string, url: string, server: ReturnType<typeof createServer>;
const slugs: Record<string, string> = {};

test.beforeAll(async () => {
	directory = await mkdtemp(join(tmpdir(), "late-saved-answer-"));
	for (const locale of ["en", "fr"]) {
		const read = readLesson(
			"# Practice\n::: self-check Explain A.\nmodel: Model A.\n:: Reason\nmissed: Hint A.\n:::\n\n::: write-distractors When do access needs matter?\nanswer: Throughout.\n:: Access comes last\noption: At the end.\n:: Everyone has the same needs\noption: Never.\n:::\n\n::: write-distractors Who tests a course?\nanswer: Learners.\n:: Only the author\noption: The author.\n:: Nobody needs to\noption: No one.\n:::\n\n::: free-response Describe your plan. {private}\n:::\n\n::: free-response Describe one risk.\n:::\n\n::: choice Which comes first? {private scored=false required=false}\n(x) Stop and check\n( ) Carry on\n:::\n",
		);
		const ids = (type: string) =>
			read.blocks.filter((block) => block.type === type).map((block) => block.id);
		const artifact = await compileCourse({
			id: `late-saved-answer-${locale}`,
			title: "Practice",
			sourceLocale: locale,
			content: read.pages,
			selfCheckContents: ids("selfCheck").map((id) =>
				selfCheckContentInput(id, readSelfCheckContent(read, id)),
			),
			writeDistractorsContents: ids("writeDistractors").map((id) =>
				writeDistractorsContentInput(id, readWriteDistractorsContent(read, id)),
			),
		});
		try {
			slugs[locale] = artifact.manifest.pages[0].slug;
			new AdmZip((await deployCourse(artifact, { format: "html" })).zip).extractAllTo(
				join(directory, locale),
			);
		} finally {
			await artifact.dispose();
		}
	}
	const lms = readLesson("# Practice\n::: free-response Describe one risk.\n:::\n");
	const artifact = await compileCourse({
		id: "late-saved-answer-lms",
		title: "Practice",
		sourceLocale: "en",
		content: lms.pages,
	});
	try {
		slugs.lms = artifact.manifest.pages[0].slug;
		new AdmZip((await deployCourse(artifact, { format: "scorm2004" })).zip).extractAllTo(
			join(directory, "lms"),
		);
	} finally {
		await artifact.dispose();
	}
	await writeFile(join(directory, "launch.html"), "<!doctype html><title>LMS</title>");
	await writeFile(
		join(directory, "frame.html"),
		`<!doctype html><title>LMS</title><iframe title="Course" width="900" height="600" src="en/${slugs.en}.html"></iframe>`,
	);
	server = createServer(async (request, response) => {
		const file = resolve(directory, `.${new URL(request.url ?? "/", "http://localhost").pathname}`);
		if (!file.startsWith(directory + sep)) {
			response.writeHead(403).end();
			return;
		}
		try {
			const body = await readFile(file);
			response.setHeader(
				"Content-Type",
				file.endsWith(".js")
					? "text/javascript"
					: file.endsWith(".css")
						? "text/css"
						: "text/html; charset=utf-8",
			);
			response.end(body);
		} catch {
			response.writeHead(404).end();
		}
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(async () => {
	if (server) await new Promise<void>((done) => server.close(() => done()));
	await rm(directory, { recursive: true, force: true });
});

const storedBlocks = (page: Page, holding: string) =>
	page.evaluate(
		(pattern) =>
			Object.values({ ...localStorage })
				.filter((value) => new RegExp(pattern).test(value))
				.map((value) => {
					const { blockState } = JSON.parse(value);
					if (!blockState) throw new Error("Stored record without answers");
					return JSON.stringify(blockState);
				})
				.sort(),
		holding,
	);
const storedAnswers = (page: Page) => storedBlocks(page, `${saved}|${typed}`);

for (const lang of ["en", "fr"] as const)
	for (const [script, activity] of cases)
		test.describe(`${lang} ${activity} ${script}`, () => {
			let context: BrowserContext, page: Page, before: string[];
			const root = () => page.locator(activity).first();
			const answer = () => root().locator("textarea").first();
			const notice = () => root().locator("[data-saved-answer]");
			const open = async () => {
				await page.goto(`${url}/${lang}/${slugs[lang]}.html`, { waitUntil: "commit" });
				await answer().waitFor();
			};
			const live = () => page.locator("#praxity-live-region");
			const typeAtTheEnd = async (text: string) => {
				await answer().focus();
				await page.keyboard.press("End");
				await page.keyboard.type(text);
			};
			const hold = async () => {
				let release!: () => void;
				const held = new Promise<void>((done) => {
					release = done;
				});
				await page.route(`**/${script}-*.js`, async (route) => {
					await held;
					await route.continue();
				});
				return release;
			};
			test.beforeEach(async ({ browser }) => {
				context = await browser.newContext();
				page = await context.newPage();
				await open();
				await expect(root().getByRole("button").first()).toBeVisible();
				await answer().fill(saved);
				await expect.poll(async () => (await storedAnswers(page)).length).toBe(1);
				before = await storedAnswers(page);
				expect(before[0]).toContain(saved);
			});
			test.afterEach(async () => {
				await context.close();
			});

			test("a late script opens the box with the saved answer in it", async () => {
				const release = await hold();
				await open();
				await expect(answer()).not.toBeEditable();
				await typeAtTheEnd(typed);
				await expect(answer()).not.toHaveValue(new RegExp(typed));
				await expect(notice()).toHaveText(copy[lang].loading);
				await expect(live()).toHaveText(copy[lang].loading);
				await expect(answer()).toHaveAccessibleDescription(new RegExp(copy[lang].loading));
				release();
				await expect(answer()).toBeEditable();
				await expect(answer()).toHaveValue(saved);
				await expect(notice()).toHaveCount(0);
				await expect(answer()).toBeFocused();
				await expect(live()).toHaveText(copy[lang].ready);
				expect(await storedAnswers(page)).toEqual(before);
				await typeAtTheEnd("!");
				await expect
					.poll(async () => (await storedAnswers(page)).join())
					.toContain("Sam wrote this!");
			});

			test("a script that hangs opens the box after 20 seconds, and changes nothing when it arrives", async () => {
				const release = await hold();
				await page.clock.install();
				const asked = page.waitForRequest((request) => request.url().includes(script));
				await open();
				await asked;
				await expect(answer()).not.toBeEditable();
				await page.clock.fastForward(21_000);
				await expect(notice()).toHaveText(copy[lang].unavailable);
				await expect(live()).toHaveText(copy[lang].unavailable);
				await answer().fill(typed);
				const arrived = page.waitForResponse((response) => response.url().includes(script));
				release();
				await (await arrived).finished();
				await page.waitForTimeout(500);
				await typeAtTheEnd("!");
				await expect(answer()).toHaveValue(`${typed}!`);
				await expect(notice()).toHaveText(copy[lang].unavailable);
				expect(await storedAnswers(page)).toEqual(before);
				await page.unroute(`**/${script}-*.js`);
				await open();
				await expect(answer()).toBeEditable();
				await expect(answer()).toHaveValue(saved);
			});

			if (lang === "en") {
				test("typing before a late script keeps the stored answer", async () => {
					const release = await hold();
					await open();
					await typeAtTheEnd(typed);
					release();
					await expect(root().getByRole("button").first()).toBeVisible();
					await page.waitForTimeout(1_000);
					expect(await storedAnswers(page)).toEqual(before);
				});

				test("Back shows the latest saved answer, not the older text the browser put back", async () => {
					await page.goto(`${url}/${lang}/${slugs[lang]}.html?again`);
					await expect(answer()).toHaveValue(saved);
					await answer().fill(typed);
					await expect
						.poll(async () => (await storedAnswers(page)).join())
						.not.toContain("Sam wrote this");
					const latest = await storedAnswers(page);
					await page.goBack();
					await expect(answer()).toHaveValue(typed);
					await expect(notice()).toHaveCount(0);
					expect(await storedAnswers(page)).toEqual(latest);
				});
			}

			test("a blocked script leaves the box open and the saved answer stored", async () => {
				await page.route(`**/${script}-*.js`, (route) => route.abort("connectionfailed"));
				await open();
				await expect(notice()).toHaveText(copy[lang].unavailable);
				await expect(answer()).toBeEditable();
				await expect(answer()).toHaveAccessibleDescription(
					new RegExp(copy[lang].unavailable.replaceAll(".", "\\.")),
				);
				await answer().fill(typed);
				await expect(answer()).toHaveValue(typed);
				await expect(notice()).toHaveText(copy[lang].unavailable);
				expect(await storedAnswers(page)).toEqual(before);
				await page.unroute(`**/${script}-*.js`);
				await open();
				await expect(answer()).toBeEditable();
				await expect(answer()).toHaveValue(saved);
				await expect(notice()).toHaveCount(0);
			});
		});

for (const ends of ["arrives late", "is blocked", "hangs"] as const)
	test(`en a compared answer keeps its own box closed, and not the next one, while its script ${ends}`, async ({
		page,
	}) => {
		const activities = page.locator("[data-write-distractors]");
		const compared = activities.nth(0);
		const draft = activities.nth(1);
		const box = (activity: typeof compared) => activity.locator("[data-distractor-answer]");
		const address = `${url}/en/${slugs.en}.html`;
		await page.goto(address);
		await box(compared).fill(saved);
		await compared.getByRole("button", { name: "Check my answer", exact: true }).click();
		await compared.getByRole("button", { name: "Yes", exact: true }).click();
		await box(draft).fill(typed);
		await expect.poll(async () => (await storedAnswers(page)).join()).toMatch(/"hadIt":true/);
		await expect.poll(async () => (await storedAnswers(page)).join()).toContain(typed);
		const before = await storedAnswers(page);
		let release!: () => void;
		const held = new Promise<void>((done) => {
			release = done;
		});
		await page.route("**/write-distractors-support-*.js", async (route) => {
			if (ends === "is blocked") return route.abort("connectionfailed");
			await held;
			await route.continue();
		});
		if (ends === "hangs") await page.clock.install();
		const asked = page.waitForRequest((request) =>
			request.url().includes("write-distractors-support"),
		);
		await page.goto(address, { waitUntil: "commit" });
		await asked;
		await expect(box(draft)).toBeEditable();
		await expect(box(draft)).toHaveValue(typed);
		await expect(draft.locator("[data-saved-answer]")).toHaveCount(0);
		if (ends !== "is blocked") {
			await expect(box(compared)).not.toBeEditable();
			await expect(compared.locator("[data-saved-answer]")).toHaveText(copy.en.loading);
		}
		if (ends === "arrives late") {
			release();
			await expect(box(compared)).toHaveValue(saved);
			await expect(compared.locator("[data-saved-answer]")).toHaveCount(0);
			await expect(compared).toContainText("Throughout.");
		} else {
			if (ends === "hangs") await page.clock.fastForward(21_000);
			await expect(box(compared)).toBeEditable();
			await box(compared).fill("Something else");
			await expect(compared.locator("[data-distractor-recovery] textarea").first()).toHaveValue(
				saved,
			);
			await expect(compared.getByRole("button", { name: "Retry", exact: true })).toBeVisible();
		}
		expect(await storedAnswers(page)).toEqual(before);
	});

for (const [script, activity] of [
	["island-self-check", "[data-self-check]"],
	["island-write-distractors", "[data-write-distractors]"],
] as const)
	for (const leaves of ["the course page", "the LMS page"] as const)
		test(`en in an LMS frame, ${activity} keeps unsaved text when the learner leaves ${leaves} and selects Back`, async ({
			page,
		}) => {
			const course = page.frameLocator("iframe");
			const root = course.locator(activity).first();
			const box = root.locator("textarea").first();
			await page.route(`**/${script}-*.js`, (route) => route.abort("connectionfailed"));
			await page.goto(`${url}/frame.html`);
			await expect(box).toBeEditable();
			await box.pressSequentially(typed);
			expect(await storedAnswers(page)).toEqual([]);
			await page.unroute(`**/${script}-*.js`);
			const other = `${url}/launch.html`;
			if (leaves === "the course page") {
				await box.evaluate((_, address) => location.assign(address), other);
				await expect(course.locator("textarea")).toHaveCount(0);
				await page.evaluate(() => history.back());
			} else {
				await page.goto(other);
				await page.goBack();
			}
			await expect(root.getByRole("button").first()).toBeVisible();
			await expect(box).toBeEditable();
			await expect(box).toHaveValue(typed);
		});

test("en Back puts no words from one activity in the next one's empty box", async ({ page }) => {
	const activities = page.locator("[data-write-distractors]");
	const box = (index: number) => activities.nth(index).locator("[data-distractor-answer]");
	await page.goto(`${url}/en/${slugs.en}.html`);
	await box(0).fill(saved);
	await activities.nth(0).getByRole("button", { name: "Check my answer", exact: true }).click();
	await activities.nth(0).getByRole("button", { name: "Yes", exact: true }).click();
	await activities.nth(0).locator("fieldset textarea").first().fill(typed);
	await expect.poll(async () => (await storedAnswers(page)).join()).toContain(typed);
	const before = await storedAnswers(page);
	await page.goto(`${url}/launch.html`);
	await page.goBack();
	await expect(activities.nth(0).locator("fieldset textarea").first()).toHaveValue(typed);
	await expect(activities.nth(1).getByRole("button").first()).toBeVisible();
	await expect(box(1)).toBeEditable();
	await expect(box(0)).toHaveValue(saved);
	await expect(box(1)).toHaveValue("");
	await expect(page.locator("[data-self-check] textarea").first()).toHaveValue("");
	await page.waitForTimeout(1_000);
	expect(await storedAnswers(page)).toEqual(before);
});

test("en first words are marked as not saved until the script that keeps them arrives", async ({
	page,
}) => {
	let release!: () => void;
	const held = new Promise<void>((done) => {
		release = done;
	});
	await page.route("**/write-distractors-draft-*.js", async (route) => {
		await held;
		await route.continue();
	});
	await page.goto(`${url}/en/${slugs.en}.html`);
	const activity = page.locator("[data-write-distractors]").first();
	const box = activity.locator("[data-distractor-answer]");
	const warning = activity.locator("[data-distractor-save]");
	await box.fill(typed);
	await expect(warning).toHaveText(
		"Your latest work is not saved. Keep a copy before leaving this page.",
	);
	await expect(warning).toBeVisible();
	await expect(activity.locator("[data-distractor-status]")).toHaveText(
		"Your latest work is not saved. Keep a copy before leaving this page.",
	);
	expect(await storedAnswers(page)).toEqual([]);
	release();
	await expect(warning).toBeHidden();
	await expect(box).toHaveValue(typed);
	await expect.poll(async () => (await storedAnswers(page)).join()).toContain(typed);
});

test("en a first visit shows no saved-answer line and moves neither box", async ({ page }) => {
	await page.addInitScript(() => {
		const seen = { lines: 0, places: {} as Record<string, string[]> };
		Object.assign(window, { seen });
		const look = () => {
			seen.lines += document.querySelectorAll("[data-saved-answer]").length;
			for (const kind of ["data-self-check", "data-write-distractors"]) {
				const root = document.querySelector(`[${kind}]`);
				const answer = root?.querySelector("textarea");
				if (!root || !answer || document.readyState === "loading") continue;
				const box = answer.getBoundingClientRect();
				const place = `${Math.round(box.top - root.getBoundingClientRect().top)} ${Math.round(box.height)}`;
				seen.places[kind] ??= [];
				const places = seen.places[kind];
				if (places.at(-1) !== place) places.push(place);
			}
			requestAnimationFrame(look);
		};
		requestAnimationFrame(look);
	});
	await page.goto(`${url}/en/${slugs.en}.html`);
	for (const kind of ["data-self-check", "data-write-distractors"])
		await expect(page.locator(`[${kind}] textarea`).first()).toBeEditable();
	await page.waitForTimeout(1_500);
	const seen = await page.evaluate(
		() => (window as unknown as { seen: { lines: number; places: Record<string, string[]> } }).seen,
	);
	expect(seen.lines).toBe(0);
	expect(seen.places["data-self-check"]).toHaveLength(1);
	expect(seen.places["data-write-distractors"]).toHaveLength(1);
});

for (const [index, privacy] of ["journal (private)", "ordinary"].entries())
	for (const script of ["privacy-support", "island-assessment"])
		test.describe(`${privacy} free response ${script}`, () => {
			let context: BrowserContext, page: Page, before: string[];
			const answer = () =>
				page.locator('[data-island="assessment"]').nth(index).locator("textarea:visible").first();
			const open = async () => {
				await page.goto(`${url}/en/${slugs.en}.html`, { waitUntil: "commit" });
				await answer().waitFor();
			};
			test.beforeEach(async ({ browser }) => {
				context = await browser.newContext();
				page = await context.newPage();
				await open();
				await answer().fill(saved);
				await expect.poll(async () => (await storedAnswers(page)).length).toBe(1);
				before = await storedAnswers(page);
			});
			test.afterEach(async () => {
				await context.close();
			});

			test("a late script leaves the box closed until the saved answer is in it", async () => {
				let release!: () => void;
				const held = new Promise<void>((done) => {
					release = done;
				});
				await page.route(`**/${script}-*.js`, async (route) => {
					await held;
					await route.continue();
				});
				await open();
				await page.waitForTimeout(1500);
				await expect(answer()).toBeDisabled();
				release();
				await expect(answer()).toBeEnabled();
				expect(await answer().inputValue()).toBe(saved);
				expect(await storedAnswers(page)).toEqual(before);
			});

			test("a blocked script leaves the saved answer stored", async () => {
				await page.route(`**/${script}-*.js`, (route) => route.abort("connectionfailed"));
				await open();
				await page.waitForTimeout(1500);
				if (script === "island-assessment") await expect(answer()).toBeDisabled();
				else await expect(answer()).toHaveValue(saved);
				expect(await storedAnswers(page)).toEqual(before);
				await page.unroute(`**/${script}-*.js`);
				await open();
				await expect(answer()).toHaveValue(saved);
			});
		});

test("en free response in its own window, with the LMS found late, keeps the stored answer", async ({
	context,
	page,
}) => {
	await page.goto(`${url}/launch.html`);
	await page.evaluate(() => {
		const values: Record<string, string> = { "cmi.entry": "resume" };
		let lookedAt = 0;
		const api = {
			Initialize: () => "true",
			Terminate: () => "true",
			Commit: () => "true",
			GetLastError: () => "0",
			GetErrorString: () => "",
			GetDiagnostic: () => "",
			GetValue: (name: string) => values[name] ?? "",
			SetValue: (name: string, value: string) => {
				values[name] = value;
				return "true";
			},
		};
		Object.assign(window, { values, launch: () => (lookedAt = 0) });
		Object.defineProperty(window, "API_1484_11", {
			get() {
				lookedAt ||= Date.now();
				return Date.now() - lookedAt > 500 ? api : undefined;
			},
		});
	});
	const suspended = () =>
		page.evaluate(
			() =>
				(window as unknown as { values: Record<string, string> }).values["cmi.suspend_data"] ?? "",
		);
	const launch = async () => {
		const opened = context.waitForEvent("page");
		await page.evaluate((target) => {
			(window as unknown as { launch: () => void }).launch();
			window.open(target);
		}, `${url}/lms/${slugs.lms}.html`);
		const popup = await opened;
		return { popup, answer: popup.locator("textarea:visible").first() };
	};
	const first = await launch();
	await first.popup.waitForTimeout(1500);
	await first.answer.fill(saved);
	await expect.poll(suspended).toContain(saved);
	await first.popup.close();

	const second = await launch();
	await expect(second.answer).toBeEnabled();
	await second.answer.press("End");
	await second.popup.keyboard.type("!");
	await second.popup.waitForTimeout(1500);
	expect(await suspended()).toContain(saved);
	await expect(second.answer).toHaveValue(`${saved}!`);
});

for (const script of ["privacy-support", "island-assessment"])
	test(`private choice with a late ${script} opens with the saved choice`, async ({ page }) => {
		const option = () => page.getByRole("radio", { name: "Carry on" });
		const stored = () => storedBlocks(page, "assessmentType\\W+choice");
		const address = `${url}/en/${slugs.en}.html`;
		await page.goto(address);
		await option().check();
		await expect.poll(async () => (await stored()).length).toBe(1);
		const before = await stored();
		let release!: () => void;
		const held = new Promise<void>((done) => {
			release = done;
		});
		await page.route(`**/${script}-*.js`, async (route) => {
			await held;
			await route.continue();
		});
		await page.goto(address, { waitUntil: "commit" });
		await option().waitFor();
		await page.waitForTimeout(1500);
		await expect(option()).toBeDisabled();
		release();
		await expect(option()).toBeEnabled();
		await expect(option()).toBeChecked();
		expect(await stored()).toEqual(before);
	});
