import { ensureContrastAll, luminance } from "@praxity/shared-blocks/color-math";

const NORMAL_TEXT_RATIO = 4.5;
const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;

type ColorShades = {
	accent?: string[];
	success?: string[];
	error?: string[];
	warning?: string[];
};

function asHex(value: string | undefined): string | undefined {
	return value && HEX_PATTERN.test(value) ? value : undefined;
}

export function enforceColorShadeTextContrast(
	shades: ColorShades,
	background: string,
	colorMode: "light" | "dark" | "auto" = "light",
): ColorShades {
	if (!asHex(background)) return shades;
	const textShadeIndexes = colorMode === "light" ? [6] : [4, 6];
	const corrected: ColorShades = {};

	for (const [role, palette] of Object.entries(shades) as Array<
		[keyof ColorShades, string[] | undefined]
	>) {
		if (!palette) continue;
		const next = [...palette];
		for (const index of textShadeIndexes) {
			const shade = asHex(next[index]);
			if (!shade) continue;
			const surfaces = [background];
			if (role !== "accent" && luminance(background) > 0.5) {
				const tint = asHex(next[0]);
				if (tint) surfaces.push(tint);
			}
			next[index] = ensureContrastAll(shade, NORMAL_TEXT_RATIO, ...surfaces);
		}
		corrected[role] = next;
	}
	return corrected;
}
