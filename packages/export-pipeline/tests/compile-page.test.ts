import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLesson } from "@praxity/grammar";
import { describe, expect, it } from "vitest";
import { normalizeRendererAssets } from "../scripts/update-page-compiler-baseline.mts";
import { generateHtmlPages } from "../src/html-pages.ts";
import { compileDocument, compilePage } from "../src/preview/compile-page.ts";
import { createCourseContext } from "../src/preview/course-context.ts";
import { stripChoiceStateFacts } from "./fixtures/choice-facts";
import { compilerFixture, compilerIslandAssets } from "./fixtures/page-compiler.ts";
import baseline from "./fixtures/page-compiler-baseline.json";

const hash = (html: string) =>
	createHash("sha256")
		.update(normalizeRendererAssets(stripChoiceStateFacts(html)))
		.digest("hex");
async function fixture(name: "leadership" | "toolkit" | "comprehensive") {
	const input = {
		...(await compilerFixture(name)),
		htmlOutput: { islandAssets: compilerIslandAssets },
	};
	return { input, context: await createCourseContext(input) };
}

describe("P2 page compiler", () => {
	it.each(["leadership", "toolkit", "comprehensive"] as const)(
		"preserves every %s body byte",
		async (name) => {
			const { context } = await fixture(name);
			for (const page of context.pages) {
				const compiled = compilePage(context, page.id);
				const html = compiled.order.map((id) => compiled.fragments.get(id)?.html).join("\n");
				expect(hash(html), page.id).toBe(
					baseline[name].bodies[page.id as keyof (typeof baseline)[typeof name]["bodies"]],
				);
				expect(compiled.html).toBe(html);
			}
		},
	);
	it.each(["leadership", "toolkit", "comprehensive"] as const)(
		"preserves every %s document byte and published page",
		async (name) => {
			const { context } = await fixture(name);
			for (const doc of context.documents) {
				const compiled = compileDocument(context, doc.slug);
				expect(hash(compiled.html), doc.slug).toBe(
					baseline[name].documents[
						`${doc.slug}.html` as keyof (typeof baseline)[typeof name]["documents"]
					],
				);
			}
			const dir = await mkdtemp(join(tmpdir(), "p2-equivalence-"));
			try {
				await generateHtmlPages(
					{
						...context.normalizedCourse,
						brandLogo: context.desktopBrandLogo,
						pages: [...context.pages],
						totalPages: context.pages.length,
					},
					dir,
					compilerIslandAssets,
				);
				for (const doc of context.documents) {
					const published = await readFile(join(dir, `${doc.slug}.html`), "utf8");
					expect(compileDocument(context, doc.slug).html).toBe(published);
					for (const pageId of doc.pageIds) {
						const page = compilePage(context, pageId);
						expect(published, `${name}/${pageId}`).toContain(page.html);
					}
				}
			} finally {
				await rm(dir, { recursive: true, force: true });
			}
		},
	);

	it.each(["Glossary", "Resources", "Index", "Summary"])(
		"exports content titled %s alongside every utility document",
		async (title) => {
			const context = await createCourseContext({
				id: "collision",
				title: "Review",
				sourceLocale: "en",
				content: [
					{
						id: "p",
						title,
						blocks: [{ id: "node", type: "text", data: { content: "[cat]{A feline}" } }],
					},
				],
				resourceEntries: [
					{
						title: "Guide",
						description: "Guide",
						url: "https://example.com/guide.pdf",
						resourceType: "file",
					},
				],
				htmlOutput: { islandAssets: compilerIslandAssets },
			});
			const page = context.pages[0];
			const dir = await mkdtemp(join(tmpdir(), "p2-collision-"));
			try {
				await generateHtmlPages(
					{
						...context.normalizedCourse,
						brandLogo: context.desktopBrandLogo,
						pages: [...context.pages],
						totalPages: 1,
					},
					dir,
					compilerIslandAssets,
				);
				expect(page.documentSlug).not.toBe("glossary");
				expect(page.documentSlug).not.toBe("resources");
				expect(page.documentSlug).not.toBe("index");
				expect(context.documents.map((doc) => doc.kind)).toEqual(["page", "glossary", "resources"]);
				expect(await readFile(join(dir, `${page.documentSlug}.html`), "utf8")).toContain(
					compilePage(context, "p").html,
				);
				expect(await readFile(join(dir, "glossary.html"), "utf8")).toContain(
					'class="praxity-glossary-page"',
				);
				expect(await readFile(join(dir, "resources.html"), "utf8")).toContain("Guide");
			} finally {
				await rm(dir, { recursive: true, force: true });
			}
		},
	);

	it.each([
		["text", "Hello {{name}}."],
		["nested note", "::: note\nHello {{name}}.\n:::"],
		["table", "| Name | Value |\n| --- | --- |\n| User | {{name}} |"],
		[
			"display field",
			"::: table\n| Name | Value |\n| --- | --- |\n| User | Reader |\ncaption: Hello {{name}}\n:::",
		],
	])("renders a parsed %s variable mention defined on another page", async (_kind, source) => {
		let id = 0;
		const parsed = readLesson(`# Reader\n\n${source}\n`, { ids: () => `reader-${id++}` });
		expect(parsed.hasErrors, JSON.stringify(parsed.errors)).toBe(false);
		const reader = { ...parsed.pages[0], id: "reader" };
		const context = await createCourseContext({
			id: "review",
			title: "Review",
			sourceLocale: "en",
			content: [
				{
					id: "definition",
					title: "Definition",
					blocks: [
						{
							id: "var",
							type: "variable",
							data: { variableName: "name", dataType: "text", defaultValue: "Alice" },
						},
					],
				},
				reader,
			],
		});
		expect(compilePage(context, "reader").html).toContain('data-fallback="Alice">Alice');
	});

	it.each([
		["en", "Error at line 3"],
		["fr-CA", "Erreur à la ligne 3"],
	])(
		"T5 renders an unresolved node with a compiler-owned message and source line in %s",
		async (locale, label) => {
			const parsed = readLesson("# Broken\n\n::: unknown <script>bad</script>\nBody\n:::\n", {
				ids: (() => {
					let id = 0;
					return () => `invalid-${id++}`;
				})(),
				formatMessage: () => "Unknown block <script>unsafe</script>",
			});
			const error = parsed.errors.find((error) => error.level === "error" && error.blockId);
			if (!error || error.line === undefined)
				throw new Error("Missing unresolved fixture diagnostic");
			const context = await createCourseContext({
				id: "invalid",
				title: "Invalid",
				sourceLocale: locale,
				content: parsed.pages,
				unresolvedNodes: new Map([[error.blockId, { code: "invalid-source", line: error.line }]]),
			});
			const page = context.pages.find((page) =>
				page.blocks.some((block) => block.id === error.blockId),
			);
			if (!page) throw new Error("Missing unresolved renderer node");
			const fragment = compilePage(context, page.id).fragments.get(error.blockId);
			if (!fragment) throw new Error("Missing unresolved fragment");
			expect(fragment.html).toContain("data-preview-error");
			expect(fragment.html).toContain('data-source-line="3"');
			expect(fragment.html).toContain(label);
			expect(fragment.html).toContain(
				locale === "en"
					? "This block contains invalid source."
					: "Ce bloc contient une source invalide.",
			);
			expect(fragment.html).not.toContain("unsafe");
			expect(fragment.html).not.toContain("<script>");
		},
	);

	it("renders answer keys only in review mode", async () => {
		const input = (reviewMode: boolean): Parameters<typeof createCourseContext>[0] => ({
			id: "review",
			title: "Review",
			sourceLocale: "en",
			reviewMode,
			htmlOutput: { islandAssets: compilerIslandAssets },
			content: [
				{
					id: "page",
					title: "Page",
					blocks: [
						{
							id: "q",
							type: "assessment",
							data: {
								assessmentType: "choice",
								response: {
									type: "choice",
									selectionMode: "single",
									options: [
										{ id: "yes", label: "Yes", isCorrect: true },
										{ id: "no", label: "No" },
									],
								},
							},
						},
					],
				},
			],
		});
		const context = await createCourseContext(input(true));
		expect(compilePage(context, "page").html).toContain("data-praxity-answer-key");
		const published = await createCourseContext(input(false));
		expect(compilePage(published, "page").html).not.toContain("data-praxity-answer-key");
	});

	it("refuses a page requiring an unavailable enhancer", async () => {
		await expect(
			createCourseContext({
				id: "static",
				title: "Static",
				sourceLocale: "en",
				content: [
					{
						id: "page",
						title: "Page",
						data: { nav: "none", navKeyboardArrows: false },
						blocks: [
							{
								id: "node",
								type: "button",
								data: { action: "goToPage", targetPageId: "another-page", text: "Next" },
							},
						],
					},
				],
				htmlOutput: { islandAssets: { loaderFilename: "loader.js", islandFilenames: {} } },
			}),
		).rejects.toThrow(/nav/);
	});

	it("refuses unknown pages, documents and missing island assets", async () => {
		const { context, input } = await fixture("leadership");
		expect(() => compilePage(context, "missing")).toThrow(/Unknown/);
		expect(() => compileDocument(context, "missing")).toThrow(/Unknown/);
		await expect(createCourseContext({ ...input, htmlOutput: {} })).rejects.toThrow(/asset/);
	});
});
