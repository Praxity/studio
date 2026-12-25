import { contrastRatioFromLuminances, linearRgbLuminance, srgbToLinear } from "../color-math";

export function parseHex(hex: string): [number, number, number] | null {
	const cleaned = hex.replace("#", "");
	if (cleaned.length === 3) {
		return [
			Number.parseInt(cleaned[0] + cleaned[0], 16),
			Number.parseInt(cleaned[1] + cleaned[1], 16),
			Number.parseInt(cleaned[2] + cleaned[2], 16),
		];
	}
	if (cleaned.length === 6 || cleaned.length === 8) {
		const r = Number.parseInt(cleaned.slice(0, 2), 16);
		const g = Number.parseInt(cleaned.slice(2, 4), 16);
		const b = Number.parseInt(cleaned.slice(4, 6), 16);
		if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
		return [r, g, b];
	}
	return null;
}

function relativeLuminance(rgb: [number, number, number]): number {
	const [r, g, b] = rgb.map((channel) => srgbToLinear(channel / 255));
	return linearRgbLuminance(r, g, b);
}

export function getContrastRatio(fg: string, bg: string): number | null {
	const fgRgb = parseHex(fg);
	const bgRgb = parseHex(bg);
	if (!fgRgb || !bgRgb) return null;
	const lum1 = relativeLuminance(fgRgb);
	const lum2 = relativeLuminance(bgRgb);
	return contrastRatioFromLuminances(lum1, lum2);
}

export function relativeLuminanceFromHex(hex: string): number {
	const rgb = parseHex(hex);
	if (!rgb) return 0;
	return relativeLuminance(rgb);
}
