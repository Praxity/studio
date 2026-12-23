import type { DesignVariants } from "@praxity/grammar";
import { resolveDesignTokens } from "@praxity/shared-blocks/themes/resolve-design-tokens";
import { describe, expect, it } from "vitest";
import { ensureContrast } from "../oklch";

describe("clean course theme preset", () => {
	it("resolves the pre-validated palette through live design", () => {
		const variants = { palette: "clean" } as DesignVariants;
		expect(resolveDesignTokens(variants, "light")).toMatchObject({
			"--paper": "#ffffff",
			"--paper-2": "#f4f6f8",
			"--ink": "#18212d",
			"--ink-2": "#414a54",
			"--line": "#78808a",
			"--accent": "#294c78",
			"--praxity-color-button-background": "#294c78",
			"--praxity-color-button-text": "#ffffff",
		});
		expect(resolveDesignTokens(variants, "dark")).toMatchObject({
			"--paper": "#121417",
			"--paper-2": "#1c2025",
			"--ink": "#eceef0",
			"--ink-2": "#ccd2d9",
			"--line": "#78828e",
			"--accent": "#c9dff8",
			"--praxity-color-button-background": "#c9dff8",
			"--praxity-color-button-text": "#121417",
		});
	});

	it("resolves the saved Standard alias", () => {
		const variants = { palette: "standard" } as DesignVariants;
		expect(resolveDesignTokens(variants, "light")["--accent"]).toBe("#294c78");
		expect(resolveDesignTokens(variants, "dark")["--accent"]).toBe("#c9dff8");
	});

	it("resolves the saved Waves alias", () => {
		const variants = { palette: "waves" } as DesignVariants;
		expect(resolveDesignTokens(variants, "light")["--accent"]).toBe("#294c78");
		expect(resolveDesignTokens(variants, "dark")["--accent"]).toBe("#c9dff8");
	});

	it("keeps text at WCAG AA and the accent at UI contrast in both modes", () => {
		const variants = { palette: "clean" } as DesignVariants;

		for (const [mode, palette] of [
			["light", resolveDesignTokens(variants, "light")],
			["dark", resolveDesignTokens(variants, "dark")],
		] as const) {
			const pairs = [
				["text", "text", "background", 4.5],
				["muted text", "text-muted", "background", 4.5],
				["accent", "accent", "background", 3],
				["button text", "button-text", "button-background", 4.5],
			] as const;

			for (const [token, foregroundName, backgroundName, minimum] of pairs) {
				const foreground = palette[`--praxity-color-${foregroundName}`];
				const background = palette[`--praxity-color-${backgroundName}`];
				expect(foreground, `${mode} ${token} token`).toBeDefined();
				if (!foreground) continue;
				expect(
					ensureContrast(foreground, background).wcagRatio,
					`${mode} ${token} contrast`,
				).toBeGreaterThanOrEqual(minimum);
			}
		}
	});
});
