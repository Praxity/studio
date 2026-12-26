import { describe, expect, it } from "vitest";
import { findFrontmatterEndOffset, parseFrontmatter, readLesson } from "../src/index.ts";
import { tokenizeLesson } from "../src/v4/lex/index.ts";

describe("frontmatter source ranges", () => {
	it.each(["\n", "\r\n", "\r"])(
		"reader and lexer agree on BOM frontmatter fences with %j endings",
		(ending) => {
			const source = ["\uFEFF---", "title: Lesson", " \t--- \t", "", "# Body", ""].join(ending);
			expect(parseFrontmatter(source)).toMatchObject({ frontmatter: { title: "Lesson" } });
			const stream = tokenizeLesson(source);
			expect(stream.lines.map((line) => line.kind)).toEqual([
				"frontmatter-fence",
				"frontmatter",
				"frontmatter-fence",
				"blank",
				"page",
			]);
			expect(stream.tokens.map((token) => token.raw).join("")).toBe(source);
			expect(readLesson(source).pages).toHaveLength(1);
			expect(source.slice(findFrontmatterEndOffset(source))).toBe(`# Body${ending}`);
		},
	);
	it.each(["", "\uFEFF"])(
		"reads frontmatter with mixed line endings and finds the exact body start, %j",
		(bom) => {
			const source = `${bom}---\r\ntitle: Lesson\ndesign:\r\n  colorAccent: red # chosen\n---\r\n\n# Body\r\n`;
			expect(parseFrontmatter(source).frontmatter.title).toBe("Lesson");
			expect(source.slice(findFrontmatterEndOffset(source))).toBe("# Body\r\n");
		},
	);
});
