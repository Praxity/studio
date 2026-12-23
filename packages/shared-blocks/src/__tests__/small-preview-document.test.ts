import { describe, expect, it } from "vitest";
import { isSmallPreviewDocument } from "../small-preview-document";

describe("small preview query", () => {
	it.each<[string, boolean]>([
		["", false],
		["?minimal=1", false],
		["?praxity-small-preview", false],
		["?praxity-small-preview=", false],
		["?praxity-small-preview=0", false],
		["?praxity-small-preview=true", false],
		["?Praxity-small-preview=1", false],
		["?praxity-small-preview=01", false],
		["?praxity-small-preview=1%20", false],
		["?praxity-small-preview=1", true],
		["?minimal=1&praxity-small-preview=1", true],
		["?praxity-small-preview=0&praxity-small-preview=1", false],
		["?praxity-small-preview=&praxity-small-preview=1", false],
		["?praxity-small-preview=1&praxity-small-preview=0", true],
		["?%70raxity-small-preview=1", true],
		["?praxity-small-preview=%31", true],
		["?%70raxity-small-preview=0&praxity-small-preview=1", false],
	])("interprets %s as %s", (search, expected) => {
		expect(isSmallPreviewDocument(search)).toBe(expected);
	});
});
