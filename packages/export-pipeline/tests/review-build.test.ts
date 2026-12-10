import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import reviewEn from "../../editor-core/src/messages/en.json" with { type: "json" };
import reviewFr from "../../editor-core/src/messages/fr.json" with { type: "json" };
import {
	create as createThread,
	listThreads,
	REVIEW_LIMITS,
	REVIEW_TEXT_RULES,
	type ReviewPrincipal,
	type ReviewState,
} from "../../review-share/src/review";
import {
	buildScormPackage,
	compileCourse,
	type DesktopExportInput,
	deployCourse,
} from "../src/build";
import { renderAnswerKey } from "../src/patterns/choice/answer-key";
import { renderDisclosureHeading } from "../src/published-disclosure-markup";
import { readPackageNotice } from "../src/third-party-notices";
import { enhanceDisclosure } from "../template/src/disclosure";
import { reviewPageLayout } from "./fixtures/review-page-layout";
import { fixtureCourseRuntimeLicense, fixtureRuntimeNotices } from "./fixtures/runtime-notices.ts";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const scriptPath = path.resolve(testDir, "../template/review-comments.js");
const HOST_FILENAMES = {
	standalone: "host-standalone-TEST1234.js",
	electronPreview: "host-electron-preview-TEST1234.js",
	scorm12: "host-scorm12-TEST1234.js",
	scorm2004: "host-scorm2004-TEST1234.js",
	xapi: "host-xapi-TEST1234.js",
} as const;
const RESUME_FILENAME = "course-resume-TEST1234.js";
const SHELL_FILENAME = "course-shell-TEST1234.js";
const ISLAND_FILENAMES = {
	loader: "island-loader-TEST1234.js",
	nav: "island-nav-TEST1234.js",
	assessment: "island-assessment-TEST1234.js",
} as const;

function stylesheetEntry(zip: AdmZip, lite = false): string {
	const pattern = lite ? /^styles-lite\.[a-f0-9]{12}\.css$/ : /^styles\.[a-f0-9]{12}\.css$/;
	const entry = zip.getEntries().find((candidate) => pattern.test(candidate.entryName));
	expect(entry).toBeDefined();
	return entry?.entryName ?? "";
}

function desktopInput(reviewMode = false): DesktopExportInput {
	return {
		courseId: "review-course",
		blocks: [{ id: "b1", type: "text", data: { content: "<p>Review this page</p>" } }],
		frontmatter: { title: "Review Course", lang: "en" },
		config: { completionThreshold: 0.8 },
		resolvedAssets: new Map(),
		viewerVersion: "test-viewer",
		locale: "en",
		reviewMode,
		reviewExpiresAt: reviewMode ? "2026-08-05T16:00:00.000Z" : undefined,
	};
}

function choiceQuestion(
	id: string,
	stem: string,
	selectionMode: "single" | "multiple",
	options: { id: string; label: string; isCorrect?: boolean; feedback?: string }[],
	feedback: { correct?: string; incorrect?: string } = {},
): DesktopExportInput["blocks"][number] {
	return {
		id,
		type: "assessment",
		data: {
			assessmentType: "choice",
			stem: [{ id: `${id}-stem`, type: "text", data: { content: `<p>${stem}</p>` } }],
			response: { type: "choice", selectionMode, options },
			feedback: {
				...(feedback.correct
					? { correct: [{ id: `${id}-right`, type: "text", data: { content: feedback.correct } }] }
					: {}),
				...(feedback.incorrect
					? {
							incorrect: [
								{ id: `${id}-wrong`, type: "text", data: { content: feedback.incorrect } },
							],
						}
					: {}),
			},
		},
	} as DesktopExportInput["blocks"][number];
}

const answerKeyBlocks = [
	choiceQuestion("q-single", "Which city is the capital of France?", "single", [
		{ id: "a", label: "Paris", isCorrect: true, feedback: "Paris is the capital." },
		{ id: "b", label: "Lyon", feedback: "Lyon is the third largest city." },
	]),
	choiceQuestion(
		"q-multiple",
		"Which colours are primary?",
		"multiple",
		[
			{ id: "red", label: "Red", isCorrect: true },
			{ id: "blue", label: "Blue", isCorrect: true },
			{ id: "green", label: "Green" },
			{ id: "unlabelled", label: "" },
		],
		{
			correct: "<p>Red and blue are both primary colours.</p>",
			incorrect: "<p>Green mixes blue and yellow.</p>",
		},
	),
	choiceQuestion(
		"q-mixed",
		"Is the Seine in Paris?",
		"single",
		[
			{ id: "yes", label: "Yes", isCorrect: true, feedback: "The Seine runs through the city." },
			{ id: "no", label: "No", feedback: "Not quite." },
		],
		{ correct: "<p>Well done.</p>", incorrect: "<p>Not quite.</p>" },
	),
	choiceQuestion("q-open", "Which colour do you like best?", "single", [
		{ id: "warm", label: "Orange" },
		{ id: "cool", label: "Teal" },
	]),
	{
		id: "more",
		type: "columns",
		data: {
			items: [
				{
					id: "more-column",
					children: [
						choiceQuestion("q-nested", "Which river runs through Paris?", "single", [
							{ id: "seine", label: "Seine", isCorrect: true },
							{ id: "loire", label: "Loire" },
						]),
					],
				},
			],
		},
	} as DesktopExportInput["blocks"][number],
];

function contentPage(zip: AdmZip): string {
	const entry = zip
		.getEntries()
		.find(
			(candidate) =>
				candidate.entryName.endsWith(".html") &&
				candidate.entryName !== "index.html" &&
				!/^page-\d+\.html$/.test(candidate.entryName),
		);
	if (!entry) throw new Error("Expected a generated content page");
	return entry.getData().toString("utf-8");
}

const navigationCases = [
	{ label: "same page", pageId: "two" },
	{ label: "different page", pageId: "one" },
] as const;

async function delayedPostReviewDom() {
	const dom = new JSDOM(
		`<!doctype html><html><head>
		<script data-praxity-review-comments="true" data-review-page-id="two"></script>
		</head><body><main><article data-deck-slide="one" hidden><h1>First slide</h1></article>
		<article data-deck-slide="two"><h1>Second slide</h1></article></main></body></html>`,
		{
			url: "https://reviews.example/s/abcdefghijklmnop/module.html",
			runScripts: "outside-only",
		},
	);
	let resolvePost!: (response: Response) => void;
	const fetchMock = vi.fn().mockImplementation((_url, options) => {
		if (options?.method === "POST") {
			return new Promise<Response>((resolve) => {
				resolvePost = resolve;
			});
		}
		return Promise.resolve(new Response("[]", { status: 200 }));
	});
	reviewPageLayout(dom);
	dom.window.fetch = fetchMock;
	dom.window.eval(await readFile(scriptPath, "utf-8"));
	const doc = dom.window.document;
	await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
	const name = doc.querySelector<HTMLInputElement>("#prx-review-name");
	const text = doc.querySelector<HTMLTextAreaElement>("#prx-review-text");
	const form = doc.querySelector<HTMLFormElement>(".prx-review-form");
	const submit = doc.querySelector<HTMLButtonElement>(".prx-review-submit");
	if (!name || !text || !form || !submit) throw new Error("Expected comment form");
	await vi.waitFor(() => expect(submit.disabled).toBe(false));
	return {
		dom,
		doc,
		fetchMock,
		name,
		text,
		form,
		submit,
		resolvePost: (response: Response) => resolvePost(response),
	};
}

function navigateReviewPage(dom: JSDOM, pageId: string) {
	dom.window.dispatchEvent(
		new dom.window.CustomEvent("praxity:active-page-change", { detail: { pageId } }),
	);
}

const localReviewer: ReviewPrincipal = {
	id: "local",
	role: "reviewer",
	displayName: "Réviseur",
	provenance: "local-preview",
};
const localReviewId = "11111111-1111-4111-8111-111111111111";

async function localReviewPage(
	locale: "en" | "fr",
	{
		state = {
			schema: 1,
			reviewId: localReviewId,
			course: { namespace: null, bound: false },
			changeSeq: 0,
			threads: [],
			receipts: [],
		},
		answers = false,
		before = () => {},
	}: { state?: ReviewState; answers?: boolean; before?: (dom: JSDOM) => void } = {},
) {
	const config = {
		schema: 1,
		reviewId: localReviewId,
		capability: "A".repeat(43),
		endpoint: `/api/reviews/${localReviewId}`,
		locale,
		limits: REVIEW_LIMITS,
		blockNames: (locale === "fr" ? reviewFr : reviewEn).pedagogyAudit.blockTypes,
		textRules: {
			controls: REVIEW_TEXT_RULES.bodyControls,
			surrogates: REVIEW_TEXT_RULES.surrogates,
		},
		page: {
			lessonId: "lesson",
			pageId: "page",
			pageIds: ["page"],
			pageIndex: 0,
			revision: "revision",
		},
	};
	const dom = new JSDOM(
		`<!doctype html><html><head><script type="application/json" id="praxity-review-config">${JSON.stringify(config)}</script><script data-praxity-review-comments="true"${answers ? ' data-review-answers="true"' : ""}></script></head><body><main><h1>Introduction</h1></main></body></html>`,
		{
			url: "http://127.0.0.1:3456/lesson.html",
			runScripts: "outside-only",
			pretendToBeVisual: true,
		},
	);
	reviewPageLayout(dom);
	const listed = await listThreads(state, localReviewer, {});
	dom.window.fetch = vi.fn(
		async () =>
			new Response(
				JSON.stringify({
					ok: true,
					...listed,
					principal: { id: localReviewer.id, role: localReviewer.role },
				}),
			),
	) as typeof dom.window.fetch;
	dom.window.requestAnimationFrame = () => 1;
	before(dom);
	dom.window.eval(await readFile(scriptPath, "utf-8"));
	dom.window.document.dispatchEvent(new dom.window.Event("DOMContentLoaded"));
	return dom;
}

function legacyReviewPage(locale: "en" | "fr", before: (dom: JSDOM) => void = () => {}) {
	const dom = new JSDOM(
		"<!doctype html><html><head></head><body><main><h1>Introduction</h1></main></body></html>",
		{ url: "https://reviews.example/s/abcdefghijklmnop/page-one.html", runScripts: "outside-only" },
	);
	reviewPageLayout(dom);
	dom.window.fetch = vi.fn(async () => new Response("[]")) as typeof dom.window.fetch;
	const configScript = dom.window.document.createElement("script");
	configScript.dataset.praxityReviewComments = "true";
	configScript.dataset.reviewPageId = "page-1";
	configScript.dataset.reviewLocale = locale;
	configScript.dataset.reviewExpiresAt = "2026-08-05T11:00:00.000Z";
	configScript.dataset.reviewAnswers = "true";
	dom.window.document.head.append(configScript);
	before(dom);
	return dom;
}

async function addReviewCss(doc: Document) {
	const style = doc.createElement("style");
	style.textContent = await readFile(
		path.resolve(testDir, "../template/review-comments.css"),
		"utf-8",
	);
	doc.head.append(style);
}

function authoringControls(doc: Document) {
	const button = doc.querySelector<HTMLButtonElement>(".prx-review-authoring-button");
	const menu = doc.querySelector<HTMLElement>(".prx-review-authoring-menu");
	const menuItem = menu?.querySelector<HTMLButtonElement>(".prx-review-show-answers");
	if (!button || !menu || !menuItem) throw new Error("Missing Authoring controls");
	return { button, menu, menuItem };
}

function wideQuery(dom: JSDOM, matches: boolean) {
	const query = new dom.window.EventTarget() as EventTarget & { matches: boolean };
	query.matches = matches;
	dom.window.matchMedia = ((media: string) =>
		media === "(min-width: 1024px)"
			? query
			: Object.assign(new dom.window.EventTarget(), {
					matches: false,
				})) as typeof dom.window.matchMedia;
	return (next: boolean) => {
		query.matches = next;
		query.dispatchEvent(new dom.window.Event("change"));
	};
}

describe("review HTML builds", () => {
	let prebuiltAssetsDir: string;

	beforeEach(async () => {
		prebuiltAssetsDir = await mkdtemp(path.join(os.tmpdir(), "review-prebuilt-assets-"));
		await writeFile(path.join(prebuiltAssetsDir, "viewer.css"), ".viewer{}", "utf-8");
		await writeFile(path.join(prebuiltAssetsDir, "deck-shell.css"), ".praxity-deck{}", "utf-8");
		await writeFile(path.join(prebuiltAssetsDir, "highlight.css"), ".praxity-highlight{}", "utf-8");
		await writeFile(
			path.join(prebuiltAssetsDir, "retrieval-sheet.css"),
			".praxity-retrieval-sheet{}",
			"utf-8",
		);
		await writeFile(path.join(prebuiltAssetsDir, SHELL_FILENAME), "window.shell={};", "utf-8");
		await writeFile(path.join(prebuiltAssetsDir, RESUME_FILENAME), "", "utf-8");
		await writeFile(path.join(prebuiltAssetsDir, "styles.css"), "body{}", "utf-8");
		await mkdir(path.join(prebuiltAssetsDir, "islands"));
		for (const filename of Object.values(ISLAND_FILENAMES)) {
			await writeFile(path.join(prebuiltAssetsDir, "islands", filename), "", "utf-8");
		}
		for (const filename of Object.values(HOST_FILENAMES)) {
			await writeFile(path.join(prebuiltAssetsDir, filename), "window.PraxityHost={};", "utf-8");
		}
		await writeFile(
			path.join(prebuiltAssetsDir, "viewer-manifest.json"),
			JSON.stringify({
				courseRuntimeLicense: await fixtureCourseRuntimeLicense(),
				thirdPartyNotices: await fixtureRuntimeNotices(
					SHELL_FILENAME,
					Object.values(HOST_FILENAMES),
					Object.values(ISLAND_FILENAMES),
					RESUME_FILENAME,
				),
				css: "viewer.css",
				deckCss: "deck-shell.css",
				retrievalSheetCss: "retrieval-sheet.css",
				highlightCss: "highlight.css",
				shell: SHELL_FILENAME,
				resume: RESUME_FILENAME,
				hosts: HOST_FILENAMES,
				islands: {
					"island-loader": ISLAND_FILENAMES.loader,
					"island-nav": ISLAND_FILENAMES.nav,
					"island-assessment": ISLAND_FILENAMES.assessment,
				},
				islandFiles: Object.values(ISLAND_FILENAMES),
				islandDependencies: {
					"island-loader": [ISLAND_FILENAMES.loader],
					"island-nav": [ISLAND_FILENAMES.nav],
					"island-assessment": [ISLAND_FILENAMES.assessment],
				},
			}),
			"utf-8",
		);
		await writeFile(
			path.join(prebuiltAssetsDir, "review-comments.js"),
			"window.review={};",
			"utf-8",
		);
		await writeFile(path.join(prebuiltAssetsDir, "review-comments.css"), ".review{}", "utf-8");
		await mkdir(path.join(prebuiltAssetsDir, "schemas", "scorm12"), { recursive: true });
	});

	afterEach(async () => {
		await rm(prebuiltAssetsDir, { recursive: true, force: true });
		vi.restoreAllMocks();
	});

	it("injects the sidebar assets into review HTML but not plain HTML or SCORM", async () => {
		const review = new AdmZip(
			(
				await buildScormPackage(desktopInput(true), {
					mode: "desktop",
					format: "html",
					prebuiltAssetsDir,
					projectDir: "/tmp/project",
				})
			).zip,
		);
		const plain = new AdmZip(
			(
				await buildScormPackage(desktopInput(), {
					mode: "desktop",
					format: "html",
					prebuiltAssetsDir,
					projectDir: "/tmp/project",
				})
			).zip,
		);
		const scorm = new AdmZip(
			(
				await buildScormPackage(desktopInput(true), {
					mode: "desktop",
					format: "scorm12",
					prebuiltAssetsDir,
					projectDir: "/tmp/project",
				})
			).zip,
		);

		expect(review.getEntry("review-comments.js")).not.toBeNull();
		expect(review.getEntry("review-comments.css")).not.toBeNull();
		expect(review.readAsText(stylesheetEntry(review))).not.toContain(".review{}");
		expect(review.readAsText(stylesheetEntry(review, true))).not.toContain(".review{}");
		expect(contentPage(review)).toMatch(/href="review-comments\.css\?v=[a-f0-9]{12}"/);
		expect(contentPage(review)).toMatch(/src="review-comments\.js\?v=[a-f0-9]{12}"/);
		expect(contentPage(review)).toContain('data-review-expires-at="2026-08-05T16:00:00.000Z"');
		expect(review.getEntry(HOST_FILENAMES.standalone)).not.toBeNull();
		expect(contentPage(review)).toContain(
			'<script id="praxity-deployment-config" type="application/json">{"format":"standalone"}</script>',
		);
		expect(contentPage(review)).toContain(`src="${HOST_FILENAMES.standalone}"`);
		expect(plain.getEntry(HOST_FILENAMES.standalone)).not.toBeNull();
		expect(contentPage(plain)).toContain(`src="${HOST_FILENAMES.standalone}"`);
		expect(plain.getEntry("review-comments.js")).toBeNull();
		expect(plain.readAsText(stylesheetEntry(plain))).not.toContain(".review{}");
		expect(plain.readAsText(stylesheetEntry(plain, true))).not.toContain(".review{}");
		expect(contentPage(plain)).not.toContain("review-comments");
		expect(scorm.getEntry("review-comments.js")).toBeNull();
		expect(contentPage(scorm)).not.toContain("review-comments");
		expect(scorm.getEntry(HOST_FILENAMES.scorm12)).not.toBeNull();
		expect(scorm.getEntry(HOST_FILENAMES.scorm2004)).toBeNull();
		expect(scorm.getEntry(HOST_FILENAMES.xapi)).toBeNull();
		expect(scorm.getEntry("scorm-runtime.js")).toBeNull();
	});

	it("ships the verbatim Tabler notice with review assets on a course without icons", async () => {
		const review = new AdmZip(
			(
				await buildScormPackage(desktopInput(true), {
					mode: "desktop",
					format: "html",
					prebuiltAssetsDir,
					projectDir: "/tmp/project",
				})
			).zip,
		);
		const notice = await readPackageNotice(
			createRequire(import.meta.url).resolve("@tabler/icons/outline/bulb.svg"),
		);
		const text = review.readAsText(`third-party-notices/@tabler-icons@${notice.version}.txt`);
		expect(text).toBe(
			`${notice.name}@${notice.version}\n\n${Object.entries(notice.texts)
				.map(([name, contents]) => `===== ${name} =====\n${contents}`)
				.join("\n\n")}`,
		);
	});

	async function answerKeyBuilds(
		locale: "en" | "fr",
		blocks: DesktopExportInput["blocks"] = answerKeyBlocks,
	) {
		const deploy = async (
			reviewMode: boolean,
			format: "html" | "scorm12" | "scorm2004" | "xapi",
		): Promise<AdmZip> =>
			new AdmZip(
				(
					await buildScormPackage(
						{
							...desktopInput(reviewMode),
							blocks,
							frontmatter: { title: "Answer Key Course", lang: locale },
							locale,
						},
						{
							mode: "desktop",
							format,
							prebuiltAssetsDir,
							projectDir: "/tmp/project",
							...(format === "xapi"
								? {
										xapiConfig: {
											endpoint: "https://lrs.example/xapi",
											auth: "Bearer test",
											actorMode: "lms" as const,
										},
									}
								: {}),
						},
					)
				).zip,
			);
		return {
			review: await deploy(true, "html"),
			learner: {
				plain: await deploy(false, "html"),
				scormFromReviewInput: await deploy(true, "scorm12"),
				scorm2004FromReviewInput: await deploy(true, "scorm2004"),
				xapi: await deploy(false, "xapi"),
			},
		};
	}

	function answerKeyRows(zip: AdmZip) {
		const document = new JSDOM(contentPage(zip)).window.document;
		return Array.from(
			document.querySelectorAll<HTMLElement>("[data-praxity-answer-key]"),
			(key) => ({
				after: key.previousElementSibling?.getAttribute("data-block-id"),
				hidden: key.hidden,
				text: key.textContent?.replace(/\s+/g, " ").trim(),
			}),
		);
	}

	const answerKeyStrings = {
		en: ["Answer key", "Best answer", "Not the best answer", "This question has no answer key."],
		fr: [
			"Corrigé",
			"Meilleure réponse",
			"Pas la meilleure réponse",
			"Cette question n’a pas de corrigé.",
		],
	};

	it.each([
		{
			locale: "en" as const,
			rows: [
				{
					after: "q-single",
					hidden: true,
					text: "Answer key Paris: Best answer Paris is the capital. Lyon: Not the best answer Lyon is the third largest city.",
				},
				{
					after: "q-multiple",
					hidden: true,
					text: "Answer key Red: Best answer Blue: Best answer Green: Not the best answer Option 4: Not the best answer Best answer: Red and blue are both primary colours. Not the best answer: Green mixes blue and yellow.",
				},
				{
					after: "q-mixed",
					hidden: true,
					text: "Answer key Yes: Best answer The Seine runs through the city. No: Not the best answer Not quite. Best answer: Well done.",
				},
				{ after: "q-open", hidden: true, text: "Answer key This question has no answer key." },
				{
					after: "q-nested",
					hidden: true,
					text: "Answer key Seine: Best answer Loire: Not the best answer",
				},
			],
		},
		{
			locale: "fr" as const,
			rows: [
				{
					after: "q-single",
					hidden: true,
					text: "Corrigé Paris : Meilleure réponse Paris is the capital. Lyon : Pas la meilleure réponse Lyon is the third largest city.",
				},
				{
					after: "q-multiple",
					hidden: true,
					text: "Corrigé Red : Meilleure réponse Blue : Meilleure réponse Green : Pas la meilleure réponse Option 4 : Pas la meilleure réponse Meilleure réponse : Red and blue are both primary colours. Pas la meilleure réponse : Green mixes blue and yellow.",
				},
				{
					after: "q-mixed",
					hidden: true,
					text: "Corrigé Yes : Meilleure réponse The Seine runs through the city. No : Pas la meilleure réponse Not quite. Meilleure réponse : Well done.",
				},
				{ after: "q-open", hidden: true, text: "Corrigé Cette question n’a pas de corrigé." },
				{
					after: "q-nested",
					hidden: true,
					text: "Corrigé Seine : Meilleure réponse Loire : Pas la meilleure réponse",
				},
			],
		},
	])(
		"puts a hidden $locale answer key after each choice question in review HTML only",
		async ({ locale, rows }) => {
			const { review, learner } = await answerKeyBuilds(locale);

			expect(answerKeyRows(review)).toEqual(rows);
			const learnerLabel = new JSDOM(contentPage(review)).window.document.getElementById(
				"q-multiple-option-unlabelled-label",
			)?.textContent;
			expect(learnerLabel).toBe("Option 4");
			expect(rows[1]?.text).toContain(`${learnerLabel}${locale === "fr" ? " :" : ":"} `);
			expect(contentPage(review)).toContain('data-review-answers="true"');
			expect(contentPage(review)).toContain(
				`Paris</span>${locale === "fr" ? "\u00a0: " : ": "}<strong class="prx-answer-key-verdict">`,
			);
			expect(contentPage(review)).not.toContain("praxity-answer-key-->");
			for (const zip of Object.values(learner)) {
				const text = zip
					.getEntries()
					.filter((entry) => !entry.isDirectory)
					.map((entry) => entry.getData().toString("utf-8"))
					.join("\n");
				expect(text).not.toContain("praxity-answer-key");
				expect(text).not.toContain("prx-answer-key");
				expect(text).not.toContain("data-review-answers");
				for (const label of [
					...answerKeyStrings.en,
					...answerKeyStrings.fr,
					"prx-review-authoring",
					"Show answers",
					"Afficher les réponses",
				]) {
					expect(text).not.toContain(label);
				}
			}
		},
	);

	it.each([
		{
			locale: "en" as const,
			notes: [
				"Link “the plan” goes to “#”, which is a placeholder address.",
				"Image “team.png” has no alt text and isn’t marked decorative.",
			],
		},
		{
			locale: "fr" as const,
			notes: [
				"Le lien « the plan » mène à « # », une adresse d’exemple.",
				"L’image « team.png » n’a pas de texte de remplacement et n’est pas marquée comme décorative.",
			],
		},
	])("builds $locale Reviewer notes into review HTML only", async ({ locale, notes }) => {
		const { review, learner } = await answerKeyBuilds(locale, [
			{
				id: "link-block",
				type: "text",
				data: { content: '<p>Read <a href="#">the plan</a>.</p>' },
			},
			{ id: "photo", type: "image", data: { src: "team.png" } },
		] as DesktopExportInput["blocks"]);
		const data = new JSDOM(contentPage(review)).window.document.querySelector(
			"script[data-praxity-reviewer-notes]",
		);
		expect(JSON.parse(data?.textContent ?? "null")).toEqual([
			{ blockId: "link-block", href: "#", link: 0, text: notes[0] },
			{ blockId: "photo", text: notes[1] },
		]);
		expect(contentPage(review)).not.toContain("praxity-reviewer-notes-->");
		for (const zip of Object.values(learner)) {
			const text = zip
				.getEntries()
				.filter((entry) => !entry.isDirectory)
				.map((entry) => entry.getData().toString("utf-8"))
				.join("\n");
			for (const label of [
				"praxity-reviewer-notes",
				"prx-review-notes",
				...notes,
				"Reviewer notes",
				"Notes de révision",
			])
				expect(text).not.toContain(label);
		}
	});

	it("shows answer keys only while the review answers class is on the root", async () => {
		const { review } = await answerKeyBuilds("en");
		const { window } = new JSDOM(contentPage(review));
		const style = window.document.createElement("style");
		style.textContent = await readFile(
			path.resolve(testDir, "../template/review-comments.css"),
			"utf-8",
		);
		window.document.head.append(style);
		const keys = [...window.document.querySelectorAll<HTMLElement>("[data-praxity-answer-key]")];
		const shown = () => keys.map((key) => window.getComputedStyle(key).display !== "none");

		expect(shown()).toEqual([false, false, false, false, false]);
		window.document.documentElement.classList.add("prx-review-answers");
		expect(shown()).toEqual([true, true, true, true, true]);
		keys[1]?.previousElementSibling?.setAttribute("hidden", "");
		expect(shown()).toEqual([true, false, true, true, true]);
		const unselected = keys[2]?.previousElementSibling as HTMLElement | null | undefined;
		unselected?.setAttribute("data-group-oneof-unselected", "");
		unselected?.style.setProperty("display", "none");
		expect(shown()).toEqual([true, false, false, true, true]);
	});

	it("names the key in French for any French locale tag", () => {
		const [question] = answerKeyBlocks;
		if (!question) throw new Error("Expected a question");
		expect(renderAnswerKey(question, "FR-CA", (index) => `Option ${index + 1}`)).toContain(
			"Meilleure réponse",
		);
	});

	it("serves a stripped preview file even when the file has no deployment head slot", async () => {
		const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "review-answer-preview-"));
		try {
			const artifact = await compileCourse(
				{ ...desktopInput(true), blocks: answerKeyBlocks },
				{ mode: "desktop", prebuiltAssetsDir, projectDir: "/tmp/project", temporaryRoot },
			);
			try {
				const [exportDir] = await readdir(temporaryRoot);
				const indexPath = path.join(temporaryRoot, exportDir ?? "", "dist", "index.html");
				const index = await readFile(indexPath, "utf-8");
				expect(index).not.toContain("<!--praxity-deployment-head-->");
				const key = "<!--praxity-answer-key--><p>Paris: Best answer</p><!--/praxity-answer-key-->";
				expect(index.length).toBeGreaterThan(key.length);
				await writeFile(indexPath, key.padEnd(index.length, " "), "utf-8");
				for (const format of ["standalone", "electron-preview"] as const) {
					const preview = await deployCourse(artifact, { format });
					try {
						const chunks: Buffer[] = [];
						for await (const chunk of await preview.openFile("index.html")) chunks.push(chunk);
						expect(Buffer.concat(chunks).toString("utf-8")).not.toContain("Best answer");
					} finally {
						await preview.dispose();
					}
				}
			} finally {
				await artifact.dispose();
			}
		} finally {
			await rm(temporaryRoot, { recursive: true, force: true });
		}
	});

	it("keeps answer keys and Reviewer notes only in a Studio review preview, never in the learner preview formats", async () => {
		const note = "Link “the plan” goes to “#”, which is a placeholder address.";
		const artifact = await compileCourse(
			{
				...desktopInput(true),
				blocks: [
					...answerKeyBlocks,
					{ id: "plan", type: "text", data: { content: '<p>Read <a href="#">the plan</a>.</p>' } },
				] as DesktopExportInput["blocks"],
			},
			{ mode: "desktop", prebuiltAssetsDir, projectDir: "/tmp/project" },
		);
		try {
			const served = async (target: object) => {
				const preview = await deployCourse(artifact, target as { format: "standalone" });
				try {
					const pages = await Promise.all(
						preview.manifest.pages.map(async (page) => {
							const chunks: Buffer[] = [];
							for await (const chunk of await preview.openFile(`${page.slug}.html`))
								chunks.push(chunk);
							return Buffer.concat(chunks).toString("utf-8");
						}),
					);
					return { html: pages.join("\n"), revision: preview.manifest.revision };
				} finally {
					await preview.dispose();
				}
			};
			const review = await served({ format: "standalone", reviewMode: true });
			expect(review.html).toContain("data-praxity-answer-key");
			expect(review.html).toContain("Best answer");
			expect(review.html).not.toContain("<!--praxity-answer-key-->");
			expect(review.html).toContain("data-praxity-reviewer-notes");
			expect(review.html).toContain(note);
			expect(review.html).not.toContain("<!--praxity-reviewer-notes-->");
			for (const target of [
				{ format: "standalone" },
				{ format: "standalone", reviewMode: false },
				{ format: "electron-preview", reviewMode: true },
			]) {
				const learner = await served(target);
				expect(learner.html).not.toContain("data-praxity-answer-key");
				expect(learner.html).not.toContain("praxity-answer-key");
				expect(learner.html).not.toContain("Best answer");
				expect(learner.html).not.toContain("praxity-reviewer-notes");
				expect(learner.html).not.toContain(note);
				expect(learner.revision).not.toBe(review.revision);
			}
		} finally {
			await artifact.dispose();
		}
	});

	it("leaves the review page marker off pages without a choice question", async () => {
		const review = new AdmZip(
			(
				await buildScormPackage(desktopInput(true), {
					mode: "desktop",
					format: "html",
					prebuiltAssetsDir,
					projectDir: "/tmp/project",
				})
			).zip,
		);
		expect(contentPage(review)).toContain("data-praxity-review-comments");
		expect(contentPage(review)).not.toContain("data-review-answers");
		expect(contentPage(review)).not.toContain("data-praxity-answer-key");
	});

	it("loads, posts, and toggles comments without interpreting comment HTML", async () => {
		const dom = new JSDOM(
			"<!doctype html><html><head></head><body><main>Course</main></body></html>",
			{
				url: "https://reviews.example/s/abcdefghijklmnop/page-one.html",
				runScripts: "outside-only",
			},
		);
		Object.defineProperty(dom.window, "innerWidth", { configurable: true, value: 1200 });
		const maliciousText = '<img src=x onerror="alert(1)"> Helpful note';
		const fetchMock = vi
			.fn()
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify([
						{
							page: "page-1",
							name: "Reviewer",
							text: maliciousText,
							at: "2026-07-22T16:00:00.000Z",
						},
					]),
					{ status: 200, headers: { "Content-Type": "application/json" } },
				),
			)
			.mockResolvedValueOnce(
				new Response(
					JSON.stringify({
						page: "page-1",
						name: "Ariel",
						text: "Looks good",
						at: "2026-07-22T16:05:00.000Z",
					}),
					{ status: 201, headers: { "Content-Type": "application/json" } },
				),
			);
		reviewPageLayout(dom);
		dom.window.fetch = fetchMock;
		const configScript = dom.window.document.createElement("script");
		configScript.dataset.praxityReviewComments = "true";
		configScript.dataset.reviewPageId = "page-1";
		configScript.dataset.reviewLocale = "en";
		configScript.dataset.reviewExpiresAt = "2026-08-05T11:00:00.000Z";
		dom.window.document.head.append(configScript);
		const source = await readFile(scriptPath, "utf-8");
		dom.window.eval(source);

		await vi.waitFor(() => {
			expect(dom.window.document.querySelector('[role="complementary"]')).not.toBeNull();
			expect(dom.window.document.querySelector(".prx-review-comment-text")?.textContent).toBe(
				maliciousText,
			);
		});
		const sidebar = dom.window.document.querySelector('[role="complementary"]');
		const liveStatus = sidebar?.querySelector<HTMLElement>(".prx-review-status");
		expect(liveStatus?.hidden).toBe(false);
		expect(liveStatus?.classList.contains("praxity-a11y-sr-only")).toBe(true);
		expect(liveStatus?.textContent).toBe("");
		const hiddenChanges: MutationRecord[] = [];
		const statusObserver = new dom.window.MutationObserver((records) =>
			hiddenChanges.push(...records),
		);
		if (!liveStatus) throw new Error("Expected persistent live status");
		statusObserver.observe(liveStatus, { attributes: true, attributeFilter: ["hidden"] });
		expect(sidebar?.getAttribute("aria-label")).toBe("Comments");
		expect(sidebar?.querySelector("img")).toBeNull();
		expect(sidebar?.querySelector(".prx-review-footer")?.textContent).toBe(
			"Review copy — expires Aug 5, 2026",
		);
		expect(fetchMock.mock.calls[0]).toEqual([
			"https://reviews.example/s/abcdefghijklmnop/comments?page=page-1",
		]);

		const toggle = sidebar?.querySelector<HTMLButtonElement>(".prx-review-toggle");
		expect(toggle?.getAttribute("aria-expanded")).toBe("false");
		expect(toggle?.textContent).toContain("Comments");
		expect(toggle?.textContent).toContain("1");
		toggle?.focus();
		toggle?.click();
		expect(toggle?.getAttribute("aria-expanded")).toBe("true");
		expect(dom.window.document.activeElement).toBe(toggle);

		const name = sidebar?.querySelector<HTMLInputElement>("#prx-review-name");
		const text = sidebar?.querySelector<HTMLTextAreaElement>("#prx-review-text");
		const form = sidebar?.querySelector<HTMLFormElement>("form");
		if (!name || !text || !form) throw new Error("Expected the comment form");
		name.value = "Ariel";
		text.value = "Looks good";
		form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));

		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
		await vi.waitFor(() => expect(sidebar?.textContent).toContain("Looks good"));
		expect(fetchMock.mock.calls[1]?.[0]).toBe(
			"https://reviews.example/s/abcdefghijklmnop/comments",
		);
		expect(fetchMock.mock.calls[1]?.[1]).toEqual(
			expect.objectContaining({
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ page: "page-1", name: "Ariel", text: "Looks good" }),
			}),
		);
		await vi.waitFor(() =>
			expect(sidebar?.querySelector(".prx-review-status")?.textContent).toBe("Comment posted."),
		);
		expect(
			sidebar?.querySelector(".prx-review-status")?.classList.contains("praxity-a11y-sr-only"),
		).toBe(true);
		expect(sidebar?.querySelector(".prx-review-status")?.getAttribute("aria-live")).toBe("polite");
		expect(text.value).toBe("");
		expect(sidebar?.querySelector(".prx-review-status")).toBe(liveStatus);
		expect(liveStatus.hidden).toBe(false);
		expect(hiddenChanges).toHaveLength(0);
		statusObserver.disconnect();
		expect(source).not.toContain("innerHTML");
	});

	it("follows active slides and snapshots their question or heading while requests are in flight", async () => {
		const dom = new JSDOM(
			`<!doctype html><html><head>
			<script data-praxity-review-comments="true" data-review-page-id="module"></script>
			</head><body><div class="praxity-deck" data-ready="true"><div class="deck-workspace"><main><article data-deck-slide="one" hidden><h1>First slide</h1></article>
			<article data-deck-slide="two"><p class="praxity-assessment-stem">Which choice is helpful?</p></article>
			<article data-deck-slide="three" hidden><h2>Knowledge check</h2><p class="praxity-assessment-stem">First question?</p></article></main></div><nav id="deck-controls"><div class="deck-utilities"><details id="deck-more" open><summary>More</summary><div class="deck-utility-items"></div></details></div></nav></div></body></html>`,
			{
				url: "https://reviews.example/s/abcdefghijklmnop/module.html",
				runScripts: "outside-only",
			},
		);
		let resolvePost!: (value: Response) => void;
		let resolveFirst!: (value: Response) => void;
		let resolveInitial!: (value: Response) => void;
		const fetchMock = vi.fn().mockImplementation((_url, options) => {
			if (fetchMock.mock.calls.length === 1)
				return new Promise<Response>((resolve) => {
					resolveInitial = resolve;
				});
			if (options?.method === "POST")
				return new Promise<Response>((resolve) => {
					resolvePost = resolve;
				});
			if (_url.endsWith("page=one"))
				return new Promise<Response>((resolve) => {
					resolveFirst = resolve;
				});
			return Promise.resolve(
				new Response(
					JSON.stringify([{ page: "two", name: "Old", text: "Legacy", at: "2026-07-22" }]),
				),
			);
		});
		reviewPageLayout(dom);
		dom.window.fetch = fetchMock;
		dom.window.eval(await readFile(scriptPath, "utf-8"));
		const doc = dom.window.document;
		await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
		const deckToggle = doc.querySelector<HTMLButtonElement>(
			".deck-utility-items .prx-review-toggle",
		);
		const sidebar = doc.querySelector<HTMLElement>(".prx-review-sidebar");
		expect(sidebar?.parentElement).toBe(doc.querySelector(".deck-workspace"));
		expect(sidebar?.parentElement?.contains(doc.querySelector("#deck-controls"))).toBe(false);
		expect(deckToggle).not.toBeNull();
		expect(deckToggle?.getAttribute("aria-label")).toBe("Expand comments");
		expect(deckToggle?.querySelector("svg")).not.toBeNull();
		expect(deckToggle?.querySelector(".prx-review-count")).toBeNull();
		expect(sidebar?.hidden).toBe(true);
		deckToggle?.focus();
		deckToggle?.click();
		expect(sidebar?.hidden).toBe(false);
		expect(sidebar?.querySelector(".prx-review-toggle")).toBe(deckToggle);
		expect(deckToggle?.getAttribute("aria-label")).toBe("Close comments");
		expect(doc.activeElement).toBe(deckToggle);
		expect(doc.querySelector(".prx-review-context")?.textContent).toBe(
			"Commenting on: Which choice is helpful?",
		);
		expect(doc.querySelector(".prx-review-submit")?.nextElementSibling).toBe(
			doc.querySelector(".prx-review-context"),
		);
		const style = doc.createElement("style");
		style.textContent = await readFile(
			path.resolve(testDir, "../template/review-comments.css"),
			"utf8",
		);
		doc.head.append(style);
		if (!sidebar) throw new Error("Expected review sidebar");
		expect(dom.window.getComputedStyle(sidebar).position).toBe("absolute");
		expect(dom.window.getComputedStyle(sidebar).bottom).toBe("0px");
		expect(dom.window.getComputedStyle(sidebar).height).toBe("auto");
		const context = doc.querySelector(".prx-review-context");
		if (!context) throw new Error("Expected comment context");
		expect(["", "normal", "400"]).toContain(dom.window.getComputedStyle(context).fontWeight);
		expect(doc.querySelector(".prx-review-comment-heading")).toBeNull();
		const name = doc.querySelector<HTMLInputElement>("#prx-review-name");
		const text = doc.querySelector<HTMLTextAreaElement>("#prx-review-text");
		if (!name || !text) throw new Error("Expected comment inputs");
		name.value = "Reviewer";
		text.value = "My note";
		doc.querySelector("form")?.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
		expect(fetchMock).toHaveBeenCalledTimes(1);
		resolveInitial(
			new Response(
				JSON.stringify([{ page: "two", name: "Old", text: "Legacy", at: "2026-07-22" }]),
			),
		);
		await vi.waitFor(() =>
			expect(doc.querySelector<HTMLButtonElement>(".prx-review-submit")?.disabled).toBe(false),
		);
		expect(doc.querySelector(".prx-review-comment-text")?.textContent).toBe("Legacy");
		deckToggle?.click();
		expect(doc.querySelector(".prx-review-count")?.textContent).toBe("1");
		deckToggle?.click();
		doc.querySelector("form")?.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
		const payload = JSON.parse(fetchMock.mock.calls[1][1].body);
		expect(payload).toEqual({
			page: "two",
			pageHeading: "Which choice is helpful?",
			name: "Reviewer",
			text: "My note",
		});
		expect(doc.querySelector(".prx-review-comment-heading")).toBeNull();
		const change = (pageId: string) =>
			dom.window.dispatchEvent(
				new dom.window.CustomEvent("praxity:active-page-change", { detail: { pageId } }),
			);
		change("one");
		expect(doc.querySelector(".prx-review-context")?.textContent).toBe(
			"Commenting on: First slide",
		);
		expect(doc.querySelector<HTMLButtonElement>(".prx-review-submit")?.disabled).toBe(true);
		doc.querySelector("form")?.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
		expect(fetchMock).toHaveBeenCalledTimes(3);
		change("two");
		await vi.waitFor(() =>
			expect(doc.querySelector(".prx-review-comment-text")?.textContent).toBe("Legacy"),
		);
		text.value = "New draft";
		resolvePost(new Response(JSON.stringify({ ...payload, at: "2026-07-22" })));
		await vi.waitFor(() =>
			expect(doc.querySelector<HTMLButtonElement>(".prx-review-submit")?.disabled).toBe(false),
		);
		expect(text.value).toBe("New draft");
		resolveFirst(
			new Response(JSON.stringify([{ page: "one", name: "Other", text: "Stale result" }])),
		);
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(doc.querySelector(".prx-review-list")?.textContent).not.toContain("Stale result");
		change("three");
		expect(doc.querySelector(".prx-review-context")?.textContent).toBe(
			"Commenting on: Knowledge check",
		);
		dom.window.close();
	});

	it.each(navigationCases)(
		"clears an unchanged submitted draft after successful delayed POST during $label navigation",
		async ({ pageId }) => {
			const { dom, doc, text, name, form, submit, fetchMock, resolvePost } =
				await delayedPostReviewDom();
			const submitted = "  Submitted note  ";
			name.value = "Reviewer";
			text.value = submitted;
			form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
			expect(fetchMock).toHaveBeenCalledTimes(2);
			expect(doc.querySelectorAll(".prx-review-comment")).toHaveLength(0);
			expect(text.value).toBe("  Submitted note  ");
			expect(submit.disabled).toBe(true);
			expect(submit.textContent).toBe("Posting…");
			expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
				page: "two",
				pageHeading: "Second slide",
				text: "Submitted note",
			});
			navigateReviewPage(dom, pageId);
			await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(pageId === "one" ? 3 : 2));
			resolvePost(
				new Response(
					JSON.stringify({
						page: "two",
						name: "Reviewer",
						text: submitted.trim(),
						at: "2026-07-22T16:00:00.000Z",
					}),
					{ status: 201 },
				),
			);
			await vi.waitFor(() => expect(submit.disabled).toBe(false));
			expect(text.value).toBe("");
			expect(doc.querySelectorAll(".prx-review-comment")).toHaveLength(pageId === "two" ? 1 : 0);
			if (pageId === "two")
				expect(doc.querySelector(".prx-review-comment-text")?.textContent).toBe("Submitted note");
			dom.window.close();
		},
	);

	it.each(navigationCases)(
		"preserves a newer draft after successful delayed POST during $label navigation",
		async ({ pageId }) => {
			const { dom, doc, text, name, form, submit, fetchMock, resolvePost } =
				await delayedPostReviewDom();
			name.value = "Reviewer";
			text.value = "  Submitted note  ";
			form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
			expect(fetchMock).toHaveBeenCalledTimes(2);
			expect(doc.querySelectorAll(".prx-review-comment")).toHaveLength(0);
			expect(text.value).toBe("  Submitted note  ");
			expect(submit.disabled).toBe(true);
			expect(submit.textContent).toBe("Posting…");
			expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
				page: "two",
				pageHeading: "Second slide",
				text: "Submitted note",
			});
			navigateReviewPage(dom, pageId);
			await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(pageId === "one" ? 3 : 2));
			text.value = "Newer draft";
			resolvePost(
				new Response(JSON.stringify({ page: "two", text: "Submitted note" }), { status: 201 }),
			);
			await vi.waitFor(() => expect(submit.disabled).toBe(false));
			expect(text.value).toBe("Newer draft");
			expect(doc.querySelectorAll(".prx-review-comment")).toHaveLength(pageId === "two" ? 1 : 0);
			dom.window.close();
		},
	);

	it.each(navigationCases)(
		"preserves the submitted draft after failed delayed POST during $label navigation",
		async ({ pageId }) => {
			const { dom, doc, text, name, form, submit, fetchMock, resolvePost } =
				await delayedPostReviewDom();
			name.value = "Reviewer";
			text.value = "  Submitted note  ";
			form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
			expect(fetchMock).toHaveBeenCalledTimes(2);
			expect(doc.querySelectorAll(".prx-review-comment")).toHaveLength(0);
			expect(text.value).toBe("  Submitted note  ");
			expect(submit.disabled).toBe(true);
			expect(submit.textContent).toBe("Posting…");
			expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
				page: "two",
				pageHeading: "Second slide",
				text: "Submitted note",
			});
			navigateReviewPage(dom, pageId);
			await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(pageId === "one" ? 3 : 2));
			resolvePost(new Response("{}", { status: 500 }));
			await vi.waitFor(() => expect(submit.disabled).toBe(false));
			expect(text.value).toBe("  Submitted note  ");
			expect(doc.querySelectorAll(".prx-review-comment")).toHaveLength(0);
			if (pageId === "two")
				expect(doc.querySelector<HTMLElement>(".prx-review-error")?.hidden).toBe(false);
			dom.window.close();
		},
	);

	it("uses French accessible labels for French review builds", async () => {
		const dom = new JSDOM(
			"<!doctype html><html><head></head><body><main><h1>Introduction</h1></main></body></html>",
			{
				url: "https://reviews.example/s/abcdefghijklmnop/page-one.html",
				runScripts: "outside-only",
			},
		);
		reviewPageLayout(dom);
		dom.window.fetch = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify([
					{
						name: "<b>Réviseur</b>",
						text: "<img src=x onerror=alert(1)> Note",
						pageHeading: "<em>Introduction</em>",
					},
				]),
			),
		);
		const configScript = dom.window.document.createElement("script");
		configScript.dataset.praxityReviewComments = "true";
		configScript.dataset.reviewPageId = "page-1";
		configScript.dataset.reviewLocale = "fr";
		configScript.dataset.reviewExpiresAt = "2026-08-05T11:00:00.000Z";
		dom.window.document.head.append(configScript);
		const source = await readFile(scriptPath, "utf-8");
		dom.window.eval(source);

		await vi.waitFor(() =>
			expect(
				dom.window.document.querySelector('[role="complementary"]')?.getAttribute("aria-label"),
			).toBe("Commentaires"),
		);
		expect(dom.window.document.querySelector('label[for="prx-review-name"]')?.textContent).toBe(
			"Nom",
		);
		expect(dom.window.document.querySelector('label[for="prx-review-text"]')?.textContent).toBe(
			"Commentaire",
		);
		expect(source).toContain("Commentaire publié.");
		expect(dom.window.document.querySelector(".prx-review-context")?.textContent).toBe(
			"Commentaire sur\u202f: Introduction",
		);
		await vi.waitFor(() =>
			expect(dom.window.document.querySelector(".prx-review-comment-text")?.textContent).toBe(
				"<img src=x onerror=alert(1)> Note",
			),
		);
		expect(
			dom.window.document.querySelector(".prx-review-comment-byline strong")?.textContent,
		).toBe("<b>Réviseur</b>");
		expect(dom.window.document.querySelector(".prx-review-comment-heading")?.textContent).toBe(
			"<em>Introduction</em>",
		);
		expect(
			dom.window.document.querySelector(
				".prx-review-list img, .prx-review-list b, .prx-review-list em",
			),
		).toBeNull();
		expect(dom.window.document.querySelector(".prx-review-footer")?.textContent).toBe(
			"Copie de révision — expire le 5 août 2026",
		);
		expect(dom.window.document.querySelector(".prx-review-tools")).toBeNull();
		dom.window.close();
	});
	it("names the Review tools button and its stack in French local review", async () => {
		const reviewId = localReviewId;
		const reviewer = localReviewer;
		const created = await createThread(
			{
				schema: 1,
				reviewId,
				course: { namespace: null, bound: false },
				changeSeq: 0,
				threads: [],
				receipts: [],
			},
			reviewer,
			{
				reviewId,
				requestId: "22222222-2222-4222-8222-222222222222",
				anchor: {
					courseId: null,
					lessonId: "lesson",
					pageId: "page",
					nodeId: null,
					blockId: null,
					revision: "revision",
					quote: null,
					pin: null,
					tab: null,
					revealPath: [],
					cssPath: null,
					context: { pageTitle: "Introduction", targetLabel: null },
				},
				body: "Note",
			},
			{ now: () => "2026-10-19T12:34:00.000Z", uuid: () => crypto.randomUUID() },
		);
		if (!created.ok) throw new Error(created.code);
		const dom = await localReviewPage("fr", { state: created.state });
		const tools = dom.window.document.querySelector<HTMLButtonElement>(".prx-review-tools");
		await vi.waitFor(() =>
			expect(tools?.getAttribute("aria-label")).toBe(
				"Outils de révision, commentaires ouverts\u202f: 1",
			),
		);
		expect(tools?.textContent).toBe("Outils de révision1");
		expect(tools?.getAttribute("aria-expanded")).toBe("false");
		tools?.click();
		expect(tools?.getAttribute("aria-expanded")).toBe("true");
		expect(
			Array.from(
				dom.window.document.querySelectorAll<HTMLButtonElement>(
					".prx-review-tools ~ button, .prx-review-tools ~ .prx-review-header-actions > button",
				),
				(control) => control.getAttribute("aria-label") || control.textContent,
			),
		).toEqual(["Développer les commentaires", "Commenter…", "Repère"]);
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	const authoringCopy = {
		en: { authoring: "Authoring", showAnswers: "Show answers" },
		fr: { authoring: "Création", showAnswers: "Afficher les réponses" },
	};

	it.each(["en", "fr"] as const)(
		"opens the %s Authoring menu and toggles Show answers from the menu and the Review tools stack",
		async (locale) => {
			const dom = await localReviewPage(locale, { answers: true });
			const doc = dom.window.document;
			const copy = authoringCopy[locale];
			const { button, menu, menuItem } = authoringControls(doc);
			const stackItem = doc.querySelector<HTMLButtonElement>(
				".prx-review-header-actions > .prx-review-show-answers",
			);
			const outside = doc.querySelector("main");
			if (!stackItem || !outside) throw new Error("Missing Authoring controls");
			const pressed = () => [menuItem, stackItem].map((item) => item.getAttribute("aria-pressed"));
			const answersOn = () => doc.documentElement.classList.contains("prx-review-answers");
			const pageKeys: string[] = [];
			doc.addEventListener("keydown", (event) => pageKeys.push(event.key));

			expect(button.textContent).toBe(copy.authoring);
			expect(button.parentElement?.parentElement).toBe(doc.body);
			expect(button.getAttribute("aria-expanded")).toBe("false");
			expect(doc.getElementById(button.getAttribute("aria-controls") ?? "")).toBe(menu);
			expect(button.hasAttribute("popovertarget")).toBe(false);
			expect(menu.hasAttribute("popover")).toBe(false);
			expect(menu.hidden).toBe(true);
			expect(Array.from(menu.querySelectorAll("button"), (item) => item.textContent)).toEqual([
				copy.showAnswers,
			]);
			expect(menu.querySelector(".prx-review-count")).toBeNull();
			expect(
				Array.from(
					doc.querySelectorAll(".prx-review-tools ~ .prx-review-header-actions > button"),
					(item) => item.textContent,
				).at(-1),
			).toBe(copy.showAnswers);
			expect(pressed()).toEqual(["false", "false"]);
			expect(answersOn()).toBe(false);

			button.click();
			expect(button.getAttribute("aria-expanded")).toBe("true");
			expect(menu.hidden).toBe(false);
			expect(doc.activeElement).toBe(menuItem);
			for (const key of ["[", "ArrowRight", "Escape"])
				menuItem.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key, bubbles: true }));
			expect(pageKeys).toEqual([]);
			expect(button.getAttribute("aria-expanded")).toBe("false");
			expect(menu.hidden).toBe(true);
			expect(doc.activeElement).toBe(button);

			button.click();
			expect(doc.activeElement).toBe(menuItem);
			button.click();
			expect(menu.hidden).toBe(true);
			expect(doc.activeElement).toBe(button);

			button.click();
			expect(doc.activeElement).toBe(menuItem);
			outside.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
			expect(button.getAttribute("aria-expanded")).toBe("false");
			expect(menu.hidden).toBe(true);
			await vi.waitFor(() => expect(doc.activeElement).toBe(button));

			button.click();
			menuItem.click();
			expect(answersOn()).toBe(true);
			expect(pressed()).toEqual(["true", "true"]);
			expect(dom.window.sessionStorage.getItem("praxity-review-answers")).toBe("true");
			stackItem.click();
			expect(answersOn()).toBe(false);
			expect(pressed()).toEqual(["false", "false"]);
			expect(dom.window.sessionStorage.getItem("praxity-review-answers")).toBeNull();
			dom.window.dispatchEvent(new dom.window.Event("pagehide"));
			dom.window.close();
		},
	);

	it("returns focus to Authoring after an outside press only when the press left no other control focused", async () => {
		const dom = await localReviewPage("en", { answers: true });
		const doc = dom.window.document;
		const { button, menu, menuItem } = authoringControls(doc);
		const main = doc.querySelector("main");
		const next = doc.createElement("button");
		next.textContent = "Next";
		main?.append(next);
		const settle = () => new Promise((resolve) => dom.window.setTimeout(resolve));

		button.click();
		main?.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
		menuItem.blur();
		expect(doc.activeElement).toBe(doc.body);
		await settle();
		expect(doc.activeElement).toBe(button);

		button.click();
		next.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
		next.focus();
		await settle();
		expect(menu.hidden).toBe(true);
		expect(doc.activeElement).toBe(next);

		button.click();
		next.focus();
		next.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
		next.blur();
		await settle();
		expect(menu.hidden).toBe(true);
		expect(doc.activeElement).not.toBe(button);
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("restores Show answers for the tab on the next page with answer keys", async () => {
		const dom = await localReviewPage("en", {
			answers: true,
			before: (page) => page.window.sessionStorage.setItem("praxity-review-answers", "true"),
		});
		const doc = dom.window.document;
		expect(doc.documentElement.classList.contains("prx-review-answers")).toBe(true);
		expect(
			Array.from(doc.querySelectorAll(".prx-review-show-answers"), (item) =>
				item.getAttribute("aria-pressed"),
			),
		).toEqual(["true", "true"]);
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("reads Show answers again when the browser restores the page from its back/forward cache", async () => {
		const dom = await localReviewPage("en", { answers: true });
		const doc = dom.window.document;
		const storage = dom.window.sessionStorage;
		const { menuItem } = authoringControls(doc);
		const restored = (persisted: boolean) =>
			dom.window.dispatchEvent(Object.assign(new dom.window.Event("pageshow"), { persisted }));
		const state = () => [
			doc.documentElement.classList.contains("prx-review-answers"),
			...Array.from(doc.querySelectorAll(".prx-review-show-answers"), (item) =>
				item.getAttribute("aria-pressed"),
			),
		];

		menuItem.click();
		expect(state()).toEqual([true, "true", "true"]);
		storage.removeItem("praxity-review-answers");
		restored(true);
		expect(state()).toEqual([false, "false", "false"]);
		storage.setItem("praxity-review-answers", "true");
		restored(true);
		expect(state()).toEqual([true, "true", "true"]);
		Object.defineProperty(dom.window, "sessionStorage", {
			configurable: true,
			get() {
				throw new dom.window.DOMException("Storage is disabled", "SecurityError");
			},
		});
		restored(true);
		expect(state()).toEqual([true, "true", "true"]);
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("still toggles Show answers when session storage throws", async () => {
		const dom = await localReviewPage("en", {
			answers: true,
			before: (page) =>
				Object.defineProperty(page.window, "sessionStorage", {
					configurable: true,
					get() {
						throw new page.window.DOMException("Storage is disabled", "SecurityError");
					},
				}),
		});
		const doc = dom.window.document;
		const item = doc.querySelector<HTMLButtonElement>(".prx-review-authoring-menu > button");
		expect(doc.documentElement.classList.contains("prx-review-answers")).toBe(false);
		item?.click();
		expect(doc.documentElement.classList.contains("prx-review-answers")).toBe(true);
		expect(item?.getAttribute("aria-pressed")).toBe("true");
		item?.click();
		expect(doc.documentElement.classList.contains("prx-review-answers")).toBe(false);
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("renders no Authoring menu or Show answers on a review page without answer keys", async () => {
		const dom = await localReviewPage("en", {
			before: (page) => page.window.sessionStorage.setItem("praxity-review-answers", "true"),
		});
		const doc = dom.window.document;
		await vi.waitFor(() => expect(doc.querySelector(".prx-review-tools")).not.toBeNull());
		expect(doc.querySelector(".prx-review-authoring")).toBeNull();
		expect(doc.querySelector(".prx-review-show-answers")).toBeNull();
		expect(doc.documentElement.classList.contains("prx-review-answers")).toBe(false);
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("moves focus from the Authoring menu to Review tools when the window narrows below 1024px", async () => {
		let narrow = (_next: boolean) => {};
		const dom = await localReviewPage("en", {
			answers: true,
			before: (page) => {
				narrow = wideQuery(page, true);
			},
		});
		const doc = dom.window.document;
		const { button, menu, menuItem } = authoringControls(doc);
		button.click();
		expect(doc.activeElement).toBe(menuItem);
		(button.parentElement as HTMLElement).style.display = "none";
		narrow(false);
		expect(doc.activeElement).toBe(doc.querySelector(".prx-review-tools"));
		expect(menu.hidden).toBe(true);
		expect(button.getAttribute("aria-expanded")).toBe("false");
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("moves focus to the stack's Show answers when the window narrows with Comments open", async () => {
		let narrow = (_next: boolean) => {};
		const dom = await localReviewPage("en", {
			answers: true,
			before: (page) => {
				narrow = wideQuery(page, true);
			},
		});
		const doc = dom.window.document;
		await addReviewCss(doc);
		const { button, menuItem } = authoringControls(doc);
		const comments = doc.querySelector<HTMLButtonElement>(".prx-review-toggle");
		comments?.click();
		expect(doc.querySelector(".prx-review-sidebar--collapsed")).toBeNull();
		button.click();
		expect(doc.activeElement).toBe(menuItem);
		(button.parentElement as HTMLElement).style.display = "none";
		narrow(false);
		expect(doc.activeElement).toBe(
			doc.querySelector(".prx-review-header-actions > .prx-review-show-answers"),
		);
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("closes the Authoring menu when focus leaves it, so Escape after Shift+Tab finds it closed", async () => {
		const dom = await localReviewPage("en", { answers: true });
		const doc = dom.window.document;
		const { button, menu, menuItem } = authoringControls(doc);
		const comments = doc.querySelector<HTMLButtonElement>(".prx-review-toggle");
		if (!comments) throw new Error("Missing Comments button");

		button.click();
		menuItem.blur();
		expect(menu.hidden).toBe(false);
		button.click();
		button.click();
		expect(doc.activeElement).toBe(menuItem);
		button.focus();
		expect(menu.hidden).toBe(false);
		comments.focus();
		expect(doc.activeElement).toBe(comments);
		expect(menu.hidden).toBe(true);
		expect(button.getAttribute("aria-expanded")).toBe("false");
		comments.dispatchEvent(
			new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		expect(menu.hidden).toBe(true);
		expect(doc.activeElement).toBe(comments);
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("keeps the Authoring menu open for a press inside it, so Show answers still activates", async () => {
		const dom = await localReviewPage("en", { answers: true });
		const doc = dom.window.document;
		const { button, menu, menuItem } = authoringControls(doc);

		button.click();
		menuItem.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
		expect(menu.hidden).toBe(false);
		menuItem.click();
		expect(doc.documentElement.classList.contains("prx-review-answers")).toBe(true);
		expect(menuItem.getAttribute("aria-pressed")).toBe("true");
		expect(menu.hidden).toBe(false);
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("closes the Authoring menu on Escape after focus fell out of it, returning focus only from the page body", async () => {
		const dom = await localReviewPage("en", { answers: true });
		const doc = dom.window.document;
		const { button, menu, menuItem } = authoringControls(doc);
		const comments = doc.querySelector<HTMLButtonElement>(".prx-review-toggle");
		if (!comments) throw new Error("Missing Comments button");
		const pressEscape = (target: Element) =>
			target.dispatchEvent(
				new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
			);

		button.click();
		menu.dispatchEvent(new dom.window.Event("pointerdown", { bubbles: true }));
		menuItem.blur();
		expect(doc.activeElement).toBe(doc.body);
		expect(menu.hidden).toBe(false);
		pressEscape(doc.body);
		expect(menu.hidden).toBe(true);
		expect(button.getAttribute("aria-expanded")).toBe("false");
		expect(doc.activeElement).toBe(button);

		button.click();
		menuItem.blur();
		comments.focus();
		expect(menu.hidden).toBe(false);
		pressEscape(comments);
		expect(menu.hidden).toBe(true);
		expect(button.getAttribute("aria-expanded")).toBe("false");
		expect(doc.activeElement).toBe(comments);
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("reuses the local page's layout observer for Authoring instead of replacing it", async () => {
		let created = 0;
		const dom = await localReviewPage("en", {
			answers: true,
			before: (page) => {
				page.window.ResizeObserver = class {
					constructor() {
						created += 1;
					}
					observe() {}
					unobserve() {}
					disconnect() {}
				} as unknown as typeof ResizeObserver;
			},
		});
		expect(dom.window.document.querySelector(".prx-review-authoring-button")).not.toBeNull();
		expect(created).toBe(1);
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("hands focus to Close comments when an exported page narrows below 1024px with Comments open", async () => {
		let narrow = (_next: boolean) => {};
		const dom = legacyReviewPage("en", (page) => {
			narrow = wideQuery(page, true);
		});
		dom.window.eval(await readFile(scriptPath, "utf-8"));
		const doc = dom.window.document;
		await addReviewCss(doc);
		const { button, menu, menuItem } = authoringControls(doc);
		const comments = doc.querySelector<HTMLButtonElement>(".prx-review-toggle");
		if (!comments) throw new Error("Missing Comments button");
		comments.click();
		expect(doc.querySelector(".prx-review-sidebar--collapsed")).toBeNull();
		button.click();
		expect(doc.activeElement).toBe(menuItem);
		(button.parentElement as HTMLElement).style.display = "none";
		menuItem.blur();
		expect(doc.activeElement).toBe(doc.body);
		narrow(false);
		expect(menu.hidden).toBe(true);
		expect(button.getAttribute("aria-expanded")).toBe("false");
		expect(doc.activeElement).toBe(comments);
		dom.window.close();
	});

	it("leaves the Authoring menu open when an exported page narrows and Authoring stays visible", async () => {
		let narrow = (_next: boolean) => {};
		const dom = legacyReviewPage("en", (page) => {
			narrow = wideQuery(page, true);
		});
		dom.window.eval(await readFile(scriptPath, "utf-8"));
		const doc = dom.window.document;
		await addReviewCss(doc);
		const { button, menu, menuItem } = authoringControls(doc);
		button.click();
		narrow(false);
		expect(menu.hidden).toBe(false);
		expect(doc.activeElement).toBe(menuItem);
		dom.window.close();
	});

	it.each(["en", "fr"] as const)(
		"gives %s exported review pages the Authoring menu without a Review tools stack",
		async (locale) => {
			const dom = legacyReviewPage(locale);
			dom.window.eval(await readFile(scriptPath, "utf-8"));
			const doc = dom.window.document;
			const button = doc.querySelector<HTMLButtonElement>(".prx-review-authoring-button");
			expect(button?.textContent).toBe(authoringCopy[locale].authoring);
			expect(doc.querySelector(".prx-review-tools")).toBeNull();
			const items = doc.querySelectorAll<HTMLButtonElement>(".prx-review-show-answers");
			expect(Array.from(items, (item) => item.textContent)).toEqual([
				authoringCopy[locale].showAnswers,
			]);
			button?.click();
			expect(doc.activeElement).toBe(items[0]);
			items[0]?.click();
			expect(doc.documentElement.classList.contains("prx-review-answers")).toBe(true);
			dom.window.close();
		},
	);

	it("moves Authoring when the exported page's top bar changes height without a window resize", async () => {
		let height = 52;
		const observed: Element[] = [];
		const callbacks: ResizeObserverCallback[] = [];
		const dom = legacyReviewPage("en", (page) => {
			const bar = page.window.document.createElement("div");
			bar.className = "praxity-top-bar-fallback";
			bar.style.position = "sticky";
			bar.getBoundingClientRect = () =>
				({
					x: 0,
					y: 0,
					top: 0,
					left: 0,
					right: 1280,
					bottom: height,
					width: 1280,
					height,
				}) as DOMRect;
			page.window.document.body.prepend(bar);
			page.window.ResizeObserver = class {
				constructor(callback: ResizeObserverCallback) {
					callbacks.push(callback);
				}
				observe(target: Element) {
					observed.push(target);
				}
				unobserve() {}
				disconnect() {}
			} as unknown as typeof ResizeObserver;
		});
		dom.window.eval(await readFile(scriptPath, "utf-8"));
		const doc = dom.window.document;
		const topBar = () => doc.documentElement.style.getPropertyValue("--prx-review-top-bar-height");
		expect(topBar()).toBe("52px");
		expect(observed).toEqual([doc.querySelector(".praxity-top-bar-fallback")]);
		height = 112;
		for (const callback of callbacks) callback([], {} as ResizeObserver);
		expect(topBar()).toBe("112px");
		dom.window.close();
	});

	it("hides Authoring while the phone outline drawer is open", async () => {
		const dom = legacyReviewPage("en");
		dom.window.eval(await readFile(scriptPath, "utf-8"));
		const doc = dom.window.document;
		await addReviewCss(doc);
		const { menu } = authoringControls(doc);
		const authoring = menu.parentElement as HTMLElement;
		expect(dom.window.getComputedStyle(authoring).display).not.toBe("none");
		doc.body.classList.add("praxity-nav-open");
		expect(dom.window.getComputedStyle(authoring).display).toBe("none");
		dom.window.close();
	});

	it("places Authoring at the inline end below the measured learner top bar", async () => {
		let height = 52;
		const dom = legacyReviewPage("en", (page) => {
			const bar = page.window.document.createElement("div");
			bar.className = "praxity-top-bar-fallback";
			bar.style.position = "sticky";
			bar.getBoundingClientRect = () =>
				({
					x: 0,
					y: 0,
					top: 0,
					left: 0,
					right: 1280,
					bottom: height,
					width: 1280,
					height,
				}) as DOMRect;
			page.window.document.body.prepend(bar);
		});
		dom.window.eval(await readFile(scriptPath, "utf-8"));
		const doc = dom.window.document;
		await addReviewCss(doc);
		const topBar = () => doc.documentElement.style.getPropertyValue("--prx-review-top-bar-height");
		expect(topBar()).toBe("52px");
		height = 96;
		dom.window.dispatchEvent(new dom.window.Event("resize"));
		expect(topBar()).toBe("96px");

		const { menu } = authoringControls(doc);
		const authoring = dom.window.getComputedStyle(menu.parentElement as HTMLElement);
		expect(authoring.position).toBe("fixed");
		expect(authoring.getPropertyValue("inset-block-start")).toBe(
			"calc(var(--prx-review-top-bar-height, 0px) + 16px)",
		);
		expect(authoring.getPropertyValue("inset-inline-end")).toBe("var(--prx-review-authoring-end)");
		expect([authoring.top, authoring.right, authoring.bottom, authoring.left]).toEqual([
			"auto",
			"auto",
			"auto",
			"auto",
		]);
		expect(dom.window.getComputedStyle(menu).display).toBe("none");
		Object.defineProperty(dom.window, "innerWidth", { configurable: true, value: 320 });
		doc.documentElement.style.fontSize = "32px";
		const phoneMenu = dom.window.getComputedStyle(menu);
		expect([phoneMenu.minWidth, phoneMenu.maxWidth]).toEqual(["288px", "288px"]);
		dom.window.close();
	});

	it("puts Show answers among the deck utilities on Guided slides review pages", async () => {
		const dom = new JSDOM(
			`<!doctype html><html><head>
			<script data-praxity-review-comments="true" data-review-page-id="module" data-review-answers="true"></script>
			</head><body><div class="praxity-deck" data-ready="true"><div class="deck-workspace"><main><article data-deck-slide="one"><h1>First slide</h1></article></main></div><nav id="deck-controls"><div class="deck-utilities"><details id="deck-more" open><summary>More</summary><div class="deck-utility-items"></div></details></div></nav></div></body></html>`,
			{ url: "https://reviews.example/s/abcdefghijklmnop/module.html", runScripts: "outside-only" },
		);
		reviewPageLayout(dom);
		dom.window.fetch = vi.fn(async () => new Response("[]")) as typeof dom.window.fetch;
		dom.window.sessionStorage.setItem("praxity-review-answers", "true");
		dom.window.eval(await readFile(scriptPath, "utf-8"));
		const doc = dom.window.document;
		const items = Array.from(doc.querySelectorAll<HTMLButtonElement>(".prx-review-show-answers"));
		expect(items.map((item) => item.parentElement?.className)).toEqual(["deck-utility-items"]);
		expect(items[0]?.textContent).toBe("Show answers");
		expect(doc.querySelector(".prx-review-authoring")).toBeNull();
		expect(doc.documentElement.classList.contains("prx-review-answers")).toBe(true);
		expect(items[0]?.getAttribute("aria-pressed")).toBe("true");
		items[0]?.click();
		expect(doc.documentElement.classList.contains("prx-review-answers")).toBe(false);
		expect(dom.window.sessionStorage.getItem("praxity-review-answers")).toBeNull();
		dom.window.close();
	});

	const notesCopy = {
		en: { authoring: "Authoring", notes: "Reviewer notes", none: "No notes for this page." },
		fr: { authoring: "Création", notes: "Notes de révision", none: "Aucune note pour cette page." },
	};

	function withNotes(notes: unknown[]) {
		return (dom: JSDOM) => {
			const doc = dom.window.document;
			const data = doc.createElement("script");
			data.type = "application/json";
			data.setAttribute("data-praxity-reviewer-notes", "");
			data.textContent = JSON.stringify(notes);
			doc.head.append(data);
			doc
				.querySelector("main")
				?.insertAdjacentHTML(
					"beforeend",
					`<div class="praxity-block" data-block-id="link-block"><p>Read <a href="#top">the intro</a> and <a href="#">the plan</a></p></div><div class="praxity-block" data-block-id="question"><p>Which city?</p></div><div class="praxity-block" data-block-id="two-links"><p>Read <a href="#">the plan</a>, then <a href="#">the worksheet</a>.</p></div><div data-accordion-item>${renderDisclosureHeading("Soil", "soil-button", "soil-panel", 3, true)}<div id="soil-panel" class="praxity-accordion-panel" data-disclosure-panel role="group"><div class="praxity-block" data-block-id="soil"><p>Soil facts</p></div></div></div><div role="tablist"><button type="button" role="tab" aria-controls="tab-panel-a" aria-selected="true">A</button><button type="button" role="tab" aria-controls="tab-panel-b" aria-selected="false">B</button></div><div id="tab-panel-a" role="tabpanel"></div><div id="tab-panel-b" role="tabpanel" hidden><div class="praxity-block" data-block-id="tab-text"><p>Tab facts</p></div></div><div class="praxity-block" data-block-id="lyon" hidden><p>Lyon facts</p></div><div class="praxity-resources-page"><ul><li><a href="https://example.com/a">Handbook</a></li><li><a href="https://example.com/a">Policy</a></li></ul></div>`,
				);
			for (const tab of Array.from(doc.querySelectorAll<HTMLButtonElement>('[role="tab"]')))
				tab.addEventListener("click", () => {
					for (const panel of Array.from(doc.querySelectorAll<HTMLElement>('[role="tabpanel"]')))
						panel.hidden = panel.id !== tab.getAttribute("aria-controls");
				});
			for (const button of Array.from(doc.querySelectorAll<HTMLElement>("main button")))
				button.getBoundingClientRect = () => ({ width: 120, height: 24 }) as DOMRect;
			const accordion = doc.getElementById("soil-button") as HTMLButtonElement;
			vi.stubGlobal("document", doc);
			vi.stubGlobal("window", dom.window);
			vi.stubGlobal("location", dom.window.location);
			try {
				enhanceDisclosure(accordion, doc.getElementById("soil-panel") as HTMLElement);
			} finally {
				vi.unstubAllGlobals();
			}
		};
	}

	function chooseNote(doc: Document, index: number) {
		doc.querySelector<HTMLButtonElement>(".prx-review-authoring-button")?.click();
		const toggle = doc.querySelector<HTMLButtonElement>(
			".prx-review-authoring-menu .prx-review-notes-toggle",
		);
		if (toggle?.getAttribute("aria-expanded") !== "true") toggle?.click();
		doc
			.querySelectorAll<HTMLButtonElement>(".prx-review-authoring-menu .prx-review-note")
			[index]?.click();
	}

	const pageNotes = [
		{
			blockId: "link-block",
			href: "#",
			link: 1,
			text: "Link “the plan” goes to “#”, which is a placeholder address.",
		},
		{ blockId: "question", text: "Image “map.png” has no alt text and isn’t marked decorative." },
	];

	it.each(["en", "fr"] as const)(
		"lists this page's %s Reviewer notes with a count and moves focus to the block a note names",
		async (locale) => {
			const dom = await localReviewPage(locale, { before: withNotes(pageNotes) });
			const doc = dom.window.document;
			const copy = notesCopy[locale];
			const button = doc.querySelector<HTMLButtonElement>(".prx-review-authoring-button");
			const menu = doc.querySelector<HTMLElement>(".prx-review-authoring-menu");
			const toggle = menu?.querySelector<HTMLButtonElement>(".prx-review-notes-toggle");
			const list = menu?.querySelector<HTMLElement>(".prx-review-notes");
			if (!button || !menu || !toggle || !list) throw new Error("Missing Reviewer notes");
			expect(button.textContent).toBe(copy.authoring);
			expect(menu.querySelector(".prx-review-show-answers")).toBeNull();
			expect(toggle.textContent).toBe(`${copy.notes} 2`);
			expect(toggle.querySelector(".prx-review-notes-count")?.textContent).toBe("2");
			expect(
				doc.querySelector(".prx-review-header-actions > .prx-review-notes-toggle")?.textContent,
			).toBe(`${copy.notes} 2`);
			expect(toggle.getAttribute("aria-expanded")).toBe("false");
			expect(doc.getElementById(toggle.getAttribute("aria-controls") ?? "")).toBe(list);
			expect(list.hidden).toBe(true);

			button.click();
			expect(doc.activeElement).toBe(toggle);
			toggle.click();
			expect(toggle.getAttribute("aria-expanded")).toBe("true");
			expect(list.hidden).toBe(false);
			const choices = Array.from(list.querySelectorAll<HTMLButtonElement>("button"));
			expect(choices.map((choice) => choice.textContent)).toEqual(
				pageNotes.map((note) => note.text),
			);

			choices[0]?.focus();
			choices[0]?.click();
			const planLink = doc.querySelector<HTMLElement>('[data-block-id="link-block"] a[href="#"]');
			expect(doc.activeElement).toBe(planLink);
			expect(menu.hidden).toBe(true);
			expect(list.hidden).toBe(true);

			button.click();
			toggle.click();
			list.querySelectorAll<HTMLButtonElement>("button")[1]?.click();
			const question = doc.querySelector<HTMLElement>('[data-block-id="question"]');
			expect(doc.activeElement).toBe(question);
			expect(question?.getAttribute("tabindex")).toBe("-1");
			question?.blur();
			expect(question?.hasAttribute("tabindex")).toBe(false);
			dom.window.dispatchEvent(new dom.window.Event("pagehide"));
			dom.window.close();
		},
	);

	it("opens a closed accordion item and an inactive tab to reach a note's block", async () => {
		const dom = await localReviewPage("en", {
			before: withNotes([
				{ blockId: "soil", text: "Image “soil.png” has no alt text and isn’t marked decorative." },
				{
					blockId: "tab-text",
					text: "Image “tab.png” has no alt text and isn’t marked decorative.",
				},
			]),
		});
		const doc = dom.window.document;
		const accordion = doc.getElementById("soil-button");
		expect(accordion?.getAttribute("aria-expanded")).toBe("false");
		chooseNote(doc, 0);
		expect(accordion?.getAttribute("aria-expanded")).toBe("true");
		expect(doc.activeElement).toBe(doc.querySelector('[data-block-id="soil"]'));
		chooseNote(doc, 1);
		expect(doc.getElementById("tab-panel-b")?.hidden).toBe(false);
		expect(doc.activeElement).toBe(doc.querySelector('[data-block-id="tab-text"]'));
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("removes the temporary tabindex when focus doesn't land on a note's block", async () => {
		const dom = await localReviewPage("en", {
			before: withNotes([{ blockId: "question", text: "Link “x” has no destination." }]),
		});
		const doc = dom.window.document;
		const question = doc.querySelector<HTMLElement>('[data-block-id="question"]');
		if (!question) throw new Error("Missing block");
		question.focus = () => {};
		chooseNote(doc, 0);
		expect(question.hasAttribute("tabindex")).toBe(false);
		expect(
			doc.querySelector(".prx-review-authoring-menu .prx-review-notes-status")?.textContent,
		).toBe("That spot is hidden on the page right now.");
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it("focuses the very link a note names when its block or the resources page has several with the same address", async () => {
		const dom = await localReviewPage("en", {
			before: withNotes([
				{
					blockId: "two-links",
					href: "#",
					link: 1,
					text: "Link “the worksheet” goes to “#”, which is a placeholder address.",
				},
				{
					href: "https://example.com/a",
					link: 1,
					text: "Link “Policy” goes to “https://example.com/a”, which is a placeholder address.",
				},
				{
					blockId: "two-links",
					href: "#moved",
					link: 0,
					text: "Link “the plan” goes to “#moved”, which isn’t on this page.",
				},
			]),
		});
		const doc = dom.window.document;
		chooseNote(doc, 0);
		expect(doc.activeElement?.textContent).toBe("the worksheet");
		chooseNote(doc, 1);
		expect(doc.activeElement?.textContent).toBe("Policy");
		chooseNote(doc, 2);
		expect(doc.activeElement).toBe(doc.querySelector('[data-block-id="two-links"]'));
		dom.window.dispatchEvent(new dom.window.Event("pagehide"));
		dom.window.close();
	});

	it.each([
		["en", "That spot is hidden on the page right now."],
		["fr", "Cet endroit est masqué sur la page pour l’instant."],
	] as const)(
		"keeps %s focus on a note whose spot is hidden and says so",
		async (locale, message) => {
			const dom = await localReviewPage(locale, {
				before: withNotes([{ blockId: "lyon", text: "Link “x” has no destination." }]),
			});
			const doc = dom.window.document;
			const menu = doc.querySelector<HTMLElement>(".prx-review-authoring-menu");
			doc.querySelector<HTMLButtonElement>(".prx-review-authoring-button")?.click();
			menu?.querySelector<HTMLButtonElement>(".prx-review-notes-toggle")?.click();
			const note = menu?.querySelector<HTMLButtonElement>(".prx-review-note");
			note?.focus();
			note?.click();
			expect(doc.activeElement).toBe(note);
			expect(menu?.hidden).toBe(false);
			expect(menu?.querySelector<HTMLElement>(".prx-review-notes")?.hidden).toBe(false);
			const notice = menu?.querySelector(".prx-review-notes-status");
			expect(notice?.getAttribute("role")).toBe("status");
			expect(notice?.textContent).toBe(message);
			expect(doc.querySelector('[data-block-id="lyon"]')?.hasAttribute("tabindex")).toBe(false);
			menu?.querySelector<HTMLButtonElement>(".prx-review-notes-toggle")?.click();
			expect(notice?.textContent).toBe("");
			dom.window.dispatchEvent(new dom.window.Event("pagehide"));
			dom.window.close();
		},
	);

	it.each(["en", "fr"] as const)(
		"shows %s Reviewer notes without a count on a page with no notes",
		async (locale) => {
			const dom = await localReviewPage(locale, { before: withNotes([]) });
			const doc = dom.window.document;
			const toggle = doc.querySelector<HTMLButtonElement>(
				".prx-review-authoring-menu .prx-review-notes-toggle",
			);
			if (!toggle) throw new Error("Missing Reviewer notes");
			expect(toggle.textContent).toBe(notesCopy[locale].notes);
			expect(toggle.querySelector(".prx-review-notes-count")).toBeNull();
			toggle.click();
			expect(
				Array.from(
					doc.querySelectorAll(".prx-review-authoring-menu .prx-review-notes li"),
					(item) => item.textContent,
				),
			).toEqual([notesCopy[locale].none]);
			dom.window.dispatchEvent(new dom.window.Event("pagehide"));
			dom.window.close();
		},
	);

	it("counts only the current slide's Reviewer notes on Guided slides review pages", async () => {
		const dom = new JSDOM(
			`<!doctype html><html><head>
			<script data-praxity-review-comments="true" data-review-page-id="module"></script>
			<script type="application/json" data-praxity-reviewer-notes>${JSON.stringify([
				{
					blockId: "one-image",
					slide: "one",
					text: "Image “a.png” has no alt text and isn’t marked decorative.",
				},
				{ blockId: "two-link", slide: "two", text: "Link “x” has no destination." },
				{
					blockId: "two-image",
					slide: "two",
					text: "Image “b.png” has no alt text and isn’t marked decorative.",
				},
				{
					blockId: "two-image",
					text: "Image “c.png” has no alt text and isn’t marked decorative.",
				},
			])}</script>
			</head><body><div class="praxity-deck" data-ready="true"><div class="deck-workspace"><main><article data-deck-slide="one"><div data-block-id="one-image"></div></article><article data-deck-slide="two" hidden><div data-block-id="two-link"></div><div data-block-id="two-image"></div></article></main></div><nav id="deck-controls"><div class="deck-utilities"><details id="deck-more" open><summary>More</summary><div class="deck-utility-items"></div></details></div></nav></div></body></html>`,
			{ url: "https://reviews.example/s/abcdefghijklmnop/module.html", runScripts: "outside-only" },
		);
		reviewPageLayout(dom);
		dom.window.fetch = vi.fn(async () => new Response("[]")) as typeof dom.window.fetch;
		dom.window.eval(await readFile(scriptPath, "utf-8"));
		const doc = dom.window.document;
		const toggle = doc.querySelector<HTMLButtonElement>(
			".deck-utility-items > .prx-review-notes-toggle",
		);
		if (!toggle) throw new Error("Missing Reviewer notes");
		const shown = () =>
			Array.from(
				doc.querySelectorAll(".deck-utility-items .prx-review-note"),
				(item) => item.textContent,
			);
		expect(doc.querySelector(".prx-review-authoring")).toBeNull();
		expect(toggle.textContent).toBe("Reviewer notes 1");
		toggle.click();
		const first = doc.querySelector<HTMLButtonElement>(".deck-utility-items .prx-review-note");
		first?.focus();
		navigateReviewPage(dom, "one");
		expect(doc.activeElement).toBe(first);
		expect(shown()).toEqual(["Image “a.png” has no alt text and isn’t marked decorative."]);
		doc.querySelector("[data-deck-slide='one']")?.setAttribute("hidden", "");
		doc.querySelector("[data-deck-slide='two']")?.removeAttribute("hidden");
		navigateReviewPage(dom, "two");
		expect(toggle.textContent).toBe("Reviewer notes 2");
		expect(shown()).toEqual([
			"Link “x” has no destination.",
			"Image “b.png” has no alt text and isn’t marked decorative.",
		]);
		expect(doc.activeElement).toBe(toggle);
		dom.window.close();
	});
});

describe("legacy review requests", () => {
	const locales = [
		{
			locale: "en",
			loadError: "Comments could not be loaded.",
			postError: "Comment could not be posted.",
			empty: "No comments on this page yet.",
		},
		{
			locale: "fr",
			loadError: "Impossible de charger les commentaires.",
			postError: "Impossible de publier le commentaire.",
			empty: "Aucun commentaire pour cette page.",
		},
	];
	const failures = ["http", "json", "network"] as const;
	const doms: JSDOM[] = [];

	afterEach(() => {
		for (const dom of doms.splice(0)) dom.window.close();
	});

	async function openReview(
		fetchMock: typeof fetch,
		locale = "en",
		pathname = "/s/abcdefghijklmnop/nested/page.html",
	) {
		const dom = new JSDOM(
			`<!doctype html><html><head><script data-praxity-review-comments="true"
			data-review-page-id="lesson/page & one" data-review-locale="${locale}"></script>
			</head><body><main>Course</main></body></html>`,
			{ url: `https://reviews.example${pathname}`, runScripts: "outside-only" },
		);
		doms.push(dom);
		reviewPageLayout(dom);
		dom.window.fetch = fetchMock;
		dom.window.eval(await readFile(scriptPath, "utf-8"));
		await vi.waitFor(() =>
			expect(dom.window.document.querySelector(".prx-review-form")).not.toBeNull(),
		);
		return dom;
	}

	it.each(locales.flatMap((locale) => failures.map((failure) => ({ ...locale, failure }))))(
		"keeps $locale load and post errors for $failure failures",
		async ({ locale, loadError, postError, empty, failure }) => {
			const failedResponse = () =>
				failure === "network"
					? Promise.reject(new Error("offline"))
					: Promise.resolve(
							new Response(failure === "json" ? "invalid json" : "[]", {
								status: failure === "http" ? 500 : 200,
							}),
						);
			const fetchMock = vi
				.fn()
				.mockImplementationOnce(failedResponse)
				.mockResolvedValueOnce(new Response("[]"))
				.mockImplementationOnce(failedResponse);
			const dom = await openReview(fetchMock, locale);
			const doc = dom.window.document;
			await vi.waitFor(() =>
				expect(doc.querySelector(".prx-review-status")?.textContent).toBe(loadError),
			);
			expect(fetchMock.mock.calls[0]).toEqual([
				"https://reviews.example/s/abcdefghijklmnop/comments?page=lesson%2Fpage+%26+one",
			]);
			navigateReviewPage(dom, "next/page");
			const submit = doc.querySelector<HTMLButtonElement>(".prx-review-submit");
			await vi.waitFor(() => expect(submit?.disabled).toBe(false));
			expect(doc.querySelector(".prx-review-status")?.textContent).toBe(empty);
			expect(fetchMock.mock.calls[1]).toEqual([
				"https://reviews.example/s/abcdefghijklmnop/comments?page=next%2Fpage",
			]);
			const name = doc.querySelector<HTMLInputElement>("#prx-review-name");
			const text = doc.querySelector<HTMLTextAreaElement>("#prx-review-text");
			if (!name || !text) throw new Error("Expected comment inputs");
			name.value = "  Reviewer  ";
			text.value = "  Keep this draft  ";
			doc
				.querySelector("form")
				?.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
			await vi.waitFor(() =>
				expect(doc.querySelector(".prx-review-error")?.textContent).toBe(postError),
			);
			expect(doc.querySelector<HTMLElement>(".prx-review-error")?.hidden).toBe(false);
			expect(text.value).toBe("  Keep this draft  ");
			expect(submit?.disabled).toBe(false);
			expect(fetchMock.mock.calls[2]).toEqual([
				"https://reviews.example/s/abcdefghijklmnop/comments",
				{
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: '{"page":"next/page","name":"Reviewer","text":"Keep this draft"}',
				},
			]);
		},
	);

	it.each([
		{ pathname: "/page.html", url: "https://reviews.example/comments?page=lesson%2Fpage+%26+one" },
		{ pathname: "/s/", url: "https://reviews.example/comments?page=lesson%2Fpage+%26+one" },
		{
			pathname: "/s/review%20slug/page.html",
			url: "https://reviews.example/s/review%2520slug/comments?page=lesson%2Fpage+%26+one",
		},
	])(
		"preserves the request URL and empty list fallback at $pathname",
		async ({ pathname, url }) => {
			const fetchMock = vi.fn().mockResolvedValue(new Response('{"comments":[]}'));
			const dom = await openReview(fetchMock, "en", pathname);
			await vi.waitFor(() =>
				expect(dom.window.document.querySelector(".prx-review-status")?.textContent).toBe(
					"No comments on this page yet.",
				),
			);
			expect(fetchMock.mock.calls).toEqual([[url]]);
			expect(dom.window.document.querySelectorAll(".prx-review-comment")).toHaveLength(0);
		},
	);
});
