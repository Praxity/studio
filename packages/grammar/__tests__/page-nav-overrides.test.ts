import { describe, expect, it } from "vitest";
import { validate } from "../src/validation/validate.ts";

describe("page nav archetype validation", () => {
	const navErrors = (nav: string) =>
		validate([{ id: "page-0", type: "pageBreak", data: { nav } }], "---", {
			strictness: "normal",
		}).errors.filter((error) => error.attribute === "nav");

	it("refuses course-wide-only archetypes on a page", () => {
		expect(navErrors("steps")).toHaveLength(1);
		expect(navErrors("custom")).toHaveLength(1);
	});

	it("accepts the other archetypes on a page", () => {
		expect(navErrors("minimal")).toEqual([]);
		expect(navErrors("sidebar")).toEqual([]);
	});
});
