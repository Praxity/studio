import { describe, expect, it } from "vitest";
import {
	isNavArchetype,
	NAV_ARCHETYPES,
	navArchetypeSuppressesNav,
	navArchetypeToLayoutClass,
	resolveDesignNavArchetype,
	toNavArchetype,
} from "../src/nav-archetype-layout.ts";
import type { NavArchetype } from "../src/types.ts";

describe("navArchetypeToLayoutClass", () => {
	const cases: [NavArchetype, string][] = [
		["sidebar", "praxity-layout-sidebar"],
		["bottomBar", "praxity-layout-bottombar"],
		["slides", "praxity-layout-slides"],
		["scroll", "praxity-layout-scroll"],
		["minimal", "praxity-layout-minimal"],
		["embedded", "praxity-layout-embedded"],
		["none", "praxity-layout-none"],
		["steps", "praxity-layout-sidebar praxity-layout-steps"],
		["custom", "praxity-layout-sidebar"],
	];

	for (const [archetype, expected] of cases) {
		it(`maps ${archetype} to ${expected}`, () => {
			expect(navArchetypeToLayoutClass(archetype)).toBe(expected);
		});
	}

	it("covers every archetype in the union", () => {
		expect(NAV_ARCHETYPES).toHaveLength(cases.length);
		for (const [archetype] of cases) {
			expect(NAV_ARCHETYPES).toContain(archetype);
		}
	});

	it("gives each non-custom archetype a distinct layout class", () => {
		const classes = cases.filter(([a]) => a !== "custom").map(([, c]) => c);
		expect(new Set(classes).size).toBe(classes.length);
	});

	it("falls back to steps for unknown or missing values", () => {
		const steps = "praxity-layout-sidebar praxity-layout-steps";
		expect(navArchetypeToLayoutClass(undefined)).toBe(steps);
		expect(navArchetypeToLayoutClass("nonsense")).toBe(steps);
		expect(navArchetypeToLayoutClass(null)).toBe(steps);
	});
});

describe("toNavArchetype / isNavArchetype", () => {
	it("accepts known archetypes and rejects anything else", () => {
		expect(isNavArchetype("slides")).toBe(true);
		expect(isNavArchetype("Slides")).toBe(false);
		expect(isNavArchetype(7)).toBe(false);
		expect(toNavArchetype("minimal")).toBe("minimal");
		expect(toNavArchetype("bogus")).toBe("steps");
		expect(toNavArchetype(undefined)).toBe("steps");
	});
});

describe("resolveDesignNavArchetype", () => {
	it.each([
		[undefined, "steps"],
		[{}, "steps"],
		[{ navArchetype: "" }, "steps"],
		[{ navArchetype: "bogus" }, "steps"],
		[{ navArchetype: "custom" }, "steps"],
		[{ navArchetype: "sidebar" }, "sidebar"],
		[{ navArchetype: "slides" }, "slides"],
		[{ navArchetype: "custom", navArchetypeBase: "sidebar" }, "sidebar"],
		[{ navLayout: "sidebar" }, "sidebar"],
		[{ navLayout: "bottomBar" }, "bottomBar"],
		[{ navLayout: "legacy-unknown" }, "sidebar"],
	])("resolves %j to %s", (design, expected) => {
		expect(resolveDesignNavArchetype(design)).toBe(expected);
	});
});

describe("navArchetypeSuppressesNav", () => {
	it("is true only for none", () => {
		expect(navArchetypeSuppressesNav("none")).toBe(true);
		for (const archetype of NAV_ARCHETYPES.filter((a) => a !== "none")) {
			expect(navArchetypeSuppressesNav(archetype)).toBe(false);
		}
	});
});
