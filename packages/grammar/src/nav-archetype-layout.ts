import type { NavArchetype } from "./types.ts";

const LAYOUT_CLASS_BY_ARCHETYPE: Record<NavArchetype, string> = {
	sidebar: "praxity-layout-sidebar",
	bottomBar: "praxity-layout-bottombar",
	slides: "praxity-layout-slides",
	scroll: "praxity-layout-scroll",
	minimal: "praxity-layout-minimal",
	embedded: "praxity-layout-embedded",
	none: "praxity-layout-none",
	steps: "praxity-layout-sidebar praxity-layout-steps",
	custom: "praxity-layout-sidebar",
};

const ARCHETYPES = Object.keys(LAYOUT_CLASS_BY_ARCHETYPE) as NavArchetype[];

const COURSE_ONLY_ARCHETYPES: readonly NavArchetype[] = ["steps", "custom"];

export const PAGE_NAV_ARCHETYPES = ARCHETYPES.filter(
	(archetype) => !COURSE_ONLY_ARCHETYPES.includes(archetype),
);

export function isNavArchetype(value: unknown): value is NavArchetype {
	return typeof value === "string" && (ARCHETYPES as string[]).includes(value);
}

export function toNavArchetype(value: unknown): NavArchetype {
	return isNavArchetype(value) ? value : "sidebar";
}

export function navArchetypeToLayoutClass(value: unknown): string {
	return LAYOUT_CLASS_BY_ARCHETYPE[toNavArchetype(value)];
}

function designNavArchetype(design: Record<string, unknown> | undefined): NavArchetype | undefined {
	const value = design?.navArchetype === "custom" ? design.navArchetypeBase : design?.navArchetype;
	return isNavArchetype(value) && value !== "custom" ? value : undefined;
}

export function lessonNavArchetypeIgnored(
	courseDesign: Record<string, unknown> | undefined,
	lessonDesign: Record<string, unknown>,
): boolean {
	const lesson = designNavArchetype(lessonDesign);
	const course = designNavArchetype(courseDesign) ?? "sidebar";
	return lesson !== undefined && lesson !== course && (lesson === "steps" || course === "steps");
}

export function navArchetypeSuppressesNav(value: unknown): boolean {
	return toNavArchetype(value) === "none";
}

export { ARCHETYPES as NAV_ARCHETYPES };
