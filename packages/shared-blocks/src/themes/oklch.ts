import { contrastRatioFromLuminances, linearRgbLuminance, srgbToLinear } from "../color-math";
import { normalizeHex } from "./color-utils";

export interface ContrastCompliance {
	wcagRatio: number;
	apcaLc: number;
	passesBody: boolean;
	passesLarge: boolean;
	passesUI: boolean;
}

const APCA = {
	mainTRC: 2.4,
	r: 0.2126729,
	g: 0.7151522,
	b: 0.072175,
	normBG: 0.56,
	normTXT: 0.57,
	revTXT: 0.62,
	revBG: 0.65,
	blkThrs: 0.022,
	blkClmp: Math.SQRT2,
	scaleBoW: 1.14,
	scaleWoB: 1.14,
	loBoWoffset: 0.027,
	loWoBoffset: 0.027,
	deltaYmin: 0.0005,
	loClip: 0.1,
};

const BODY_WCAG_RATIO = 4.5;
const LARGE_WCAG_RATIO = 3;
const UI_WCAG_RATIO = 3;
const BODY_APCA_LC = 75;
const LARGE_APCA_LC = 60;
const UI_APCA_LC = 45;

function hexToSrgb(hex: string): [number, number, number] | null {
	const normalized = normalizeHex(hex);
	if (!normalized) return null;

	const value = normalized.slice(1);
	const r = Number.parseInt(value.slice(0, 2), 16) / 255;
	const g = Number.parseInt(value.slice(2, 4), 16) / 255;
	const b = Number.parseInt(value.slice(4, 6), 16) / 255;
	return [r, g, b];
}

export function srgbToWcagLuminance(hex: string): number | null {
	const rgb = hexToSrgb(hex);
	if (!rgb) return null;

	const [r, g, b] = rgb.map(srgbToLinear);
	return linearRgbLuminance(r, g, b);
}

function srgbToApcaY(hex: string): number | null {
	const rgb = hexToSrgb(hex);
	if (!rgb) return null;

	return (
		APCA.r * rgb[0] ** APCA.mainTRC +
		APCA.g * rgb[1] ** APCA.mainTRC +
		APCA.b * rgb[2] ** APCA.mainTRC
	);
}

function apcaContrastFromY(textY: number, backgroundY: number): number {
	if (
		!Number.isFinite(textY) ||
		!Number.isFinite(backgroundY) ||
		Math.min(textY, backgroundY) < 0 ||
		Math.max(textY, backgroundY) > 1.1
	) {
		return 0;
	}

	const clampedTextY =
		textY > APCA.blkThrs ? textY : textY + (APCA.blkThrs - textY) ** APCA.blkClmp;
	const clampedBackgroundY =
		backgroundY > APCA.blkThrs
			? backgroundY
			: backgroundY + (APCA.blkThrs - backgroundY) ** APCA.blkClmp;

	if (Math.abs(clampedBackgroundY - clampedTextY) < APCA.deltaYmin) {
		return 0;
	}

	if (clampedBackgroundY > clampedTextY) {
		const sapc = (clampedBackgroundY ** APCA.normBG - clampedTextY ** APCA.normTXT) * APCA.scaleBoW;
		return sapc < APCA.loClip ? 0 : (sapc - APCA.loBoWoffset) * 100;
	}

	const sapc = (clampedBackgroundY ** APCA.revBG - clampedTextY ** APCA.revTXT) * APCA.scaleWoB;
	return sapc > -APCA.loClip ? 0 : (sapc + APCA.loWoBoffset) * 100;
}

export function ensureContrast(fg: string, bg: string): ContrastCompliance {
	const foregroundY = srgbToApcaY(fg);
	const backgroundY = srgbToApcaY(bg);
	const foregroundLuminance = srgbToWcagLuminance(fg);
	const backgroundLuminance = srgbToWcagLuminance(bg);

	if (
		foregroundY === null ||
		backgroundY === null ||
		foregroundLuminance === null ||
		backgroundLuminance === null
	) {
		return {
			wcagRatio: 0,
			apcaLc: 0,
			passesBody: false,
			passesLarge: false,
			passesUI: false,
		};
	}

	const wcagRatio = contrastRatioFromLuminances(foregroundLuminance, backgroundLuminance);
	const apcaLc = apcaContrastFromY(foregroundY, backgroundY);
	const absoluteLc = Math.abs(apcaLc);

	return {
		wcagRatio,
		apcaLc,
		passesBody: wcagRatio >= BODY_WCAG_RATIO && absoluteLc >= BODY_APCA_LC,
		passesLarge: wcagRatio >= LARGE_WCAG_RATIO && absoluteLc >= LARGE_APCA_LC,
		passesUI: wcagRatio >= UI_WCAG_RATIO && absoluteLc >= UI_APCA_LC,
	};
}
