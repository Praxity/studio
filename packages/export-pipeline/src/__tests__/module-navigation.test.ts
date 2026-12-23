import { computeAccessibleName } from "dom-accessibility-api";
import { JSDOM } from "jsdom";
import { assert, describe, expect, it, vi } from "vitest";
import { initializeCourseHost } from "../../template/src/hosts/course-host";
import { collectGlossaryTerms } from "../glossary-page";
import { type CourseConfig, generateHtmlPage } from "../html-gen";

const titles = ["Orientation", "Week 1: Safety", "Week 2: Practice", "Week 3: Review"];
const pages: CourseConfig["pages"] = titles.flatMap((lessonTitle, lesson) =>
	Array.from({ length: 2 }, (_, page) => ({
		id: `lesson-${lesson}-page-${page}`,
		lessonId: `lesson-${lesson}`,
		lessonTitle,
		lessonKicker: "Not an outline label",
		isFirstPageOfLesson: page === 0,
		title: `Page ${lesson}-${page}`,
		blocks: [
			{
				id: `term-${lesson}-${page}`,
				type: "text" as const,
				data: { content: `[Term ${lesson}]{Definition ${lesson}}` },
			},
		],
	})),
);
const config: CourseConfig = {
	id: "modules",
	title: "Manifest course",
	sourceLocale: "en",
	totalPages: pages.length,
	pages,
};

function render(index: number, overrides: Partial<CourseConfig> = {}) {
	const course = { ...config, ...overrides };
	const slugs = course.pages.map((page) => ({ pageId: page.id, slug: page.id, title: page.title }));
	return new JSDOM(
		generateHtmlPage({
			config: course,
			page: course.pages[index],
			index,
			currentSlug: slugs[index].slug,
			slugList: slugs,
			slugMap: new Map(slugs.map((entry) => [entry.pageId, entry.slug])),
			islandAssets: {
				loaderFilename: "island-loader.js",
				islandFilenames: { nav: "island-nav.js", tooltip: "island-tooltip.js" },
			},
		}),
	).window.document;
}

describe("manifest module navigation", () => {
	it("lists all modules in order and only the current module's nested pages", () => {
		const doc = render(3, { navigationStyle: "sidebar" });
		const outline = doc.querySelector("[data-native-outline]");
		assert(outline);
		expect(
			[...outline.querySelectorAll(".praxity-native-module > a")].map(
				(a) => a.childNodes[0].textContent,
			),
		).toEqual(titles);
		expect(outline.querySelectorAll(".praxity-native-module > ol")).toHaveLength(1);
		expect(
			[...outline.querySelectorAll(".praxity-native-module > ol a")].map((a) =>
				a.getAttribute("href"),
			),
		).toEqual(["lesson-1-page-0.html", "lesson-1-page-1.html"]);
		expect(outline.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(
			"lesson-1-page-1.html",
		);
		expect(outline.textContent).not.toContain("Not an outline label");
		expect(doc.querySelector(".praxity-pages-position")?.textContent).toBe("Page 2 of 2");
		const progress = doc.querySelector('[role="progressbar"]');
		expect(progress?.getAttribute("aria-valuenow")).toBe("2");
		expect(progress?.getAttribute("aria-valuemax")).toBe("2");
		expect(outline.querySelector("details")).toBeNull();
	});

	it("names the destination lesson when crossing a lesson boundary", () => {
		const end = render(3);
		const next = end.querySelector(".praxity-nav-next");
		expect(next?.querySelector(".praxity-nav-label-full")?.textContent).toBe(
			"Next: Week 2: Practice",
		);
		expect(next?.querySelector(".praxity-nav-label-compact")?.textContent).toBe("Next");
		expect(next?.hasAttribute("aria-label")).toBe(false);
		expect(next?.getAttribute("href")).toBe("lesson-2-page-0.html");
		expect(next?.querySelector(".praxity-pagination-title")?.textContent).toBe("Page 2-0");
		const start = render(4);
		const previous = start.querySelector(".praxity-nav-prev");
		expect(previous?.querySelector(".praxity-nav-label-full")?.textContent).toBe(
			"Previous: Week 1: Safety",
		);
		expect(previous?.querySelector(".praxity-nav-label-compact")?.textContent).toBe("Previous");
		expect(previous?.hasAttribute("aria-label")).toBe(false);
		expect(previous?.getAttribute("href")).toBe("lesson-1-page-1.html");
		for (const doc of [end, start])
			expect(doc.querySelector(".praxity-page-nav")?.textContent).not.toMatch(/module/i);
		expect(end.querySelector(".praxity-pages-position")?.textContent).toBe("Page 2 of 2");
		expect(render(2).querySelector(".praxity-nav-next")?.firstChild?.textContent?.trim()).toBe(
			"Next",
		);
		const frenchEnd = render(3, { sourceLocale: "fr" });
		expect(frenchEnd.querySelector(".praxity-nav-next .praxity-nav-label-full")?.textContent).toBe(
			"Suivant\u00a0: Week 2: Practice",
		);
		expect(
			render(4, { sourceLocale: "fr" }).querySelector(".praxity-nav-prev .praxity-nav-label-full")
				?.textContent,
		).toBe("Précédent\u00a0: Week 1: Safety");
		expect(frenchEnd.querySelector(".praxity-pages-position")?.textContent).toBe("Page 2 sur 2");
	});

	it.each([
		["en", "Previous Page 1-0", "Next Page 1-1", "Previous: Page 1-0", "Next: Page 1-1"],
		[
			"fr",
			"Précédent Page 1-0",
			"Suivant Page 1-1",
			"Précédent\u00a0: Page 1-0",
			"Suivant\u00a0: Page 1-1",
		],
	])("names Previous and Next by the words they show in %s", (sourceLocale, ...names) => {
		const [previous, next, shortPrevious, shortNext] = names;
		const accessibleName = (doc: Document, selector: string) => {
			const link = doc.querySelector(selector);
			assert(link);
			return computeAccessibleName(link);
		};
		expect(accessibleName(render(3, { sourceLocale }), "a.praxity-nav-prev")).toBe(previous);
		expect(accessibleName(render(2, { sourceLocale }), "a.praxity-nav-next")).toBe(next);
		const slides = { sourceLocale, navigationStyle: "slides" as const };
		for (const [index, name, direction] of [
			[3, shortPrevious, "previous"],
			[2, shortNext, "next"],
		] as const) {
			const links = render(index, slides).querySelectorAll(
				`a[data-page-direction="${direction}"]:not([tabindex="-1"])`,
			);
			expect(links.length).toBeGreaterThan(0);
			for (const link of links) expect(computeAccessibleName(link)).toBe(name);
		}
	});

	it("keeps only the page position in the slides toolbar", () => {
		const slides = render(3, { navigationStyle: "slides", navToggles: { navTopBar: true } });
		expect(slides.querySelector(".praxity-toolbar-position")?.textContent).toBe("Page 2 of 2");
	});

	it("names an untitled lesson by its first page in both directions", () => {
		const untitled = pages.map((page) =>
			page.lessonId === "lesson-1" || page.lessonId === "lesson-2"
				? { ...page, lessonTitle: undefined }
				: page,
		);
		expect(
			render(4, { pages: untitled }).querySelector(".praxity-nav-prev .praxity-nav-label-full")
				?.textContent,
		).toBe("Previous: Page 1-0");
		expect(
			render(3, { pages: untitled }).querySelector(".praxity-nav-next .praxity-nav-label-full")
				?.textContent,
		).toBe("Next: Page 2-0");
	});

	it("keeps the numbered fallback title an export supplies", () => {
		const numbered = pages.map((page) =>
			page.lessonId === "lesson-2"
				? { ...page, lessonTitle: "Lesson 3", lessonTitleIsFallback: true }
				: page,
		);
		expect(
			render(3, { pages: numbered }).querySelector(".praxity-nav-next .praxity-nav-label-full")
				?.textContent,
		).toBe("Next: Lesson 3");
	});

	it("keeps dollar signs in lesson titles literal", () => {
		const priced = pages.map((page) =>
			page.lessonId === "lesson-1"
				? { ...page, lessonTitle: "The '$' sign" }
				: page.lessonId === "lesson-2"
					? { ...page, lessonTitle: "US$&CAD" }
					: page,
		);
		const end = render(3, { pages: priced });
		expect(end.querySelector(".praxity-nav-next .praxity-nav-label-full")?.textContent).toBe(
			"Next: US$&CAD",
		);
		expect(
			render(4, { pages: priced }).querySelector(".praxity-nav-prev .praxity-nav-label-full")
				?.textContent,
		).toBe("Previous: The '$' sign");
	});

	it("keeps the Pages position when legacy slide counters are hidden", () => {
		const noCount = render(3, { navToggles: { navSlideCounter: false, navProgressStyle: "dots" } });
		expect(noCount.querySelector(".praxity-pages-position")?.textContent).toBe("Page 2 of 2");
		expect(noCount.querySelector('[role="progressbar"]')).not.toBeNull();
		const noProgress = render(3, {
			navToggles: { navSlideCounter: true, navProgressStyle: "none" },
		});
		expect(noProgress.querySelector(".praxity-pages-position")?.textContent).toBe("Page 2 of 2");
		expect(noProgress.querySelector(".praxity-native-page-position [role=progressbar]")).toBeNull();
	});

	it("keeps a single lesson flat and honours page navigation overrides", () => {
		expect(
			render(0, { pages: pages.slice(0, 2), totalPages: 2 }).querySelector(
				".praxity-native-module",
			),
		).toBeNull();
		const overridden = pages.map((page, index) =>
			index === 3 ? { ...page, data: { nav: "none" } } : page,
		);
		expect(render(3, { pages: overridden }).querySelector(".praxity-outline-fallback")).toBeNull();
	});

	it("aggregates glossary terms across modules and exposes a native new-tab link", () => {
		const terms = collectGlossaryTerms(pages);
		expect(terms.map((term) => term.term)).toEqual(["Term 0", "Term 1", "Term 2", "Term 3"]);
		const link = render(3, { glossaryTerms: terms }).querySelector('a[href="glossary.html"]');
		expect(link?.getAttribute("target")).toBe("_blank");
		expect(link?.getAttribute("rel")).toBe("noopener");
		assert(link);
		expect(computeAccessibleName(link)).toBe("Glossary , (opens in a new tab)");
		expect(link?.closest("ol")).toBeNull();
	});

	it.each(["scorm12", "scorm2004", "standalone", "xapi"] as const)(
		"never starts a %s runtime from the glossary",
		(format) => {
			const doc = render(0);
			const host = doc.getElementById("praxity-host-config");
			assert(host?.textContent);
			assert(doc.defaultView);
			host.textContent = JSON.stringify({ ...JSON.parse(host.textContent), pageRole: "glossary" });
			const deployment = doc.createElement("script");
			deployment.id = "praxity-deployment-config";
			deployment.textContent = JSON.stringify({ format });
			doc.body.append(deployment);
			const createRuntime = vi.fn();
			expect(
				initializeCourseHost(
					{ format, createRuntime },
					{
						win: doc.defaultView,
						doc,
						location: doc.defaultView.location,
						history: doc.defaultView.history,
					},
				),
			).toBe(false);
			expect(createRuntime).not.toHaveBeenCalled();
		},
	);
});
