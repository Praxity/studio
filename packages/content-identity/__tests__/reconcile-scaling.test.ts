import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { readLesson } from "@praxity/grammar";
import { describe, expect, it } from "vitest";
import { type IdentityResolution, lexicalScore, resolveIdentity } from "../src/index";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");

function makeDeps() {
	let seq = 1;
	return {
		digest,
		allocateId: () => `00000000-0000-4000-8000-${(seq++).toString(16).padStart(12, "0")}`,
	};
}

const stems = [
	"acorn",
	"amber",
	"anchor",
	"apricot",
	"arch",
	"aspen",
	"atlas",
	"autumn",
	"badger",
	"bamboo",
	"banjo",
	"barley",
	"basalt",
	"beacon",
	"beech",
	"birch",
	"bison",
	"boulder",
	"bramble",
	"breeze",
	"bridge",
	"brook",
	"cairn",
	"canyon",
	"cedar",
	"chalk",
	"cinder",
	"citron",
	"clover",
	"cobble",
	"compass",
	"copper",
	"coral",
	"cotton",
	"crane",
	"creek",
	"crest",
	"crocus",
	"cypress",
	"dahlia",
	"delta",
	"dune",
	"elm",
	"ember",
	"falcon",
	"fennel",
	"fern",
	"fjord",
	"flint",
	"forest",
	"fossil",
	"garnet",
	"glacier",
	"granite",
	"gravel",
	"grove",
	"harbor",
	"hazel",
	"heather",
	"heron",
	"hollow",
	"indigo",
	"island",
	"jasper",
	"juniper",
	"kelp",
	"kestrel",
	"lagoon",
	"larch",
	"laurel",
	"lichen",
	"linden",
	"lotus",
	"maple",
	"marble",
	"meadow",
	"mesa",
	"mica",
	"millet",
	"mist",
	"moss",
	"mulberry",
	"nectar",
	"nettle",
	"nutmeg",
	"oak",
	"ochre",
	"olive",
	"onyx",
	"opal",
	"orchard",
	"osprey",
	"otter",
	"pebble",
	"pelican",
	"pepper",
	"petal",
	"pine",
	"plover",
	"poplar",
	"prairie",
	"quartz",
	"quince",
	"raven",
	"redwood",
	"reed",
	"ridge",
	"ripple",
	"river",
	"robin",
	"saffron",
	"sage",
	"sandstone",
	"sequoia",
	"shale",
	"silt",
	"slate",
	"sorrel",
	"sparrow",
	"spruce",
	"summit",
	"sycamore",
	"tamarack",
	"thistle",
	"timber",
	"topaz",
	"tundra",
	"valley",
	"velvet",
	"verbena",
	"walnut",
	"willow",
	"yarrow",
];

function uniqueParagraph(index: number, edited: boolean): string {
	const words = Array.from({ length: 16 }, (_, offset) => {
		const pick = (index * 17 + offset * 31 + offset * offset) % stems.length;
		return `${stems[pick]}${index}_${offset}`;
	});
	const tail = edited ? "carefuly" : "carefully";
	return `${words.join(" ")} ${tail}.`;
}

function buildMultiLessonCourse(lessons: number, pagesPerLesson: number, edited: boolean) {
	const files: { path: string; source: string }[] = [];
	const movedOriginal =
		"Relocated guidance paragraph covering portable workshop checklists, practical facilitation habits, clear preparation notes, accessible learner summaries and structured team retrospectives across departments during quarterly planning sessions.";
	const movedEdited =
		"Relocated guidance paragraph covering portable workshop checklists, practical facilitation habits, clear preparation notes, accessible learner summaries and structured team retrospectives across departmnts during quarterly planning sessions.";
	let blockIndex = 0;
	for (let l = 0; l < lessons; l++) {
		const sections: string[] = [];
		for (let p = 0; p < pagesPerLesson; p++) {
			const blocks: string[] = [`# Lesson ${l + 1} Page ${p + 1}`];
			for (let b = 0; b < 5; b++) {
				const id = blockIndex++;
				if (edited && (b === 0 || b === 3)) {
					blocks.push(uniqueParagraph(id, false));
				} else if (edited && b === 2) {
					blocks.push(
						`Rewritten replacement notice_${id} introducing completely different terminology_${id} without prior overlap_${id}.`,
					);
				} else {
					blocks.push(uniqueParagraph(id, edited));
				}
			}
			if (l === 0 && p === 0 && !edited) blocks.push(movedOriginal);
			if (l === lessons - 1 && p === pagesPerLesson - 1 && edited) blocks.push(movedEdited);
			sections.push(blocks.join("\n\n"));
		}
		files.push({
			path: `lesson-${String(l + 1).padStart(2, "0")}.prax`,
			source: `${sections.join("\n\n")}\n`,
		});
	}
	return files.map(({ path, source }) => ({ path, tree: readLesson(source).tree }));
}

function idByAddress(resolution: IdentityResolution): Map<string, string> {
	return new Map(
		resolution.sourceMappings.map((mapping) => [
			`${mapping.file}:${mapping.path.join("/")}`,
			mapping.id,
		]),
	);
}

describe("fuzzy reconciliation scaling", () => {
	it("reconciles many edited, unchanged and moved blocks without superlinear work", () => {
		const deps = makeDeps();
		const lessons = 6;
		const pagesPerLesson = 10;
		const beforeDocs = buildMultiLessonCourse(lessons, pagesPerLesson, false);
		const afterDocs = buildMultiLessonCourse(lessons, pagesPerLesson, true);
		const before = resolveIdentity(
			{ parsedDocuments: beforeDocs, priorSnapshots: [], readerRoles: true },
			deps,
		);
		const start = performance.now();
		const after = resolveIdentity(
			{
				course: before.course,
				priorHeads: before.heads,
				priorSnapshots: before.snapshots,
				parsedDocuments: afterDocs,
				readerRoles: true,
			},
			deps,
		);
		const elapsedMs = performance.now() - start;

		const beforeIds = idByAddress(before);
		const afterIds = idByAddress(after);
		for (let l = 0; l < lessons; l++) {
			const file = `lesson-${String(l + 1).padStart(2, "0")}.prax`;
			for (let p = 0; p < pagesPerLesson; p++) {
				expect(afterIds.get(`${file}:${p}/0`)).toBe(beforeIds.get(`${file}:${p}/0`));
				expect(afterIds.get(`${file}:${p}/1`)).toBe(beforeIds.get(`${file}:${p}/1`));
				expect(afterIds.get(`${file}:${p}/2`)).not.toBe(beforeIds.get(`${file}:${p}/2`));
				expect(afterIds.get(`${file}:${p}/3`)).toBe(beforeIds.get(`${file}:${p}/3`));
				expect(afterIds.get(`${file}:${p}/4`)).toBe(beforeIds.get(`${file}:${p}/4`));
			}
		}
		expect(
			lexicalScore(
				"Relocated guidance paragraph covering portable workshop checklists, practical facilitation habits, clear preparation notes, accessible learner summaries and structured team retrospectives across departments during quarterly planning sessions.",
				"Relocated guidance paragraph covering portable workshop checklists, practical facilitation habits, clear preparation notes, accessible learner summaries and structured team retrospectives across departmnts during quarterly planning sessions.",
			),
		).toBeGreaterThanOrEqual(0.96);
		expect(
			afterIds.get(`lesson-${String(lessons).padStart(2, "0")}.prax:${pagesPerLesson - 1}/5`),
		).toBe(beforeIds.get("lesson-01.prax:0/5"));
		expect(elapsedMs).toBeLessThan(1500);
	});

	it("matches many edited siblings under one page without superlinear work", () => {
		const deps = makeDeps();
		const editedCount = 200;
		const buildPage = (edited: boolean) => {
			const blocks: string[] = [];
			for (let i = 0; i < editedCount; i++) {
				blocks.push(uniqueParagraph(i * 2, false));
				blocks.push(uniqueParagraph(i * 2 + 1, edited));
			}
			return [
				{
					path: "large.prax",
					tree: readLesson(`# Single Page\n\n${blocks.join("\n\n")}\n`).tree,
				},
			];
		};
		const before = resolveIdentity(
			{ parsedDocuments: buildPage(false), priorSnapshots: [], readerRoles: true },
			deps,
		);
		const start = performance.now();
		const after = resolveIdentity(
			{
				course: before.course,
				priorHeads: before.heads,
				priorSnapshots: before.snapshots,
				parsedDocuments: buildPage(true),
				readerRoles: true,
			},
			deps,
		);
		const elapsedMs = performance.now() - start;

		const beforeIds = idByAddress(before);
		const afterIds = idByAddress(after);
		for (let i = 0; i < editedCount * 2; i++) {
			expect(afterIds.get(`large.prax:0/${i}`)).toBe(beforeIds.get(`large.prax:0/${i}`));
		}
		expect(elapsedMs).toBeLessThan(1500);
	});
});
