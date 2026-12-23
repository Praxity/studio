import { expect, it } from "vitest";
import {
	bodyHashes,
	normalizeRendererAssets,
	recordBaseline,
} from "../scripts/update-page-compiler-baseline.mts";
import type { CourseExportInput } from "../src/build.ts";

function fixture(id: string, deck: boolean): CourseExportInput {
	return {
		id,
		title: id,
		sourceLocale: "en",
		...(deck ? { moduleDeck: {} } : {}),
		content: [
			{
				id: `page-${id}`,
				title: "Tiny page",
				lessonId: "module",
				lessonTitle: "Tiny module",
				isFirstPageOfLesson: true,
				blocks: [
					{
						id: `${id}-image`,
						type: "image",
						data: { src: "images/tiny.png", alt: "Tiny fixture" },
					},
				],
			},
		],
	};
}

it("records every P2 baseline hash from full build output", async () => {
	expect(await recordBaseline([fixture("deck", true), fixture("pages", false)])).toEqual({
		deck: {
			bodies: {
				"page-deck": "cf01d3dea4db3beb199f3f7548d1842b0d081a48478d0d85f09335f41365e47a",
			},
			documents: {
				"index.html": "2ce74ff5b722f57711ea82d0cd6c565e102cf49e8cd98ea87adea69c0b8424df",
				"page-1.html": "faf9c9f356a04e34b537f5356921b8190a0f35fbde38be76654f75052f8d385b",
				"tiny-page.html": "b8f5fa761864fcc08bfb1f10135e391f1cd646aa25c2d0197fd0315cf7ad99fb",
			},
		},
		pages: {
			bodies: {
				"page-pages": "d539a02c7d7814066bacad2add9f05ce9ab21bf1ef356df9cd0400c5d0385265",
			},
			documents: {
				"index.html": "20f13e71ff6bcab5b7a46e1ec4652b5b88a3c809d11c7e791e1f24092665be4e",
				"page-1.html": "faf9c9f356a04e34b537f5356921b8190a0f35fbde38be76654f75052f8d385b",
				"tiny-page.html": "54ba49e7c9705a459f35e887f5bae13285e6c9d21ba48316c90f0394faccedcb",
			},
		},
	});
});

it("refuses a body whose closing tag the browser would invent", () => {
	expect(() => bodyHashes('<main id="main-content"><p>Unclosed</p>', ["page"], false)).toThrow(
		"Missing body bounds: page",
	);
});

it("omits the three inert choice fact fields from recorded document hashes", async () => {
	const input = fixture("choice", false);
	input.content[0].blocks = [
		{ id: "group", type: "assessmentGroup", data: { mode: "all", memberBlockIds: ["question"] } },
		{
			id: "question",
			type: "assessment",
			data: {
				assessmentType: "choice",
				gradingMode: "none",
				dontKnow: true,
				stem: [{ id: "stem", type: "text", data: { content: "Choose an item" } }],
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
	];
	expect((await recordBaseline([input])).choice.documents["tiny-page.html"]).toBe(
		"ca876dbc05d77e74c6e954ad4fd5a0eb58fe796753156320bf9d131e50fb49f2",
	);
});

it("matches renderer-only assets without removing authored lifetime references", () => {
	const html = [
		'<script src="self-check-lifetime-ABCDEFGH.classic.js"></script>',
		'<script defer src="self-check-lifetime-IJKLMNOP.classic.js"></script>',
		'<script type="module" src="islands/island-self-check-ABCDEFGH.js"></script>',
		'<a href="self-check-lifetime-ABCDEFGH.classic.js">Source</a>',
	].join("\n");
	expect(normalizeRendererAssets(html)).toBe(
		[
			'<script type="module" src="selfCheck.js"></script>',
			'<a href="self-check-lifetime-ABCDEFGH.classic.js">Source</a>',
		].join("\n"),
	);
});
