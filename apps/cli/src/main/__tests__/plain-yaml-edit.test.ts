import { expect, it } from "vitest";
import { isNode } from "yaml";
import { parseCourseManifest } from "../../shared/course-manifest";
import { projectReadErrorKey } from "../../shared/project-write-errors";
import { applyPlainYamlEdits, plainYamlDocument } from "../plain-yaml-edit";

const read = (source: string) => plainYamlDocument(source).toJS();

it.each(["\n", "\r\n"])(
	"keeps a comment between entries when deleting only an entry with %j",
	(ending) => {
		const source = [
			"lessons:",
			"  - a.prax # A's comment",
			"  # Between entries",
			"  - b.prax # B's comment",
			"",
		].join(ending);
		const start = source.indexOf("  - a.prax");
		const end = source.indexOf("  # Between entries");
		const result = applyPlainYamlEdits(
			source,
			[{ start, end, text: "" }],
			{ lessons: ["b.prax"] },
			read,
		);
		expect(result).toBe(
			["lessons:", "  # Between entries", "  - b.prax # B's comment", ""].join(ending),
		);
	},
);

it.each([
	["a: one # Note\nb: two # Note\n", "a: changed\nb: two # Note\n", { a: "changed", b: "two" }],
	["a: one # Note\n", "a: changed # Altered\n", { a: "changed" }],
	["a: one # Note\n", "a: 'changed # Note'\n", { a: "changed # Note" }],
	["a: one # Note\n", "a: changed\n# Note\n", { a: "changed" }],
	["lessons:\n  - a.prax\n  - a.prax # Note\n", "lessons: [a.prax]\n", { lessons: ["a.prax"] }],
])("refuses comment-token edits from %j to %j", (source, text, expected) => {
	expect(() =>
		applyPlainYamlEdits(source, [{ start: 0, end: source.length, text }], expected, read),
	).toThrow("Plain YAML required");
});

it("removes comments within a deleted mapping entry while keeping the surviving entry", () => {
	const source =
		"lessons:\n  a.prax:\n    script: A # A's comment\n  b.prax:\n    script: B # B's comment\n";
	const start = source.indexOf("  a.prax:");
	const end = source.indexOf("  b.prax:");
	expect(
		applyPlainYamlEdits(
			source,
			[{ start, end, text: "" }],
			{ lessons: { "b.prax": { script: "B" } } },
			read,
		),
	).toBe("lessons:\n  b.prax:\n    script: B # B's comment\n");
});

function replaceLessons(source: string, lessons: string[]) {
	const document = plainYamlDocument(source);
	const value = document.get("lessons", true);
	if (!isNode(value) || !value.range) throw new Error("Missing lessons fixture");
	const [start, end] = value.range;
	const ending = source.slice(start, end).match(/(?:\r\n|\n)$/)?.[0] ?? "";
	const separator = source[end] === "#" ? " " : "";
	return applyPlainYamlEdits(
		source,
		[{ start, end, text: JSON.stringify(lessons) + ending + separator }],
		{ ...document.toJS(), lessons },
		parseCourseManifest,
	);
}

it.each([
	"title: Author\nlessons: | # AUTHOR LESSONS COMMENT\n  a.prax\n",
	"id: review\ntitle: Author\nlessons:\n  - a.prax\n  - b.prax # AUTHOR B COMMENT\n",
	"id: review\ntitle: Author\nlessons:\n  - a.prax\n  # AUTHOR BETWEEN ENTRIES\n  - b.prax\n",
	'id: &empty ""\ndescription: *empty\nlessons: [a.prax, b.prax]\n',
	"unused: &empty null\nid: *empty\nlessons: [a.prax, b.prax]\n",
	"{title: Author, lessons: [a.prax, b.prax],}\n",
	"{title: Author, # author\n lessons: [a.prax, b.prax]}\n",
	"# author notes\r\n",
	"",
	"---\ntitle: Author\n...\n---\n\n# Untitled {hideTitle}\n\nprivate: authored\n",
])("refuses a list edit it cannot make without losing authored YAML: %j", (source) => {
	let refusal: unknown;
	try {
		replaceLessons(source, ["b.prax"]);
	} catch (error) {
		refusal = error;
	}
	expect(projectReadErrorKey(refusal)).toBe("plainYamlRequired");
});

it.each([
	[
		"id: review\ntitle: Author\nlessons:\n  - a.prax # AUTHOR A COMMENT\n  - b.prax\n",
		'id: review\ntitle: Author\nlessons:\n  ["b.prax"]\n',
	],
	[
		"---\ntitle: Author title\nlessons: [a.prax, b.prax]\ndesign: {palette: darkroom}\n...\n",
		'---\ntitle: Author title\nlessons: ["b.prax"]\ndesign: {palette: darkroom}\n...\n',
	],
	[
		"title: Author title\nid: null # keep comment\nlessons: [a.prax, b.prax]\ndesign: {palette: darkroom}\n",
		'title: Author title\nid: null # keep comment\nlessons: ["b.prax"]\ndesign: {palette: darkroom}\n',
	],
	[
		"{title: Author title, id: null, lessons: [a.prax, b.prax], design: {palette: darkroom}}\n",
		'{title: Author title, id: null, lessons: ["b.prax"], design: {palette: darkroom}}\n',
	],
	[
		"title: Author title\nid: # keep comment\nlessons: [a.prax, b.prax]\ndesign: {palette: darkroom}\n...\n",
		'title: Author title\nid: # keep comment\nlessons: ["b.prax"]\ndesign: {palette: darkroom}\n...\n',
	],
	[
		'\uFEFF---\r\n"title": Author # title\r\nid: null # id\r\nlessons: [a.prax, b.prax]\r\n...\r\n# end\r\n',
		'\uFEFF---\r\n"title": Author # title\r\nid: null # id\r\nlessons: ["b.prax"]\r\n...\r\n# end\r\n',
	],
])("edits a list and keeps every other authored byte: %j", (source, expected) => {
	expect(replaceLessons(source, ["b.prax"])).toBe(expected);
	expect(parseCourseManifest(expected)).toEqual({
		...parseCourseManifest(source),
		lessons: ["b.prax"],
	});
});
