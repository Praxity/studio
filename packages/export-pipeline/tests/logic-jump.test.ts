// @vitest-environment jsdom
import { readLesson } from "@praxity/grammar";
import { navigatePage } from "@praxity/shared-blocks/viewer/navigate-page";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import { afterEach, expect, it, vi } from "vitest";
import { initDomLogicRuntime } from "../../shared-blocks/src/logic/dom-logic-runtime";
import { compileDocument } from "../src/preview/compile-page.ts";
import { createCourseContext } from "../src/preview/course-context.ts";
import { compilerIslandAssets } from "./fixtures/page-compiler.ts";

afterEach(() => {
	delete window.__praxityNavigatePageHref;
});

async function published(target: string) {
	const lessons = [
		`---\nvariables:\n  score: 1\n---\n# Start\n\n::: note Here {name=here}\nText.\n:::\n\n::: rule\nif: score is 1\nthen: jump @${target}\n:::\n\n# Middle\n\nText.\n\n# Help\n\n::: note Read this {name=help}\nText.\n:::\n`,
		"# Second lesson\n\n## More help {name=more}\n\nText.\n",
	].map((source) => readLesson(source));
	expect(lessons.flatMap((lesson) => lesson.diagnostics)).toEqual([]);
	const context = await createCourseContext({
		id: "jump",
		title: "Jump",
		sourceLocale: "en",
		htmlOutput: { islandAssets: compilerIslandAssets },
		content: lessons.flatMap((lesson, index) =>
			splitBlocksIntoPages(lesson.blocks, `Lesson ${index + 1}`),
		),
	});
	const slugs = context.documents.map((page) => page.slug);
	const { html } = compileDocument(context, slugs[0]);
	const config = JSON.parse(
		new DOMParser().parseFromString(html, "text/html").getElementById("praxity-config")
			?.textContent ?? "{}",
	);
	return { config, slugs };
}

async function next(target: string) {
	const { config, slugs } = await published(target);
	const visited = vi.fn((_href: string) => true);
	window.__praxityNavigatePageHref = visited;
	const runtime = initDomLogicRuntime({
		courseId: "jump",
		pageId: Object.keys(config.pageIdMap)[0],
		...config,
	});
	navigatePage({ targetSlug: slugs[1], direction: "forward", currentSlug: slugs[0] });
	runtime?.destroy();
	return slugs.findIndex((slug) => visited.mock.calls[0][0].includes(`/${slug}.html`));
}

it.each([
	["a block on a later page", "help", 2],
	["a heading in another lesson", "more", 3],
	["a block on the same page", "here", 1],
	["an unknown name", "nowhere", 1],
])("opens the right page for a jump to %s", async (_label, target, page) => {
	expect(await next(target)).toBe(page);
});
