import { getNavPreset } from "@praxity/grammar";
import { describe, expect, it } from "vitest";
import { presentationDefaults } from "../presentation-defaults";

describe("presentation format defaults", () => {
	it("writes one page per step for Pages", () => {
		const pages = presentationDefaults(false, {});
		expect(pages).toEqual({
			...getNavPreset("sidebar"),
			navArchetype: "steps",
			navArchetypeBase: undefined,
			navTopBar: true,
			navCourseTitle: true,
			navLessonTitles: true,
		});
		expect(pages.deck).toBeUndefined();
	});

	it("keeps the slides archetype and deck defaults for Guided slides", () => {
		const guided = presentationDefaults(true, { slideCounter: false, preset: "custom" });
		expect(guided.navArchetype).toBe("slides");
		expect(guided.deck).toEqual({
			preset: "compact",
			outline: true,
			outlineDetail: "moduleLinks",
			initialPanel: "closed",
			slideCounter: true,
		});
	});
});
