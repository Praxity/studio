import { type DeckDesign, type DesignVariants, getNavPreset } from "@praxity/grammar";

export function presentationDefaults(
	guided: boolean,
	currentDeck: DeckDesign,
): Partial<DesignVariants> {
	const archetype = guided ? "slides" : "steps";
	return {
		...getNavPreset(archetype),
		navArchetype: archetype,
		navArchetypeBase: undefined,
		navTopBar: true,
		navCourseTitle: true,
		navLessonTitles: true,
		...(guided
			? {
					deck: {
						...currentDeck,
						preset: "compact",
						outline: true,
						outlineDetail: "moduleLinks",
						initialPanel: "closed",
						slideCounter: true,
					} as DeckDesign,
				}
			: {}),
	};
}
