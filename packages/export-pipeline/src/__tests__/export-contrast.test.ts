import { contrastRatio } from "@praxity/shared-blocks/color-math";
import { describe, expect, it } from "vitest";
import { extractDesktopDesignFromFrontmatter } from "../desktop-design.ts";
import type { CourseConfig } from "../html-gen.ts";
import { generateCourseCss, generateHtmlPage, resolveCourseColorTokens } from "../html-gen.ts";

const BACKGROUND = "#faf9f7";

function renderAuditedTheme(
	overrides: {
		cssVars?: Record<string, string>;
		theme?: Record<string, string>;
		colorMode?: CourseConfig["colorMode"];
	} = {},
): string {
	const config: CourseConfig = {
		id: "contrast-course",
		title: "Contrast course",
		sourceLocale: "en",
		totalPages: 1,
		pages: [
			{
				id: "page-1",
				title: "Contrast",
				blocks: [{ id: "copy", type: "text", data: { content: "Contrast" } }],
			},
		],
		navigationStyle: "slides",
		cssVars: {
			"--praxity-color-background": BACKGROUND,
			"--praxity-color-surface": BACKGROUND,
			"--praxity-color-background-alt": "#edebe8",
			"--praxity-color-text": "#1e293b",
			"--praxity-color-text-light": "#6f7680",
			"--praxity-color-text-muted": "#818791",
			"--praxity-color-focus": "#4269d0",
			"--praxity-color-accent": "#4269d0",
			"--praxity-color-button-background": "#4269d0",
			"--praxity-color-button-text": "#ffffff",
			"--praxity-color-success": "#2b8a3e",
			"--praxity-color-error": "#c53030",
			"--praxity-color-warning": "#b45309",
			...overrides.cssVars,
		},
		theme: {
			colorBackground: BACKGROUND,
			colorText: "#1e293b",
			colorAccent: "#4269d0",
			colorSuccess: "#2b8a3e",
			colorError: "#c53030",
			colorWarning: "#b45309",
			...overrides.theme,
		},
		colorMode: overrides.colorMode ?? "light",
	};

	const html = generateHtmlPage({
		config,
		page: config.pages[0],
		index: 0,
		currentSlug: "contrast",
		slugList: [{ pageId: "page-1", slug: "contrast", title: "Contrast" }],
		slugMap: new Map([["page-1", "contrast"]]),
		islandAssets: {
			loaderFilename: "island-loader.js",
			islandFilenames: { nav: "island-nav.js" },
		},
	});
	return `${generateCourseCss(config)}\n${html}`;
}

function emittedCssVar(html: string, name: string): string {
	const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const match = html.match(new RegExp(`${escapedName}:\\s*(#[0-9a-fA-F]{6});`));
	expect(match, `expected ${name} in emitted :root variables`).not.toBeNull();
	return match?.[1] ?? "";
}

function emittedColorShades(html: string): Record<string, string[]> {
	const match = html.match(
		/<script id="praxity-config" type="application\/json">([\s\S]*?)<\/script>/,
	);
	expect(match).not.toBeNull();
	const config = JSON.parse(match?.[1] ?? "{}") as { colorShades?: Record<string, string[]> };
	expect(config.colorShades).toBeDefined();
	return config.colorShades ?? {};
}

describe("export text-role contrast floor", () => {
	it("emits an sRGB fallback for every callout tint", () => {
		const { cssVars } = extractDesktopDesignFromFrontmatter({});
		const html = renderAuditedTheme({ cssVars });
		for (const tone of ["note", "info", "warning", "success", "tip"]) {
			for (const emphasis of ["low", "high"]) {
				expect(emittedCssVar(html, `--praxity-color-callout-${tone}-${emphasis}`)).toMatch(
					/^#[0-9a-f]{6}$/i,
				);
			}
		}
	});

	it('keeps the Assessment "Correct" label at 4.5:1 after OKLCH ramp generation', () => {
		const html = renderAuditedTheme();
		const background = emittedCssVar(html, "--praxity-color-background");
		const successShades = emittedColorShades(html).success;
		const successText = successShades?.[6];
		expect(successText).toBeDefined();
		expect(contrastRatio(successText ?? "", background)).toBeGreaterThanOrEqual(4.5);
		expect(contrastRatio(successText ?? "", successShades?.[0] ?? "")).toBeGreaterThanOrEqual(4.5);
	});

	it("emits a skip-link foreground that clears the focus background", () => {
		const html = renderAuditedTheme();
		const foreground = emittedCssVar(html, "--praxity-color-focus-text");
		const background = emittedCssVar(html, "--praxity-color-focus");
		expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
	});

	it("makes the Diagram fallback text-muted role readable", () => {
		const html = renderAuditedTheme({
			cssVars: { "--praxity-color-text-muted": "#7f858e" },
		});
		const foreground = emittedCssVar(html, "--praxity-color-text-muted");
		const background = emittedCssVar(html, "--praxity-color-background");
		expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
	});

	it("corrects the raw alpha-blended text-muted token", () => {
		const html = renderAuditedTheme();
		const foreground = emittedCssVar(html, "--praxity-color-text-muted");
		const background = emittedCssVar(html, "--praxity-color-background");
		expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
	});

	it("preserves the author's accent fill while its derived text role clears 4.5:1", () => {
		const brand = "#e63946";
		const html = renderAuditedTheme({
			cssVars: { "--praxity-color-accent": brand },
		});
		const background = emittedCssVar(html, "--praxity-color-background");
		const accent = emittedCssVar(html, "--praxity-color-accent");
		const accentText = emittedCssVar(html, "--praxity-color-accent-text");

		expect(accent).not.toBe(brand);
		expect(contrastRatio(accent, background)).toBeGreaterThanOrEqual(4.5);
		expect(contrastRatio(accentText, background)).toBeGreaterThanOrEqual(4.5);
	});

	it("splits all dual-role brand and status tokens from their corrected text roles", () => {
		const brand = "#f4dfe2";
		const html = renderAuditedTheme({
			cssVars: {
				"--praxity-color-accent": brand,
				"--praxity-color-success": brand,
				"--praxity-color-error": brand,
				"--praxity-color-warning": brand,
			},
			theme: {
				colorAccent: brand,
				colorSuccess: brand,
				colorError: brand,
				colorWarning: brand,
			},
		});
		const background = emittedCssVar(html, "--praxity-color-background");
		const successText = emittedColorShades(html).success?.[6];

		for (const role of ["accent", "success", "error", "warning"]) {
			expect(
				contrastRatio(emittedCssVar(html, `--praxity-color-${role}`), background),
			).toBeGreaterThanOrEqual(4.5);
			expect(
				contrastRatio(emittedCssVar(html, `--praxity-color-${role}-text`), background),
			).toBeGreaterThanOrEqual(4.5);
		}
		expect(successText).toBeDefined();
		expect(contrastRatio(successText ?? "", background)).toBeGreaterThanOrEqual(4.5);
	});
});

describe("secondary text and borders in exports", () => {
	const root = (design: Record<string, unknown>) =>
		resolveCourseColorTokens(extractDesktopDesignFromFrontmatter({ design } as never)).root;

	it("keep the palette's colours when only the legacy page colour is set", () => {
		const tokens = root({ palette: "ink", colorBackground: "#e8dcc0" });
		expect(tokens["--ink-2"]).toBe("#414a54");
		expect(tokens["--line"]).toBe("#78808a");
	});

	it("take a tint of the text colour the author set", () => {
		const tokens = root({ colorBackgroundLight: "#fbf5ea", colorText: "#2b1a3d" });
		expect(tokens["--ink-2"]).toBe("#63556c");
		expect(tokens["--line"]).toBe("#8f8390");
	});
});
