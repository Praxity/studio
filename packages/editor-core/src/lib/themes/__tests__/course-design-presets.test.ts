import { type DesignVariants, readLesson } from "@praxity/grammar";
import { READING_PALETTES } from "@praxity/shared-blocks/themes/reading-palettes";
import { resolveDesignTokens } from "@praxity/shared-blocks/themes/resolve-design-tokens";
import { describe, expect, it } from "vitest";

function ratio(first: string, second: string): number {
	const luminance = (hex: string) => {
		const channels = [1, 3, 5]
			.map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
			.map((channel) =>
				channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
			);
		return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
	};
	const a = luminance(first);
	const b = luminance(second);
	return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const ids = ["ink", "forest", "plum", "clay", "clear"];

describe("course palette and pairing", () => {
	it("preserves a legacy custom paper seed at the export interface", () => {
		expect(
			resolveDesignTokens({ palette: "custom", colorBackground: "#fefbf7" } as never, "light")[
				"--paper"
			],
		).toBe("#fefbf7");
	});
	it("offers exactly Ink, Forest, Plum, Clay and Clear", () => {
		expect(Object.keys(READING_PALETTES)).toEqual(ids);
	});
	for (const id of ids)
		for (const mode of ["light", "dark"] as const) {
			it(`${id} ${mode} has reading contrast and a single accent`, () => {
				const palettes = READING_PALETTES as unknown as Record<
					string,
					Record<string, Record<string, string>>
				>;
				const palette = palettes[id]?.[mode];
				expect(palette, `missing ${id} ${mode}`).toBeDefined();
				if (!palette) throw new Error(`Missing ${id} ${mode}`);
				expect(ratio(palette.colorText, palette.colorBackground)).toBeGreaterThanOrEqual(12);
				expect(ratio(palette.colorTextMuted, palette.colorBackground)).toBeGreaterThanOrEqual(7);
				expect(ratio(palette.colorBorder, palette.colorBackground)).toBeGreaterThanOrEqual(3);
				expect(ratio(palette.colorAccent, palette.colorBackground)).toBeGreaterThanOrEqual(
					id === "clay" ? 6 : 4.5,
				);
				expect(ratio(palette.colorButtonText, palette.colorAccent)).toBeGreaterThanOrEqual(4.5);
				for (const role of ["colorSuccess", "colorError", "colorWarning"])
					expect(ratio(palette[role], palette.colorBackground), role).toBeGreaterThanOrEqual(4.5);
				const tokens = resolveDesignTokens({ palette: id } as DesignVariants, mode);
				for (const [role, floor] of [
					["--ink", 12],
					["--ink-2", 7],
					["--line", 3],
					["--accent", id === "clay" ? 6 : 4.5],
				] as const)
					expect(ratio(tokens[role], tokens["--paper"]), role).toBeGreaterThanOrEqual(floor);
				expect(tokens["--praxity-color-button-background"]).toBe(tokens["--accent"]);
				expect(tokens["--praxity-font-family"]).toBe("'Source Sans 3', sans-serif");
				expect(tokens["--praxity-font-heading"]).toBe("'Source Sans 3', sans-serif");
			});
		}
	it.each([
		["standard", "ink"],
		["waves", "ink"],
		["clean", "ink"],
		["minimal", "ink"],
		["grove", "forest"],
		["bauhaus", "forest"],
		["blueprint", "forest"],
		["marquee", "plum"],
		["darkroom", "plum"],
		["bold", "plum"],
		["campfire", "clay"],
		["dunes", "clay"],
	])("maps saved %s to %s", (old, id) => {
		expect(
			readLesson(`---\ndesign:\n  palette: ${old}\n---\n# Course`).frontmatter.design?.palette,
		).toBe(id);
	});
	it("migrates stored preset defaults before replacing the saved ID", () => {
		const legacy = {
			palette: "darkroom",
			colorMode: "light",
			colorBackgroundLight: "#faf5fc",
			colorBackgroundDark: "#211a2c",
			colorBackground: "#faf5fc",
			colorAccent: "#523069",
		};
		const design = readLesson(`---\ndesign: ${JSON.stringify(legacy)}\n---\n# Course`).frontmatter
			.design;
		expect(design?.palette).toBe("plum");
		expect(design?.colorBackgroundLight).toBe("#ffffff");
		expect(design?.colorBackgroundDark).toBe("#121417");
		expect(design?.colorAccent).toBe("#633655");
		const published = resolveDesignTokens(legacy as never, "light");
		expect(published["--paper"]).toBe("#ffffff");
		expect(published["--accent"]).toBe("#633655");
	});
	it("preserves authored colours on legacy and current presets", () => {
		for (const palette of ["darkroom", "plum", "custom", "__proto__", "constructor"]) {
			const design = {
				palette,
				colorAccent: "#2b5577",
				colorBackgroundLight: "#fefbf7",
				colorBackgroundDark: "#121212",
			} as DesignVariants;
			const light = resolveDesignTokens(design, "light");
			expect(light["--accent"]).toBe("#2b5577");
			expect(light["--paper"]).toBe("#fefbf7");
			expect(resolveDesignTokens(design, "dark")["--paper"]).toBe("#121212");
		}
	});
	it("keeps custom accent and paper while adopting the course pairing", () => {
		const tokens = resolveDesignTokens(
			{
				palette: "custom",
				colorAccent: "#2b5577",
				colorBackgroundLight: "#fefbf7",
				colorBackgroundDark: "#121212",
				typography: {
					body: { fontFamily: ["Inter", "sans-serif"] },
					headings: { fontFamily: ["Merriweather", "serif"] },
				},
			} as DesignVariants,
			"light",
		);
		expect(tokens["--accent"]).toBe("#2b5577");
		expect(tokens["--paper"]).toBe("#fefbf7");
		expect(tokens["--praxity-font-family"]).toBe("'Source Sans 3', sans-serif");
	});
});
