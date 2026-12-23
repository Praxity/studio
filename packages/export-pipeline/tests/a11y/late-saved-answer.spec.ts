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
		waiting:
			"If you answered this before, your answer is still loading. What you type now is not saved yet.",
		joined: "Your earlier answer has loaded. It is above what you just typed.",
		unavailable:
			"An earlier answer may be saved on this device, but it can't be shown right now. What you type now will not be saved. Keep a copy before leaving this page.",
	},
	fr: {
		waiting:
			"Si vous avez déjà répondu ici, votre réponse est en cours de chargement. Ce que vous saisissez maintenant n’est pas encore enregistré.",
		joined:
			"Votre réponse précédente est chargée. Elle se trouve au-dessus de ce que vous venez de saisir.",
		unavailable:
			"Une réponse précédente est peut-être enregistrée sur cet appareil, mais elle ne peut pas être affichée pour le moment. Ce que vous saisissez maintenant ne sera pas enregistré. Gardez-en une copie avant de quitter cette page.",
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
			"# Practice\n::: self-check Explain A.\nmodel: Model A.\n:: Reason\nmissed: Hint A.\n:::\n\n::: write-distractors When do access needs matter?\nanswer: Throughout.\n:: Access comes last\noption: At the end.\n:: Everyone has the same needs\noption: Never.\n:::\n\n::: free-response Describe your plan. {private}\n:::\n\n::: free-response Describe one risk.\n:::\n\n::: choice Which comes first? {private scored=false required=false}\n(x) Stop and check\n( ) Carry on\n:::\n",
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

const storedAnswers = (page: Page) =>
	page.evaluate(() =>
		Object.values({ ...localStorage })
			.filter((value) => value.includes("Sam wrote this") || value.includes("New words"))
			.sort(),
	);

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
			const typeAtTheEnd = async (text: string) => {
				await answer().press("End");
				await page.keyboard.type(text);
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

			test("a late script puts the saved answer above the typing", async () => {
				let release!: () => void;
				const held = new Promise<void>((done) => {
					release = done;
				});
				await page.route(`**/${script}-*.js`, async (route) => {
					await held;
					await route.continue();
				});
				await open();
				await expect(answer()).toBeEditable();
				await typeAtTheEnd(typed);
				for (let i = 0; i < " words".length; i++) await page.keyboard.press("ArrowLeft");
				await expect(notice()).toHaveText(copy[lang].waiting);
				await expect(page.locator("#praxity-live-region")).toHaveText(copy[lang].waiting);
				expect(await storedAnswers(page)).toEqual(before);
				release();
				await expect(answer()).toHaveValue("Sam wrote this\n\nNew words");
				await expect(notice()).toHaveText(copy[lang].joined);
				await expect(page.locator("#praxity-live-region")).toHaveText(copy[lang].joined);
				await expect(answer()).toHaveAccessibleDescription(new RegExp(copy[lang].joined));
				await expect(answer()).toBeFocused();
				await page.keyboard.type("!");
				const both = "Sam wrote this\n\nNew! words";
				await expect(answer()).toHaveValue(both);
				await expect
					.poll(async () => (await storedAnswers(page)).join())
					.toMatch(/Sam wrote this(\\+n){2}New! words/);
				const joined = await storedAnswers(page);
				await page.unroute(`**/${script}-*.js`);
				for (const visit of [() => open(), () => page.reload(), () => page.goBack()]) {
					await visit();
					await expect(root().getByRole("button").first()).toBeVisible();
					await expect(answer()).toHaveValue(both);
					await expect(notice()).toHaveCount(0);
					expect(await storedAnswers(page)).toEqual(joined);
				}
			});

			if (lang === "en") {
				test("typing before a late script keeps the stored answer", async () => {
					let release!: () => void;
					const held = new Promise<void>((done) => {
						release = done;
					});
					await page.route(`**/${script}-*.js`, async (route) => {
						await held;
						await route.continue();
					});
					await open();
					await typeAtTheEnd(typed);
					release();
					await expect.poll(async () => (await storedAnswers(page)).join()).toContain("New words");
					expect((await storedAnswers(page)).join()).toContain("Sam wrote this");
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

				test("typing on the text the browser put back after Back doesn't repeat the saved answer", async () => {
					await page.goto(`${url}/${lang}/${slugs[lang]}.html?again`);
					await expect(answer()).toHaveValue(saved);
					let release!: () => void;
					const held = new Promise<void>((done) => {
						release = done;
					});
					await page.route(`**/${script}-*.js`, async (route) => {
						await held;
						await route.continue();
					});
					await page.goBack({ waitUntil: "commit" });
					await expect(answer()).toHaveValue(saved);
					await typeAtTheEnd("!");
					release();
					await expect
						.poll(async () => (await storedAnswers(page)).join())
						.toContain("Sam wrote this!");
					await expect(answer()).toHaveValue("Sam wrote this!");
					expect((await storedAnswers(page)).join().split("Sam wrote this")).toHaveLength(2);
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
				await typeAtTheEnd(typed);
				await expect(answer()).toHaveValue(typed);
				await expect(notice()).toHaveText(copy[lang].unavailable);
				expect(await storedAnswers(page)).toEqual(before);
				await page.unroute(`**/${script}-*.js`);
				await open();
				await expect(answer()).toHaveValue(saved);
				await expect(notice()).toHaveCount(0);
			});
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
		const stored = () =>
			page.evaluate(() =>
				Object.values({ ...localStorage })
					.filter((value) => /assessmentType\W+choice/.test(value))
					.sort(),
			);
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
