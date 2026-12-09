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

const LEGACY_NAV_LAYOUTS: readonly string[] = ["sidebar", "bottomBar", "none"];

const LAYOUT_SELECTOR_KEYS = ["navArchetype", "navArchetypeBase", "navLayout"] as const;

export type LayoutSelectorKey = (typeof LAYOUT_SELECTOR_KEYS)[number];

function selector(value: unknown): string | undefined {
	return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

export function resolveDesignNavArchetype(design: unknown): NavArchetype {
	const fields =
		typeof design === "object" && design !== null && !Array.isArray(design)
			? (design as Record<string, unknown>)
			: {};
	const archetype = selector(fields.navArchetype);
	const legacy = selector(fields.navLayout);
	return toNavArchetype(
		(archetype === "custom" ? selector(fields.navArchetypeBase) : archetype) ??
			(legacy === undefined ? undefined : LEGACY_NAV_LAYOUTS.includes(legacy) ? legacy : "sidebar"),
	);
}

export function ignoredLessonLayoutKeys(
	courseDesign: Record<string, unknown> | undefined,
	lessonDesign: Record<string, unknown>,
): LayoutSelectorKey[] {
	const keys = LAYOUT_SELECTOR_KEYS.filter((key) => Object.hasOwn(lessonDesign, key));
	if (keys.length === 0) return [];
	const course = resolveDesignNavArchetype(courseDesign);
	const candidate = resolveDesignNavArchetype({ ...courseDesign, ...lessonDesign });
	return candidate !== course && (candidate === "steps" || course === "steps") ? keys : [];
}

export function navArchetypeSuppressesNav(value: unknown): boolean {
	return toNavArchetype(value) === "none";
}

export { ARCHETYPES as NAV_ARCHETYPES };
