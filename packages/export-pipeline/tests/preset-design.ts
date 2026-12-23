import { type DesignVariants, READING_PALETTES } from "@praxity/grammar";

export type PresetId = keyof typeof READING_PALETTES;

export function presetDesign(
	palette: PresetId,
	colorMode: DesignVariants["colorMode"],
): DesignVariants {
	return {
		palette,
		colorMode,
		navArchetype: "steps",
		...(palette === "clear" ? { typography: { pairing: "clear" } } : {}),
	} as DesignVariants;
}

export function designWithInkAccent(dark: boolean): DesignVariants {
	return {
		...presetDesign(dark ? "clay" : "ink", dark ? "dark" : "light"),
		colorAccent: READING_PALETTES.ink.light.colorAccent,
		colorBackgroundLight: READING_PALETTES.ink.light.colorBackground,
	};
}
