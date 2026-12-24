import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { compileDocument, createCourseContext } from "@praxity/export-pipeline";
import type { NarrationSegmentV2 } from "@praxity/shared-blocks/narration";
import { JSDOM } from "jsdom";
import { afterEach, beforeEach, expect, it } from "vitest";
import { serializeNarrationSidecarV2 } from "../../shared/narration-sidecar";
import { narrationFixture } from "../../test-utils/narration-fixture";
import { buildCourseExportInput } from "../export/build-export-input-from-project";

let root: string;
beforeEach(async () => {
	root = await mkdtemp(path.join(os.tmpdir(), "praxity-slides-transcript-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

async function transcript(source: string, settings = "") {
	await writeFile(
		path.join(root, "course.yaml"),
		`title: Course\nmoduleDeck: true\nnarrationEnabled: true\nlessons: [practice.prax]\n${settings}`,
	);
	await writeFile(path.join(root, "practice.prax"), source);
	const fixture = await narrationFixture(root, "practice.prax");
	await mkdir(path.join(root, "assets"));
	const recorded: [string, string][] = [];
	for (const [index, { segment }] of fixture.items.entries()) {
		const audio = `assets/voice-${index}.mp3`;
		fixture.update(segment.target, { audio, reviewedRevision: segment.revision });
		await writeFile(path.join(root, audio), "Synthetic audio");
		recorded.push([audio, segment.script]);
	}
	await writeFile(path.join(root, "narration.yaml"), serializeNarrationSidecarV2(fixture.sidecar));
	const input = await buildCourseExportInput({
		projectDir: root,
		scope: "course",
		completionThreshold: 0,
		inheritWorkspaceSettings: false,
		viewerVersionPath: path.join(root, "viewer-version.json"),
	});
	const played = input.blocks
		.flatMap((block) => (block.data._narrationSegments ?? []) as NarrationSegmentV2[])
		.filter(({ audioUrl }) => audioUrl)
		.map(({ audioUrl, script }) => [audioUrl, script]);
	const context = await createCourseContext(input);
	const { document } = new JSDOM(compileDocument(context, context.documents[0].slug).html).window;
	const passages = [...document.querySelectorAll(".deck-script-content")].map((passage) =>
		[...passage.querySelectorAll("p, li")].map((line) => line.textContent),
	);
	const seekLabels = [...document.querySelectorAll(".deck-script-seek")].map((button) =>
		button.getAttribute("aria-label"),
	);
	return { passages, seekLabels, recorded, played };
}

const course = `# Practice [PPE]{}

Body [PPE]{Protective gear}.

::: tabs
:: Tab [PPE]{}
Text.
:: Other [Mask]{Face cover}
Text.
:: Bold [**Kit**]{Own gear}
Text.
:: The [pause]{A short stop} technique
Text.
:: Plain
Text.
:::

::: sequence
:: Step [PPE]{}
Text.
:: Last
Text.
:::

::: note Note [PPE]{}
Text.
:::

::: note Plain title
Text.
:::

::: quote
Words.
speaker: Ann [PPE]{}
:::

::: group Group [PPE]{}
::: choice Stem [PPE]{}
(x) Use [PPE]{}
( ) None
:::
:::

::: cards Deck [PPE]{}
:: Card [PPE]{}
Text.
:: Two
Text.
:::
`;
const passages = [
	["Body PPE."],
	["Tab PPE", "Text."],
	["Other Mask", "Text."],
	["Bold Kit", "Text."],
	["The pause technique", "Text."],
	["Plain", "Text."],
	["Step PPE", "Text."],
	["Last", "Text."],
	["Note PPE", "Text."],
	["Plain title", "Text."],
	["Words.", "Ann PPE"],
	["Group PPE"],
	[
		"Stem PPE",
		"Use PPE",
		"None",
		"I don't know",
		"Now review the options on the page and choose your answer.",
	],
	["Deck PPE"],
	["Card PPE", "Text."],
	["Two", "Text."],
];

it.each(["", "design:\n  glossaryPage: false\n"])(
	"names each term once and keeps every recording (%j)",
	async (settings) => {
		const result = await transcript(course, settings);
		expect(result.passages).toEqual(passages);
		expect(result.seekLabels).toHaveLength(passages.length);
		expect(result.seekLabels.join()).not.toMatch(/\[|\{/);
		expect(result.played).toEqual(result.recorded);
		expect(result.recorded.map(([, script]) => script)).toContainEqual(
			expect.stringContaining("Tab [PPE]{}"),
		);
	},
);

it("keeps code and an unfinished definition as written", async () => {
	const { passages } = await transcript(`# Practice

Wear [PPE]{Protective gear}. Write \`new int[]{1, 2, 3}\`, \`a[href]{color: red}\` and \`\\sqrt[3]{8}\`.

::: tabs
:: Array \`int[]{1}\`
Text.
:: Style \`a[href]{color: red}\`
Text.
:: Site [Vest]{See https://example.com} and [PPE]{}
Text.
:::
`);
	expect(passages).toEqual([
		["Wear PPE. Write new int[]{1, 2, 3}, a[href]{color: red} and \\sqrt[3]{8}."],
		["Array `int[]{1}`", "Text."],
		["Style `a[href]{color: red}`", "Text."],
		["Site [Vest]{See and PPE", "Text."],
	]);
});
