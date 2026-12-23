import { tokenizeLesson } from "@praxity/grammar/src/v4/lex/index.ts";
import { getDefinition } from "@praxity/grammar/src/v4/schema.ts";
import { analyzeLessonTree } from "@praxity/grammar/src/v4/tree/index.ts";
import { expect, it } from "vitest";
import { draftRange, locateTree } from "../src/ranges.ts";

it("D2 derives nested note and item ranges from grammar without the container closer", () => {
	const source =
		"\uFEFF# Page\r\n\r\n::: tabs\r\n:: A\r\n::: note\r\nIn🙂\r\n:::\r\n:: B\r\nb\r\n:::\r\n";
	const tree = analyzeLessonTree(tokenizeLesson(source), { definition: getDefinition });
	const entries = locateTree(tree);
	const note = entries.find(({ node }) => node.type === "note")?.node;
	const lastItem = entries.filter(({ node }) => node.kind === "item").at(-1)?.node;
	if (!note || !lastItem) throw new Error("Missing fixture note or item");
	const text = ({ start, end }: { start: number; end: number }) => source.slice(start, end);
	expect(text(note.span)).toBe("::: note\r\nIn🙂\r\n:::\r\n");
	expect(text(draftRange(note))).toBe("::: note\r\nIn🙂\r\n");
	expect(text(lastItem.span)).toBe(":: B\r\nb\r\n");
	expect(text(draftRange(lastItem))).toBe(":: B\r\nb\r\n");
});
