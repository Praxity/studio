import { createHash } from "node:crypto";
import { readLesson } from "@praxity/grammar";
import { expect, it } from "vitest";
import * as head from "../src/html-gen";
import { stripChoiceStateFacts } from "./fixtures/choice-facts";
import { compilerIslandAssets } from "./fixtures/page-compiler";

it("records exact per-document additions against main", () => {
	let id = 0;
	const read = readLesson(
		"# Practice\n::: choice Pick [one]{Definition} @source{Note}\n(x) Yes\n( ) No\n:::\n",
		{ ids: () => `byte-${++id}` },
	);
	const second = structuredClone(read.pages[0]);
	second.id = "second";
	second.title = "Second";
	second.blocks = second.blocks.map((block) => ({ ...block, id: `second-${block.id}` }));
	const config: head.CourseConfig = {
		id: "course",
		title: "Practice",
		sourceLocale: "en",
		totalPages: 2,
		pages: [read.pages[0], second],
		glossaryTerms: [
			{ term: "Word", definition: "Definition", lessonTitle: "Practice", lessonSlug: "practice" },
		],
		resourceEntries: [
			{
				title: "Read",
				description: "Reference",
				url: "https://example.org",
				resourceType: "link",
				lessonTitle: "Practice",
				lessonSlug: "practice",
			},
		],
	};
	const expected = [
		["practice", 26722, 2022, "da33b7dd5b763e9b23ce3cc847a62d77ff1c2f88e7d768ffc10e6b25d0dcd2ce"],
		["second", 27240, 2022, "008b5ff6c26fc3b555f116163aa30c0cbf904ad4a705d7d324896651fce82404"],
		["glossary", 2273, 921, "49bc7d6126a51ebbdafcecba935f3ad9b7a6539f204cd8258441e9f7c0520cab"],
		["resources", 22901, 2102, "d17795984b68b8738f67ce1d2e12227815a2e81f2e57db9cce391311318425ec"],
	] as const;
	const current = head.prepareHtmlCourse(config, compilerIslandAssets);
	for (const [slug, baseBytes, delta, baseHash] of expected) {
		const after = head.renderHtmlDocument(
			current,
			slug,
			{ islandAssets: compilerIslandAssets },
			(page) => head.renderPageContent(config, page, new Set(["assessment"])),
		);
		const stripped = stripChoiceStateFacts(after);
		expect(createHash("sha256").update(stripped).digest("hex")).toBe(baseHash);
		expect(Buffer.byteLength(stripped)).toBe(baseBytes);
		expect(Buffer.byteLength(after) - baseBytes).toBe(delta);
		expect(after).not.toMatch(
			/_inlineTrees|_htmlFields|referenceTrivia|generatedBy|"kind":"(?:source|glossary|highlight|doodle)"/,
		);
	}
});
