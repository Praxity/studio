import path from "node:path";
import { flattenLogicBlocks } from "@praxity/shared-blocks/logic/flatten-blocks";
import { isStatefulBlock } from "@praxity/shared-blocks/types";
import fs from "fs-extra";
import type { CourseExportInput } from "./build.ts";
import { courseRedirects } from "./course-files.ts";
import {
	type CourseConfig,
	generateHtmlIndex,
	generateNumberedPageRedirect,
	type HtmlOutputOptions,
	publishedPageTitle,
} from "./html-gen.ts";
import { compileDocument, preparePageCompiler } from "./preview/compile-page.ts";
import { createCourseContextFromHtml } from "./preview/course-context.ts";
import type { IslandName, RuntimeMode } from "./runtime-plan.ts";
import { type SelfCheckRuntime, selfCheckPageAssets } from "./self-check.ts";

import { type WriteDistractorsRuntime, writeDistractorsPageAssets } from "./write-distractors.ts";

export async function generateHtmlPages(
	config: CourseConfig & Pick<CourseExportInput, "selfCheckContents" | "writeDistractorsContents">,
	distDir: string,
	islandAssets?: HtmlOutputOptions["islandAssets"],
	basePath?: string,
	liteStylesheetFilename?: string,
	shellFilename = "course-shell.js",
	stylesheetFilename = "styles.css",
	deckStylesheets?: { full: string; lite: string },
	resumeFilename = "course-resume.js",
	selfCheckRuntime?: SelfCheckRuntime,
	retrievalSheetStylesheetFilename?: string,
	writeDistractorsRuntime?: WriteDistractorsRuntime,
	highlightStylesheetFilename?: string,
) {
	await fs.ensureDir(distDir);
	const htmlOutput = {
		islandAssets: islandAssets ?? { loaderFilename: "", islandFilenames: {} },
		basePath,
		liteStylesheetFilename,
		shellFilename,
		stylesheetFilename,
		deckStylesheets,
		retrievalSheetStylesheetFilename,
		highlightStylesheetFilename,
		resumeFilename,
	};
	const context = await createCourseContextFromHtml(
		config,
		htmlOutput,
		selfCheckRuntime,
		writeDistractorsRuntime,
	);
	const prepared = preparePageCompiler(context);
	const { slugMap, slugList, firstSlug, pageRuntimePlans, deckPages } = prepared;
	const usedStylesheets = new Set<string>();
	const courseIslands = new Set<IslandName>();
	let runtimeMode: RuntimeMode = "static";
	for (const plan of pageRuntimePlans.values()) {
		if (plan.mode === "islands") runtimeMode = "islands";
		for (const island of plan.islands) courseIslands.add(island);
	}
	await fs.writeFile(
		path.join(distDir, "index.html"),
		generateHtmlIndex(firstSlug, basePath, Object.fromEntries(slugMap), shellFilename),
	);
	for (const document of context.documents) {
		const compiled = compileDocument(context, document.slug);
		for (const name of compiled.stylesheetsUsed) usedStylesheets.add(name);
		await fs.writeFile(path.join(distDir, `${document.slug}.html`), compiled.html);
	}
	for (const redirect of courseRedirects(config.pages, slugMap, deckPages)) {
		const html = generateNumberedPageRedirect(redirect.to, basePath, shellFilename);
		await fs.writeFile(
			path.join(distDir, `${redirect.slug}.html`),
			redirect.pageId === undefined
				? html
				: html.replaceAll(
						`${redirect.to}.html`,
						`${redirect.to}.html#${encodeURIComponent(redirect.pageId)}`,
					),
		);
	}
	return {
		runtimeMode,
		islands: [...courseIslands].sort(),
		stylesheetsUsed: [...usedStylesheets],
		publishedPages: prepared.config.pages,
		choiceFacts: prepared.choiceFacts,
		pages: config.pages.map((page, index) => {
			const runtime = pageRuntimePlans.get(page.id);
			if (!runtime) throw new Error(`Missing page runtime plan: ${page.id}`);
			return {
				...(selfCheckPageAssets(context.selfCheckRuntime, page.blocks).length
					? { selfCheckAssets: selfCheckPageAssets(context.selfCheckRuntime, page.blocks) }
					: {}),
				...(writeDistractorsPageAssets(context.writeDistractorsRuntime, page.blocks).length
					? {
							writeDistractorsAssets: writeDistractorsPageAssets(
								context.writeDistractorsRuntime,
								page.blocks,
							),
						}
					: {}),
				id: page.id,
				title: publishedPageTitle(page),
				...(page.lessonId ? { lessonId: page.lessonId } : {}),
				slug: slugList[index].slug,
				runtime,
				statefulBlockIds: flattenLogicBlocks(page.blocks)
					.filter(isStatefulBlock)
					.map((block) => block.id),
			};
		}),
	};
}
