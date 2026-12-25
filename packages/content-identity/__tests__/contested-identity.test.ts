import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { readLesson } from "../../grammar/src/read-lesson";
import {
	type IdentityOperation,
	type IdentityResolution,
	lexicalScore,
	resolveIdentity,
} from "../src/index";

type Sources = Record<string, string>;
const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const question =
	"::: choice How should you hold a heavy box?\n(x) Close to the body\n( ) At arm's length\n:::\n";
const otherQuestion =
	"::: choice Who receives a hazard report?\n(x) Facilities\n( ) Payroll\n:::\n";
const lifting = `# Lifting safely\n\nBend your knees first.\n\n# Try a lift\n\n${question}`;
const fire = "# Fire drills\n\nLeave by the nearest marked exit.\n";
const saved = { "01.prax": lifting, "02.prax": fire };

function session(sources: Sources) {
	let sequence = 0;
	const dependencies = {
		digest,
		allocateId: () => `00000000-0000-4000-8000-${(++sequence).toString(16).padStart(12, "0")}`,
	};
	const parse = (files: Sources) =>
		Object.entries(files).map(([path, source]) => ({ path, tree: readLesson(source).tree }));
	const before = resolveIdentity(
		{ parsedDocuments: parse(sources), priorSnapshots: [], readerRoles: true },
		dependencies,
	);
	const activeHistoryIds = new Set(before.sourceMappings.map(({ id }) => id));
	const apply = (files: Sources, state = before, operation?: IdentityOperation) =>
		resolveIdentity(
			{
				course: state.course,
				parsedDocuments: parse(files),
				priorSnapshots: state.snapshots,
				priorHeads: state.heads,
				activeHistoryIds,
				readerRoles: true,
				operations: operation ? [operation] : [],
			},
			dependencies,
		);
	return { before, apply };
}
const nodes = (state: IdentityResolution) =>
	Object.assign({}, ...state.snapshots.map((snapshot) => snapshot.nodes));
const idsOf = (state: IdentityResolution, file: string) =>
	state.sourceMappings.filter((mapping) => mapping.file === file).map(({ id }) => id);
const lost = (before: IdentityResolution, after: IdentityResolution) => {
	const placed = new Set(after.sourceMappings.map(({ id }) => id));
	return before.sourceMappings.filter(({ id }) => !placed.has(id));
};
const questionId = (state: IdentityResolution) =>
	state.sourceMappings.find(({ id }) => nodes(state)[id].type === "choice")?.id;

describe("a copy never takes the ID of a changed original", () => {
	const copiedLesson = lifting
		.replace("# Lifting safely", "# Lifting in the warehouse")
		.replace("# Try a lift", "# Try it in the warehouse");
	const copies: [string, Sources][] = [
		["a copied lesson", { "02.prax": fire, "03.prax": copiedLesson }],
		["a copied page", { "02.prax": `${fire}\n# Recap\n\n${question}` }],
		["a copied question", { "02.prax": `${fire}\n${question}` }],
	];
	const changes: [string, string][] = [
		["typo in the question", lifting.replace("should", "shuold")],
		["reworded question", lifting.replace("How should you hold", "Where do you carry")],
		["typo in an option", lifting.replace("Close to", "Colse to")],
		["other correct answer", lifting.replace("(x) C", "( ) C").replace("( ) At", "(x) At")],
		["changed setting", lifting.replace("box?", "box? {attempts=3}")],
		[
			"question wrapped in an accordion",
			lifting.replace(question, `::: accordion\n:: One\n${question.replace("box", "bax")}:::\n`),
		],
	];
	it.each(
		copies.flatMap(([copy, files]) =>
			changes.map(
				([change, original]) => [copy, change, { "01.prax": original, ...files }] as const,
			),
		),
	)("%s, original has a %s", (_, _change, files) => {
		const { before, apply } = session(saved);
		const after = apply(files);
		const id = questionId(before);
		expect(after.sourceMappings.some((mapping) => mapping.id === id)).toBe(false);
		expect(nodes(after)[id as string].status).not.toBe("active");
		expect(after.contested).toContainEqual(expect.objectContaining({ id }));
		for (const file of Object.keys(files).filter((file) => file !== "01.prax"))
			for (const copied of idsOf(after, file))
				expect(idsOf(before, "01.prax")).not.toContain(copied);
	});
	it.each(
		copies.flatMap(([copy, files]) =>
			changes.map(([change, original]) => [copy, change, original, files] as const),
		),
	)("%s put back later leaves the original its IDs after a %s", (_, _change, original, files) => {
		const { before, apply } = session(saved);
		const copyOut = apply({ ...saved, "01.prax": original });
		const copyBack = apply({ "01.prax": original, ...files }, copyOut);
		expect(copyBack.contested).toEqual([]);
		expect(copyBack.exportable).toBe(true);
		expect(idsOf(copyBack, "01.prax")).toEqual(idsOf(copyOut, "01.prax"));
		for (const file of Object.keys(files).filter((file) => file !== "01.prax"))
			for (const copied of idsOf(copyBack, file))
				expect(idsOf(before, "01.prax")).not.toContain(copied);
	});
	it("names the copy and the changed original", () => {
		const { before, apply } = session(saved);
		const after = apply({
			"01.prax": lifting.replace("should", "shuold"),
			"02.prax": `${fire}\n${question}`,
		});
		expect(after.contested).toEqual([
			{
				id: questionId(before),
				found: { file: "02.prax", path: [0, 1] },
				rival: { file: "01.prax", path: [1, 0] },
			},
		]);
	});
	it("keeps the page ID off a copied page when the original page is retitled", () => {
		const { before, apply } = session(saved);
		const after = apply({
			"01.prax": lifting.replace("# Try a lift", "# Practise lifting"),
			"02.prax": `${fire}\n# Try a lift\n\n${question}`,
		});
		for (const id of idsOf(after, "02.prax")) expect(idsOf(before, "01.prax")).not.toContain(id);
		expect(lost(before, after)).not.toEqual([]);
	});
});

describe("a move into a vacant place keeps every ID", () => {
	const moved = lifting.replace(question, "");
	it.each<[string, Sources]>([
		["question to another lesson", { "01.prax": moved, "02.prax": `${fire}\n${question}` }],
		[
			"question replaced by a paragraph",
			{ "01.prax": `${moved}Ask for help.\n`, "02.prax": `${fire}\n${question}` },
		],
		[
			"question to the other page, order changed",
			{ "01.prax": moved.replace("Bend", `${question}\nBend`), "02.prax": fire },
		],
		["new question below", { "01.prax": `${lifting}\n${otherQuestion}`, "02.prax": fire }],
		[
			"split page",
			{ "01.prax": lifting.replace(question, `# Second part\n\n${question}`), "02.prax": fire },
		],
		[
			"split page with a linking sentence",
			{
				"01.prax": lifting.replace(
					"Bend your knees first.",
					"Read this part.\n\n# Knees\n\nBend your knees first.",
				),
				"02.prax": fire,
			},
		],
		[
			"paragraph moved and another written",
			{
				"01.prax": lifting.replace("Bend your knees first.", "Report every spill."),
				"02.prax": `${fire}\nBend your knees first.\n`,
			},
		],
	])("%s", (_, files) => {
		const { before, apply } = session(saved);
		const after = apply(files);
		expect(lost(before, after)).toEqual([]);
		expect(after.contested).toEqual([]);
	});
});

it("a recorded move keeps its ID when a new question takes the old place", () => {
	const { before, apply } = session(saved);
	const files = {
		"01.prax": lifting.replace(question, otherQuestion),
		"02.prax": `${fire}\n${question}`,
	};
	expect(apply(files).contested).toHaveLength(1);
	const kept = before.sourceMappings;
	const choice = kept.find(({ id }) => id === questionId(before));
	const placements = kept.map(({ id, file, path }, mappingIndex) => {
		if (file === "01.prax" && choice?.path.every((part, index) => part === path[index]))
			return { mappingIndex, file: "02.prax", path: [0, 1, ...path.slice(2)] };
		const titleBelowQuestion = file === "02.prax" && nodes(before)[id].type === "reader-role:title";
		return { mappingIndex, file, path: titleBelowQuestion ? [0, 2] : path };
	});
	const after = apply(files, before, {
		intent: "modify",
		files: before.heads.map(({ path, head }) => ({
			path,
			fromRevision: digest(saved[path as keyof typeof saved]),
			toRevision: digest(files[path as keyof typeof files]),
			fromSnapshot: head,
		})),
		mapping: kept.map(({ id }) => ({ oldId: id, newId: id, fate: "kept" })),
		placements,
	});
	expect(after.contested).toEqual([]);
	expect(after.sourceMappings.find(({ id }) => id === choice?.id)?.file).toBe("02.prax");
});

describe("a page moves out only when nothing like the saved lesson is left", () => {
	const page = "# Lifting safely\n\nBend your knees first.\n";
	const title = "# How to store a heavy box safely without blocking the exit";
	const shelf = "Put the box on the lowest shelf and keep the corridor in front of the exit clear.";
	const added = "# Reporting hazards\n\nTell facilities about spills.\n";
	it.each([
		[
			"a lightly edited page is left",
			title.replace("safely", "safley"),
			shelf.replace("box", "bax"),
			1,
		],
		["only new text is left", "# Parking", "Leave your badge visible on the dashboard.", 0],
	])("%s", (_, newTitle, newShelf, contested) => {
		const { apply } = session({ "01.prax": `${page}\n${title}\n\n${shelf}\n`, "02.prax": fire });
		const after = apply({
			"01.prax": `${added}\n${newTitle}\n\n${newShelf}\n`,
			"02.prax": `${fire}\n${page}`,
		});
		expect(after.contested).toHaveLength(contested);
	});
});

describe("a replacement of the same kind needs a separate step", () => {
	const page = "# Lifting safely\n\nBend your knees first.\n";
	const newPage = "# Reporting hazards\n\nTell facilities about spills.\n";
	const both = {
		question: [
			{ "01.prax": lifting.replace(question, otherQuestion), "02.prax": `${fire}\n${question}` },
			{ "01.prax": lifting.replace(question, ""), "02.prax": `${fire}\n${question}` },
		],
		page: [
			{ "01.prax": lifting.replace(page, newPage), "02.prax": `${fire}\n${page}` },
			{ "01.prax": lifting.replace(page, ""), "02.prax": `${fire}\n${page}` },
		],
	};
	it.each(["question", "page"] as const)("%s", (kind) => {
		const [atOnce, moveOnly] = both[kind];
		const { before, apply } = session(saved);
		expect(apply(atOnce).contested).toHaveLength(1);
		const moved = apply(moveOnly);
		const written = apply(atOnce, moved);
		expect(lost(before, written)).toEqual([]);
		expect(written.contested).toEqual([]);
	});
});

describe("a copied paragraph follows how similar the original still is", () => {
	const text = "Bend your knees and keep the heavy load close to your body when you lift it";
	const source = `# Words\n\n${text}\n`;
	it.each([
		[
			"just above 0.50",
			"Bend your knees and keep the heavy load Report wet floors at once so that nobody",
			true,
		],
		[
			"just below 0.50",
			"Bend your knees and keep the heavy Report wet floors at once so that nobody slips",
			false,
		],
	])("%s", (_, reworded, contested) => {
		const score = lexicalScore(reworded, text);
		expect(score >= 0.5).toBe(contested);
		expect(Math.abs(score - 0.5)).toBeLessThan(0.06);
		const { before, apply } = session({ "01.prax": source, "02.prax": fire });
		const after = apply({
			"01.prax": source.replace(text, reworded),
			"02.prax": `${fire}\n${text}\n`,
		});
		const id = before.sourceMappings.find(
			(mapping) => nodes(before)[mapping.id].matchText === text,
		)?.id;
		expect(after.contested.map((claim) => claim.id)).toEqual(contested ? [id] : []);
		expect(after.sourceMappings.find((mapping) => mapping.id === id)?.file).toBe(
			contested ? undefined : "02.prax",
		);
	});
});

const lessonIn = (state: IdentityResolution, file: string) =>
	state.sourceMappings.find((mapping) => mapping.file === file && !mapping.path.length)?.id;

describe("a file name never decides alone which lesson is which", () => {
	const spills = "# Reporting hazards\n\nTell facilities about spills.\n";
	const [first, second] = [lifting, `# Lifting outdoors\n\nCheck the ground.\n\n${question}`];
	const titled = (title: string) => `---\ntitle: ${title}\n---\n${lifting}`;
	const refused: [string, Sources, Sources][] = [
		["two lessons swapped", saved, { "01.prax": fire, "02.prax": lifting }],
		[
			"a lesson inserted before the others",
			saved,
			{ "01.prax": spills, "02.prax": lifting, "03.prax": fire },
		],
		[
			"lessons renumbered, one written, two edited",
			saved,
			{
				"01.prax": spills,
				"02.prax": `${lifting}\nAsk your supervisor.\n`,
				"03.prax": `${fire}\nWait at the assembly point.\n`,
			},
		],
		[
			"lessons with the same question swapped",
			{ "01.prax": first, "02.prax": second },
			{ "01.prax": second, "02.prax": first },
		],
		[
			"lessons that differ only in their front matter swapped",
			{ "01.prax": titled("Boxes"), "02.prax": titled("Barrels") },
			{ "01.prax": titled("Barrels"), "02.prax": titled("Boxes") },
		],
		[
			"two lessons with the same pages given new titles",
			{ "01.prax": titled("Boxes"), "02.prax": titled("Barrels") },
			{ "01.prax": titled("Small boxes"), "02.prax": titled("Large barrels") },
		],
		[
			"half of a lesson with a repeated line moved to a new file",
			{ "01.prax": `${fire}\n# Think\n\n${"Stop and think.\n\n".repeat(3)}` },
			{ "01.prax": fire, "02.prax": `# Think\n\n${"Stop and think.\n\n".repeat(3)}` },
		],
		[
			"a lesson copied and only the original extended",
			saved,
			{ "01.prax": `${lifting}\nAsk for help.\n`, "02.prax": fire, "03.prax": lifting },
		],
		[
			"a deleted lesson saved under two new names",
			saved,
			{ "02.prax": fire, "03.prax": lifting, "04.prax": lifting },
		],
	];
	it.each(refused)("refuses %s", (_, sources, files) => {
		const { before, apply } = session(sources);
		const after = apply(files);
		expect(nodes(after)[lessonIn(before, "01.prax") as string].status).not.toBe("active");
		expect(lost(before, after)).toContainEqual(
			expect.objectContaining({ id: lessonIn(before, "01.prax") }),
		);
	});
	it("names both files and leaves every lesson ID unplaced after a swap", () => {
		const { before, apply } = session(saved);
		const after = apply({ "01.prax": fire, "02.prax": lifting });
		expect(after.contested).toEqual(
			[
				["01.prax", "02.prax"],
				["02.prax", "01.prax"],
			].map(([file, other]) => ({
				id: lessonIn(before, file),
				found: { file: other, path: [] },
				rival: { file, path: [] },
			})),
		);
	});
	it.each<[string, Sources, Sources]>([
		["one file renamed", saved, { "02.prax": fire, "03.prax": lifting }],
		["every file renamed to a free name", saved, { "03.prax": lifting, "04.prax": fire }],
		["a lesson copied", saved, { ...saved, "03.prax": lifting }],
		[
			"a lesson edited and another written with the same page titles",
			saved,
			{
				...saved,
				"01.prax": `${lifting}\nAsk for help.\n`,
				"03.prax": "# Lifting safely\n\nUse the hoist.\n\n# Try a lift\n\nAsk for the key.\n",
			},
		],
		["a lesson written after the others", saved, { ...saved, "03.prax": spills }],
		["a lesson edited where it is", saved, { ...saved, "01.prax": `${lifting}\nAsk for help.\n` }],
		[
			"a page moved into another lesson",
			saved,
			{
				"01.prax": "# Lifting safely\n\nBend your knees first.\n",
				"02.prax": `${fire}\n# Try a lift\n\n${question}`,
			},
		],
	])("keeps every ID with %s", (_, sources, files) => {
		const { before, apply } = session(sources);
		const after = apply(files);
		expect(lost(before, after)).toEqual([]);
		expect(after.contested).toEqual([]);
	});
	it.each<[string, Sources]>([
		["rewritten", { ...saved, "01.prax": spills }],
		["renamed and edited", { "02.prax": fire, "03.prax": `${lifting}\nAsk for help.\n` }],
	])("names no other file for a lesson that was %s", (_, files) => {
		const { before, apply } = session(saved);
		const after = apply(files);
		expect(lost(before, after)).not.toEqual([]);
		expect(after.contested).toEqual([]);
	});
	it("does not count text without words as a lesson's own", () => {
		const untitled = (text: string) => `${text}\n\n---\n\nThat is all.\n`;
		const { before, apply } = session({ "01.prax": "Bend your knees.\n\n---\n\nLift.\n" });
		const after = apply({ "01.prax": untitled("Report spills."), "02.prax": untitled("Go.") });
		expect(lost(before, after)).not.toEqual([]);
		expect(after.contested).toEqual([]);
	});
	it("does not count text that was removed earlier", () => {
		const { apply } = session(saved);
		const shorter = "# Lifting safely\n\nBend your knees first.\n";
		const removed = apply({ ...saved, "01.prax": shorter });
		const after = apply(
			{
				...saved,
				"01.prax": `${shorter}\nAsk for help.\n`,
				"03.prax": `# Try a lift\n\n${question}`,
			},
			removed,
		);
		expect(after.contested).toEqual([]);
		expect(lessonIn(after, "01.prax")).toBe(lessonIn(removed, "01.prax"));
	});
	it("names the file that holds most of the text", () => {
		const shared = (text: string) => `${text}\n# Knowledge check\n\n${otherQuestion}`;
		const [a, b, c] = [lifting, fire, spills].map(shared);
		const { before, apply } = session({ "01.prax": a, "02.prax": b, "03.prax": c });
		const after = apply({ "01.prax": b, "02.prax": c, "03.prax": a });
		expect(after.contested.find(({ id }) => id === lessonIn(before, "01.prax"))?.found.file).toBe(
			"03.prax",
		);
	});
	it("follows a recorded swap", () => {
		const { before, apply } = session(saved);
		const files: Sources = { "01.prax": fire, "02.prax": lifting };
		const other = (file: string) => (file === "01.prax" ? "02.prax" : "01.prax");
		const after = apply(files, before, {
			intent: "modify",
			files: before.heads.map(({ path, head }) => ({
				path,
				fromRevision: digest(saved[path as keyof typeof saved]),
				toRevision: digest(files[path]),
				fromSnapshot: head,
			})),
			mapping: before.sourceMappings.map(({ id }) => ({ oldId: id, newId: id, fate: "kept" })),
			placements: before.sourceMappings.map(({ file, path }, mappingIndex) => ({
				mappingIndex,
				file: other(file),
				path,
			})),
		});
		expect(after.contested).toEqual([]);
		expect(idsOf(after, "02.prax")).toEqual(idsOf(before, "01.prax"));
	});
	it("keeps each lesson ID with its own text when files are renamed one at a time", () => {
		const { before, apply } = session(saved);
		const free = apply({ "01.prax": lifting, "03.prax": fire });
		const shifted = apply({ "02.prax": lifting, "03.prax": fire }, free);
		const after = apply({ "01.prax": spills, "02.prax": lifting, "03.prax": fire }, shifted);
		expect(idsOf(after, "02.prax")).toEqual(idsOf(before, "01.prax"));
		expect(idsOf(after, "03.prax")).toEqual(idsOf(before, "02.prax"));
	});
});
