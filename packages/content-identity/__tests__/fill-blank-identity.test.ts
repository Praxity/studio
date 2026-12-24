import { createHash } from "node:crypto";
import { readLesson } from "@praxity/grammar";
import { describe, expect, it } from "vitest";
import { describeDocument, type IdentityResolution, resolveIdentity } from "../src/index.ts";

const document = (source: string) => ({ path: "lesson.prax", tree: readLesson(source).tree });
const question = (body: string, style = "typed", bank = "") =>
	`# Page\n\n::: fill-blank Question {style=${style}}\n${body}\n${bank ? `bank: ${bank}\n` : ""}:::\n`;
function resolve(source: string, prior?: IdentityResolution) {
	let next = prior ? 100 : 0;
	return resolveIdentity(
		{
			parsedDocuments: [document(source)],
			readerRoles: true,
			course: prior?.course,
			priorHeads: prior?.heads,
			priorSnapshots: prior?.snapshots ?? [],
		},
		{
			digest: (text) => createHash("sha256").update(text).digest("hex"),
			allocateId: () => `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}`,
		},
	);
}
function exported(source: string, prior?: IdentityResolution) {
	const resolution = resolve(source, prior);
	const ids = describeDocument(document(source), { readerRoles: true })
		.filter(({ type, readerRole }) => type === "fill-blank" || readerRole?.startsWith("blank:"))
		.map(({ path, span, readerRole }) => {
			const mapping = resolution.sourceMappings.find(
				(candidate) => candidate.path.join() === path.join(),
			);
			if (!mapping) throw new Error("Missing mapping");
			return {
				role: readerRole ?? "question",
				id: Number(mapping.id.slice(-12)),
				fingerprint: mapping.fingerprint.slice(0, 12),
				text: source.slice(span.start, span.end),
			};
		});
	return { resolution, ids };
}

describe("fill-blank identity", () => {
	it.each([
		["two dropdowns", "She {*did|won} go, {*is|can}.", "dropdown", "", ["{*did|won}", "{*is|can}"]],
		[
			"three dropdowns",
			"She {*did|won} go, {is|*can} and {*may|must}.",
			"dropdown",
			"",
			["{*did|won}", "{is|*can}", "{*may|must}"],
		],
		["two right choices", "Pick {red|*blue|*green}.", "dropdown", "", ["{red|*blue|*green}"]],
		[
			"two wildcard answers",
			"Get a {~permit*} and a {~licen*}.",
			"typed",
			"",
			["{~permit*}", "{~licen*}"],
		],
		["starred bank words", "Use {a*} then {b*}.", "word-bank", "a* | b*", ["{a*}", "{b*}"]],
		["blanks inside formatting", "The **{one}** and *{two}*.", "typed", "", ["{one}", "{two}"]],
		[
			"a code span beside two dropdowns",
			"Run `{x}`: {*did|won} or {*is|can}.",
			"dropdown",
			"",
			["{*did|won}", "{*is|can}"],
		],
		[
			"paragraphs",
			"First {*a|b} and {*c|d}.\n\nThen {*e|f} and {*g|h}.",
			"dropdown",
			"",
			["{*a|b}", "{*c|d}", "{*e|f}", "{*g|h}"],
		],
	])("gives every blank its own ID with %s", (_name, body, style, bank, blanks) => {
		const source = question(body, style, bank);
		expect(readLesson(source).diagnostics).toEqual([]);
		const { ids } = exported(source);
		expect(ids.filter(({ role }) => role !== "question").map(({ text }) => text)).toEqual(blanks);
		expect(new Set(ids.map(({ id }) => id)).size).toBe(blanks.length + 1);
	});

	it.each([
		[
			"typed",
			question("One {answer|reply} and ____."),
			[
				["question", 4, "3eca1121a5ce"],
				["blank:0", 6, "fa3b7b8a005e"],
				["blank:1", 7, "de387f670d15"],
			],
		],
		[
			"repeated answers",
			question("One {answer} and {answer}."),
			[
				["question", 4, "5dcda0ec4df0"],
				["blank:0", 6, "c74d680eb4c2"],
				["blank:1", 7, "c74d680eb4c2"],
			],
		],
		[
			"one dropdown",
			question("She {*did|won} go.", "dropdown"),
			[
				["question", 4, "d9ab7c567882"],
				["blank:0", 6, "fd4e63a0671c"],
			],
		],
		[
			"a word bank",
			question("She {did} go, {is}.", "word-bank", "did | is | can"),
			[
				["question", 4, "021f599ab6b7"],
				["blank:0", 6, "bb0aacd03e5e"],
				["blank:1", 7, "1336a40a6813"],
			],
		],
		[
			"italics and bold beside blanks",
			question("An *open* {permit} and a **valid** {licence}."),
			[
				["question", 4, "35888abe1237"],
				["blank:0", 6, "ff0e7b2b1662"],
				["blank:1", 7, "d9278ea14ab0"],
			],
		],
		[
			"a formula before the blank",
			question("$$\nx^{2} + y_{1}\n$$\n\nThe power is {2}."),
			[
				["question", 4, "4bfae271b77c"],
				["blank:0", 6, "ab93bee6acd3"],
			],
		],
		[
			"a formula after the blank",
			question("The power is {2}.\n\n$$\nx^{2} + y_{1}\n$$"),
			[
				["question", 4, "7a2cfe75d4ed"],
				["blank:0", 6, "ab93bee6acd3"],
			],
		],
	] as const)("keeps the saved IDs and fingerprints of %s", (_name, source, saved) => {
		expect(
			exported(source).ids.map(({ role, id, fingerprint }) => [role, id, fingerprint]),
		).toEqual(saved);
	});

	it("keeps the question and first blank when an author adds a second dropdown", () => {
		const sentence =
			"Before the shift starts, the supervisor checks that every worker {*did|won} the daily equipment inspection";
		const before = exported(question(`${sentence}.`, "dropdown"));
		const after = exported(
			question(`${sentence} and {*signed|lost} it.`, "dropdown"),
			before.resolution,
		);
		expect(before.ids.map(({ role, id }) => [role, id])).toEqual([
			["question", 4],
			["blank:0", 6],
		]);
		expect(after.ids.map(({ role, id }) => [role, id])).toEqual([
			["question", 4],
			["blank:0", 6],
			["blank:1", 101],
		]);
	});
});
