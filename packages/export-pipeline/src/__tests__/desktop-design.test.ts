import { contrastRatio } from "@praxity/shared-blocks/color-math";
import { describe, expect, it } from "vitest";
import { extractDesktopDesignFromFrontmatter } from "../desktop-design.ts";
import { generateCourseCss } from "../html-gen.ts";

describe("reading preferences", () => {
	it("honours showA11yPill without any other navigation setting", () => {
		const exported = extractDesktopDesignFromFrontmatter({
			design: { showA11yPill: false } as never,
		});
		expect(exported.navToggles?.showA11yPill).toBe(false);
	});
});

describe("desktop design colours", () => {
	it.each(["light", "dark", "auto"] as const)(
		"preserves the persisted Book pairing in published %s CSS",
		(colorMode) => {
			const exported = extractDesktopDesignFromFrontmatter({
				design: { typography: { pairing: "book" }, colorMode } as never,
			});
			expect(generateCourseCss(exported)).toContain(
				"--praxity-font-heading: 'Source Serif 4', serif;",
			);
		},
	);

	it("retains the preset ID and quiet paper at the published CSS boundary", () => {
		const exported = extractDesktopDesignFromFrontmatter({
			design: { palette: "clay" } as never,
		});
		expect(exported.theme?.palette).toBe("clay");
		expect(generateCourseCss(exported)).toContain("--paper-2: #f4f6f8");
	});

	it("retires persisted bands, texture and image treatments", () => {
		const exported = extractDesktopDesignFromFrontmatter({
			design: {
				palette: "darkroom",
				sectionRhythmMode: "alternate",
				sectionDarkBackground: "#211a2c",
				backgroundTexture: "grain",
				imageStyle: "grayscale",
				imageHoverEffect: "lift",
				imageEffectsAuto: true,
				imageEffects: { grain: { intensity: 25 } },
			} as never,
		});
		expect(exported).toMatchObject({
			sectionRhythm: "uniform",
			texture: "none",
			dividerStyle: "none",
			defaultImageTreatment: "none",
			imageHoverEffect: "none",
			imageEffectsAuto: false,
		});
		expect(exported.imageEffects).toBeUndefined();
	});
	it("keeps a dark-only logo available after uploading it or removing the light logo", () => {
		expect(
			extractDesktopDesignFromFrontmatter({
				design: {
					brand: { logoUrl: undefined, logoDarkUrl: "/assets/dark.svg", logoPlacement: "header" },
				} as never,
			}).brandLogo,
		).toEqual({ url: "/assets/dark.svg", darkUrl: "/assets/dark.svg", placement: "header" });
	});
	it("carries local branding settings and honors hidden placement", () => {
		const brand = {
			logoUrl: "/assets/logo.svg",
			logoDarkUrl: "/assets/dark.svg",
			logoPlacement: "center",
			logoScope: "title-only",
		};
		expect(extractDesktopDesignFromFrontmatter({ design: { brand } as never }).brandLogo).toEqual({
			url: brand.logoUrl,
			darkUrl: brand.logoDarkUrl,
			placement: "header",
		});
		expect(
			extractDesktopDesignFromFrontmatter({
				design: { brand: { ...brand, logoPlacement: "hidden" } } as never,
			}).brandLogo,
		).toBeUndefined();
	});

	it.each(["sidebar", "header"] as const)("preserves %s logo placement", (placement) => {
		expect(
			extractDesktopDesignFromFrontmatter({
				design: { brand: { logoUrl: "/assets/logo.svg", logoPlacement: placement } } as never,
			}).brandLogo?.placement,
		).toBe(placement);
	});

	it.each(["#dc2626", "oklch(57.7% 0.215 27.3)"])("normalizes %s for export", (colorAccent) => {
		const exported = extractDesktopDesignFromFrontmatter({ design: { colorAccent } as never });
		expect(exported.cssVars?.["--praxity-color-accent"]).toBe("#db2526");
	});

	it("falls back to the default accent when persisted colour input is malformed", () => {
		const exported = extractDesktopDesignFromFrontmatter({
			design: { colorAccent: "oklch(broken)" } as never,
		});
		expect(exported.cssVars?.["--praxity-color-accent"]).toBe("#294c78");
	});

	it("exports separate compliant status colours for light and dark backgrounds", () => {
		const design = {
			colorBackgroundLight: "#ffffff",
			colorBackgroundDark: "#111827",
			colorSuccessOnLight: "#b7e4c7",
			colorSuccessOnDark: "#14532d",
			colorErrorOnLight: "#fecaca",
			colorErrorOnDark: "#7f1d1d",
			colorWarningOnLight: "#fde68a",
			colorWarningOnDark: "#78350f",
		};
		const lightVars = extractDesktopDesignFromFrontmatter({
			design: { ...design, colorMode: "light" } as never,
		}).cssVars;
		const darkVars = extractDesktopDesignFromFrontmatter({
			design: { ...design, colorMode: "dark" } as never,
		}).cssVars;

		for (const name of ["success", "error", "warning"] as const) {
			const light = lightVars?.[`--praxity-color-${name}-on-light`] ?? "";
			const dark = darkVars?.[`--praxity-color-${name}-on-dark`] ?? "";
			expect(contrastRatio(light, "#ffffff")).toBeGreaterThanOrEqual(4.5);
			expect(contrastRatio(dark, "#111827")).toBeGreaterThanOrEqual(4.5);
			expect(light).not.toBe(dark);
		}
	});
});

it("gives a lesson without a design block one page per step", () => {
	expect(extractDesktopDesignFromFrontmatter({}).navigationStyle).toBe("steps");
});

it("fills navigation controls from the layout a course sets", () => {
	const slides = extractDesktopDesignFromFrontmatter({
		design: { palette: "clean", navArchetype: "slides" } as never,
	});
	expect(slides.navigationStyle).toBe("slides");
	expect(slides.navToggles?.navProgressStyle).toBe("dots");
	const custom = extractDesktopDesignFromFrontmatter({
		design: { navArchetype: "custom", navLayout: "bottomBar" } as never,
	});
	expect(custom.navigationStyle).toBe("bottomBar");
	expect(custom.navToggles?.navBreadcrumbs).toBe(true);
});

it.each([
	["zoom", "zoom"],
	["spin", "none"],
])("publishes the Card transition %s as %s", (slideTransition, published) => {
	expect(
		extractDesktopDesignFromFrontmatter({ design: { slideTransition } as never }).slideTransition,
	).toBe(published);
});

it("extracts deck settings independently of standard navigation presets", () => {
	const deck = {
		preset: "custom",
		initialPanel: "transcript",
		outline: false,
		outlineDetail: "moduleLinks",
		slideCounter: false,
		followNarration: false,
		autoAdvance: false,
	} as const;
	for (const navArchetype of ["sidebar", "slides", "minimal"]) {
		expect(
			extractDesktopDesignFromFrontmatter({ design: { deck, navArchetype } as never }).deckDesign,
		).toEqual({ ...deck, sequentialLessons: false });
		expect(
			extractDesktopDesignFromFrontmatter({
				design: { deck: { ...deck, sequentialLessons: true }, navArchetype } as never,
			}).deckDesign,
		).toEqual({ ...deck, sequentialLessons: true });
	}
	expect(extractDesktopDesignFromFrontmatter({}).deckDesign).toMatchObject({
		outline: true,
		outlineDetail: "moduleLinks",
		initialPanel: "closed",
		slideCounter: true,
		followNarration: true,
		autoAdvance: false,
		sequentialLessons: false,
	});
});
