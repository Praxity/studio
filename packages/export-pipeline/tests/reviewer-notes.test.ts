import { readLesson } from "@praxity/grammar";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { expect, it } from "vitest";
import { deployReviewOnly } from "../src/review-only";
import { pageReviewerNotes, renderReviewerNotes } from "../src/reviewer-notes";

const pages = {
	ids: new Set(["page-1", "page-2"]),
	files: new Set(["index.html", "welcome.html", "next-steps.html"]),
};

function lesson(body: string) {
	const read = readLesson(`# Practice\n\n${body}`);
	expect(read.diagnostics).toEqual([]);
	const [page] = read.pages;
	if (!page) throw new Error("Expected a page");
	const named = (name: string) => {
		const block = page.blocks.find((candidate) => candidate.name === name);
		if (!block) throw new Error(`Expected block ${name}`);
		return block.id;
	};
	return { blocks: page.blocks, named };
}

const block = (id: string, type: string, data: Record<string, unknown>, extra = {}) =>
	({ id, type, data, ...extra }) as PraxityBlock;

it("names each placeholder, empty or missing-page link and leaves working links alone", () => {
	const { blocks } = lesson(
		[
			"See [the guide](https://example.com/guide), [the plan](#), [the draft](notes-TODO.html) and [Lesson 9](lesson-9.html).",
			"",
			"Also [the welcome](welcome.html), [next steps](./next-steps.html#top), [WAI](https://www.w3.org/WAI/) and [mail](mailto:team@praxity.io).",
			"",
			"::: button [Start](TODO)",
			":::",
		].join("\n"),
	);
	expect(pageReviewerNotes(blocks, pages, "en").map((note) => note.text)).toEqual([
		"Link “the guide” goes to “https://example.com/guide”, which looks like a placeholder.",
		"Link “the plan” goes to “#”, which looks like a placeholder.",
		"Link “the draft” goes to “notes-TODO.html”, which looks like a placeholder.",
		"Link “Lesson 9” goes to “lesson-9.html”, a page this course doesn’t have.",
		"Link “Start” goes to “TODO”, which looks like a placeholder.",
	]);
	expect(pageReviewerNotes(blocks, pages, "fr-CA").map((note) => note.text)[3]).toBe(
		"Le lien « Lesson 9 » mène à « lesson-9.html », une page que ce cours n’a pas.",
	);
});

it("names buttons with no destination or a page the course doesn't have", () => {
	const notes = pageReviewerNotes(
		[
			block("empty", "button", { text: "Continue", href: "", action: "link" }),
			block("gone", "button", { text: "Review", action: "goToPage", targetPageId: "page-9" }),
			block("here", "button", { text: "Back", action: "goToPage", targetPageId: "page-2" }),
		],
		pages,
		"en",
	);
	expect(notes).toEqual([
		{ blockId: "empty", text: "Link “Continue” has no destination." },
		{ blockId: "gone", text: "Link “Review” goes to “page-9”, a page this course doesn’t have." },
	]);
});

it("names images and comparison images with no alt text that aren't decorative", () => {
	const notes = pageReviewerNotes(
		[
			block("plain", "image", { src: "assets/team%20photo.png" }),
			block("described", "image", { src: "assets/chart.png", altText: "Sales rose in May" }),
			block("decorative", "image", { src: "assets/swirl.png", decorative: true }),
			block("marked", "image", { src: "assets/border.png" }, { a11y: { decorative: true } }),
			block("compare", "comparison", {
				beforeImage: { src: "before.jpg", altText: "Cluttered desk" },
				afterImage: { src: "after.jpg", altText: "  " },
				images: [{ src: "data:image/png;base64,AAAA" }],
			}),
		],
		pages,
		"en",
	);
	expect(notes).toEqual([
		{
			blockId: "plain",
			text: "Image “team photo.png” has no alt text and isn’t marked decorative.",
		},
		{ blockId: "compare", text: "Image “after.jpg” has no alt text and isn’t marked decorative." },
		{ blockId: "compare", text: "An image has no alt text and isn’t marked decorative." },
	]);
	expect(pageReviewerNotes([block("plain", "image", { src: "a.png" })], pages, "fr")[0]?.text).toBe(
		"L’image « a.png » n’a pas de texte de remplacement et n’est pas marquée comme décorative.",
	);
});

it("names the choice that reveals content shown only after it", () => {
	const { blocks, named } = lesson(
		[
			"::: choice Which city is on the Rhône? {name=city}",
			"(x) Lyon",
			"( ) Paris",
			":::",
			"",
			"::: note Lyon facts {hide name=lyon}",
			"Lyon is where the Rhône meets the Saône.",
			":::",
			"",
			'::: note Try again {name=retry visible="attempts >= 2"}',
			"Read the map once more.",
			":::",
			"",
			"::: rule",
			'if: block:city.selectedOption is "Lyon"',
			"then: show @lyon",
			":::",
		].join("\n"),
	);
	expect(pageReviewerNotes(blocks, pages, "en")).toEqual([
		{
			blockId: named("lyon"),
			text: "“Lyon facts” appears only after a choice in “Which city is on the Rhône?” (selectedOption is Lyon).",
			revealedBy: named("city"),
		},
		{ blockId: named("retry"), text: "“Try again” appears only when attempts >= 2." },
	]);
	expect(pageReviewerNotes(blocks, pages, "fr")[0]?.text).toBe(
		"« Lyon facts » n’apparaît qu’après un choix dans « Which city is on the Rhône? » (selectedOption est Lyon).",
	);
});

it("has no notes for a clean page", () => {
	const { blocks } = lesson(
		[
			"Read [the welcome](welcome.html) first.",
			"",
			"![A team at a whiteboard](team.png)",
			"",
			"::: choice Ready?",
			"(x) Yes",
			"( ) No",
			":::",
		].join("\n"),
	);
	expect(pageReviewerNotes(blocks, pages, "en")).toEqual([]);
});

it("keeps rendered notes only when deployed for review", () => {
	const html = `<head>${renderReviewerNotes([{ blockId: "b1", text: "Link “x” </script> has no destination." }])}</head>`;
	expect(deployReviewOnly(html, false)).toBe("<head></head>");
	const kept = deployReviewOnly(html, true);
	expect(kept).not.toContain("praxity-reviewer-notes-->");
	const json = /<script type="application\/json" data-praxity-reviewer-notes>(.*)<\/script>/.exec(
		kept,
	)?.[1];
	expect(json).not.toContain("</script>");
	expect(JSON.parse(json ?? "")).toEqual([
		{ blockId: "b1", text: "Link “x” </script> has no destination." },
	]);
});
