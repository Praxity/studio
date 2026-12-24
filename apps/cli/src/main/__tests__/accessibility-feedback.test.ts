import { readLesson } from "@praxity/grammar";
import { expect, it } from "vitest";
import { checkCourseAccessibility } from "../accessibility/checker";

it("checks whole-question feedback that shows only for options without their own", () => {
	const read = readLesson(
		"# Page\n\nRead the [safety guide](https://example.com/guide).\n\n::: choice Is it safe?\nfeedback: See the [safety guide](https://example.com/guide).\n(x) Yes\nfeedback: Yes because.\n( ) No\nfeedback: No because.\n( ) Maybe\n:::\n",
	);
	expect(read.errors).toEqual([]);
	expect(checkCourseAccessibility(read.pages).issues).toContainEqual(
		expect.objectContaining({ rule: "duplicate-links" }),
	);
});
