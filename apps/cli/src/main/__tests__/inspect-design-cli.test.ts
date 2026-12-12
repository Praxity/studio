import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { afterEach, expect, it, vi } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import { runPraxityCli } from "../cli";
import { exportProject } from "../export/export-project";

const runtime = { appVersion: "test", exportAssetsDir: "unused" };
const roots: string[] = [];
afterEach(async () => {
	vi.restoreAllMocks();
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const COURSE = `title: Harbour Safety
locale: en
lessons: [intro.prax, drills.prax]
design:
  palette: ink
  colorMode: auto
  colorBackgroundLight: "#fffdf5"
  colorText: "#6b7280"
  colorAccent: "#ffd400"
  colorSuccess: "#285039"
  colorError: "#nope"
  colorButtonBackground: "#ff0000"
  colorButtonText: "#00ff00"
  colorSecondary: "#0f766e"
  colorTertiary: not-a-colour
  borderRadius: 13
  typography:
    pairing: book
    body:
      fontFamily: [Comic Sans MS]
  motionEntrance: fade
`;
const INTRO = `---
title: Welcome
design:
  colorBackgroundDark: "#10151c"
---

# Welcome

::: choice Which exit is safe? {level=2}
(x) The marked exit
( ) The loading dock
:::
`;
const DRILLS = `---
title: Drills
design:
  colorAccent: "#0055ff"
  typography:
    pairing: clear
  motionEntrance: slide
---

# Drills

Walk to the marked exit.
`;
const PLAIN_INTRO = `---
title: Welcome
---

# Welcome

Walk to the marked exit.
`;

async function course(manifest = COURSE, intro = INTRO, drills = DRILLS) {
	const root = await mkdtemp(join(tmpdir(), "inspect-design-"));
	roots.push(root);
	await writeFile(join(root, "course.yaml"), manifest);
	await writeFile(join(root, "intro.prax"), intro);
	await writeFile(join(root, "drills.prax"), drills);
	await persistFixtureIdentity(root);
	return root;
}

function manifest(design: string, extra = "") {
	return `title: Harbour Safety\nlocale: en\nlessons: [intro.prax, drills.prax]\n${extra}design:\n${design
		.trim()
		.split("\n")
		.map((line) => `  ${line}`)
		.join("\n")}\n`;
}

async function snapshot(root: string): Promise<Record<string, string>> {
	const files: Record<string, string> = {};
	const walk = async (dir: string) => {
		for (const entry of await readdir(dir, { withFileTypes: true })) {
			const full = join(dir, entry.name);
			if (entry.isDirectory()) await walk(full);
			else
				files[relative(root, full)] = `${(await stat(full)).mtimeMs}:${createHash("sha256")
					.update(await readFile(full))
					.digest("hex")}`;
		}
	};
	await walk(root);
	return files;
}

async function inspectDesign(root: string, ...options: string[]) {
	const result = await runPraxityCli(["inspect", root, "--design", ...options], runtime);
	expect(result.exitCode, result.stderr || result.stdout).toBe(0);
	return result;
}

async function report(root: string, ...options: string[]) {
	return JSON.parse((await inspectDesign(root, "--json", ...options)).stdout);
}

type Report = {
	colorMode: string;
	colors: Array<{
		role: string;
		modes: Array<{
			mode: "light" | "dark";
			settings: Array<{ path: string; status: string }>;
			from: string | null;
			start: string;
			published: string;
			contrastAdjusted: boolean;
		}>;
	}>;
	sharedAccent: Array<Record<string, string>>;
	typography: { body: string; headings: string };
	motion: { motionEntrance: string; motionStagger: string };
};

function color(result: Report, role: string) {
	return result.colors.find((entry) => entry.role === role)?.modes ?? [];
}

async function exportedHtml(root: string) {
	const result = await exportProject({
		projectDir: root,
		exportAssetsDir: fileURLToPath(new URL("../../../resources/export-assets/", import.meta.url)),
		manifestPolicy: "read-only",
		scope: "course",
		format: "html",
		fallbackCompletionThreshold: 0.8,
		enforceAccessibility: false,
		inheritWorkspaceSettings: false,
	});
	if (!("zip" in result)) throw new Error("Expected an HTML package");
	const entries = new AdmZip(result.zip).getEntries();
	const read = (suffix: string) =>
		entries
			.filter((entry) => entry.entryName.endsWith(suffix))
			.map((entry) => [entry.entryName, entry.getData().toString("utf8")] as const);
	return {
		css: read(".css")
			.map(([, text]) => text)
			.join("\n"),
		pages: read(".html"),
	};
}

async function expectReportMatchesExport(root: string, result: Report) {
	const { css, pages } = await exportedHtml(root);
	const block = (selector: string) => {
		const start = css.indexOf(`${selector} { --`);
		expect(start, selector).toBeGreaterThanOrEqual(0);
		return css.slice(start, css.indexOf("}", start));
	};
	const root_ = block(":root, :root[data-mantine-color-scheme]");
	const blocks: Record<string, string> =
		result.colorMode === "auto"
			? {
					light: root_,
					dark: block(
						":root.praxity-theme-dark, :root.praxity-theme-dark[data-mantine-color-scheme]",
					),
				}
			: { [result.colorMode]: root_ };
	if (result.colorMode !== "auto") expect(css).not.toContain(":root.praxity-theme-dark, ");
	const token = (body: string, name: string) =>
		body.match(new RegExp(`${name}: (#[0-9a-f]{6});`))?.[1];
	for (const { role, modes } of result.colors)
		for (const { mode, published } of modes)
			expect(token(blocks[mode], `--praxity-color-${role}`), `${role} ${mode}`).toBe(published);
	for (const shared of result.sharedAccent) {
		const body = blocks[shared.mode];
		for (const [name, value] of Object.entries(shared))
			if (name !== "mode")
				expect(
					token(body, `--praxity-color-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`),
					`${name} ${shared.mode}`,
				).toBe(value);
	}
	expect(css).toContain(`"${result.typography.body}"`);
	expect(css).toContain(`"${result.typography.headings}"`);
	return { css, pages };
}

const LIGHT_ACCENT = "#986e00";
const LIGHT_TEXT = "#2f3542";
const DARK_TEXT = "#cad2e1";

it("reports authored and generated colours for both modes of an auto course without network or writes", async () => {
	const root = await course();
	const before = await snapshot(root);
	const fetch = vi.spyOn(globalThis, "fetch");
	const result = await report(root);

	expect(fetch).not.toHaveBeenCalled();
	expect(await snapshot(root)).toEqual(before);
	expect(result).toMatchObject({
		ok: true,
		schema: "praxity-inspect-design/0",
		course: { title: "Harbour Safety", locale: "en" },
		sources: ["course.yaml", "intro.prax"],
		palette: "ink",
		paletteSetting: { path: "design.palette", value: "ink", file: "course.yaml", status: "used" },
		colorMode: "auto",
	});
	expect(color(result, "accent")).toEqual([
		{
			mode: "light",
			settings: [
				{ path: "design.colorAccent", value: "#ffd400", file: "course.yaml", status: "used" },
			],
			from: "design.colorAccent",
			start: "#ffd400",
			published: LIGHT_ACCENT,
			contrastAdjusted: true,
		},
		{
			mode: "dark",
			settings: [
				{ path: "design.colorAccent", value: "#ffd400", file: "course.yaml", status: "used" },
			],
			from: "design.colorAccent",
			start: "#ffd400",
			published: "#ffd400",
			contrastAdjusted: false,
		},
	]);
	expect(color(result, "text")).toEqual([
		expect.objectContaining({
			mode: "light",
			from: "design.colorText",
			start: "#6b7280",
			published: LIGHT_TEXT,
			contrastAdjusted: true,
		}),
		expect.objectContaining({
			mode: "dark",
			from: "design.colorText",
			start: "#6b7280",
			published: DARK_TEXT,
			contrastAdjusted: true,
		}),
	]);
	expect(color(result, "background")).toEqual([
		{
			mode: "light",
			settings: [
				{
					path: "design.colorBackgroundLight",
					value: "#fffdf5",
					file: "course.yaml",
					status: "used",
				},
			],
			from: "design.colorBackgroundLight",
			start: "#fffdf5",
			published: "#fffdf5",
			contrastAdjusted: false,
		},
		{
			mode: "dark",
			settings: [
				{
					path: "design.colorBackgroundDark",
					value: "#10151c",
					file: "intro.prax",
					status: "used",
				},
			],
			from: "design.colorBackgroundDark",
			start: "#10151c",
			published: "#10151c",
			contrastAdjusted: false,
		},
	]);
	expect(color(result, "success")).toEqual([
		{
			mode: "light",
			settings: [
				{
					path: "design.colorSuccess",
					value: "#285039",
					file: "course.yaml",
					status: "paletteValue",
				},
			],
			from: null,
			start: "#285039",
			published: "#285039",
			contrastAdjusted: false,
		},
		{
			mode: "dark",
			settings: [
				{
					path: "design.colorSuccess",
					value: "#285039",
					file: "course.yaml",
					status: "paletteValue",
				},
			],
			from: null,
			start: "#9ee1ab",
			published: "#9ee1ab",
			contrastAdjusted: false,
		},
	]);
	expect(color(result, "error")).toEqual([
		expect.objectContaining({
			mode: "light",
			settings: [
				{ path: "design.colorError", value: "#nope", file: "course.yaml", status: "invalid" },
			],
			from: null,
			start: "#78343c",
		}),
		expect.objectContaining({ mode: "dark", from: null, start: "#ffbddb" }),
	]);
	expect(result.sharedAccent).toEqual([
		{
			mode: "light",
			buttonBackground: LIGHT_ACCENT,
			buttonText: "#ffffff",
			focus: LIGHT_ACCENT,
			link: LIGHT_ACCENT,
			secondary: LIGHT_ACCENT,
			tertiary: LIGHT_ACCENT,
		},
		{
			mode: "dark",
			buttonBackground: "#ffd400",
			buttonText: "#121417",
			focus: "#ffd400",
			link: "#ffd400",
			secondary: "#ffd400",
			tertiary: "#ffd400",
		},
	]);
	expect(result.noEffect).toEqual([
		{ path: "design.colorButtonBackground", value: "#ff0000", file: "course.yaml" },
		{ path: "design.colorButtonText", value: "#00ff00", file: "course.yaml" },
		{ path: "design.colorSecondary", value: "#0f766e", file: "course.yaml" },
		{ path: "design.colorTertiary", value: "not-a-colour", file: "course.yaml" },
	]);
	expect(result.typography).toEqual({
		pairing: "book",
		setting: { path: "design.typography.pairing", value: "book", file: "course.yaml" },
		body: "Source Sans 3",
		headings: "Source Serif 4",
	});
	expect(result.motion).toEqual({
		motionEntrance: "fade",
		motionStagger: "none",
		slideTransition: "none",
	});
	expect(result.customCss).toBeNull();
	expect(result.pageStyles).toEqual([]);
	expect(result.notPublished).toEqual([
		{ file: "drills.prax", path: "design.colorAccent" },
		{ file: "drills.prax", path: "design.typography" },
		{ file: "drills.prax", path: "design.motionEntrance" },
	]);
	expect(
		result.warnings.map((warning: { file: string; path: string }) => [warning.file, warning.path]),
	).toEqual([
		["course.yaml", "design.typography.body.fontFamily"],
		["course.yaml", "design.borderRadius"],
	]);
});

it("matches the colours, fonts and motion in a real HTML export", async () => {
	const root = await course();
	const result = await report(root);
	const { css, pages } = await expectReportMatchesExport(root, result);
	expect(css).not.toMatch(/#ff0000|#00ff00|#0f766e|#0055ff/i);
	expect(css).not.toContain("Comic Sans MS");
	expect(css).not.toContain("Atkinson Hyperlegible Next");
	const entrance = Object.fromEntries(
		pages
			.filter(([name]) => /welcome|drills/.test(name))
			.map(([name, html]) => [name.replace(/^.*\//, ""), html.match(/"entrance":"(\w+)"/)?.[1]]),
	);
	expect(entrance).toEqual({ "welcome.html": "fade", "drills.html": "fade" });
});

it("keeps the course motion default in the report when pages publish without scripts", async () => {
	const root = await course(
		manifest("palette: ink\nmotionEntrance: fade\nnavLayout: none"),
		PLAIN_INTRO,
	);
	const result = await report(root);
	expect(result.motion.motionEntrance).toBe("fade");
	const { pages } = await expectReportMatchesExport(root, result);
	const entrances = pages
		.filter(([name]) => /welcome|drills/.test(name))
		.map(([, html]) => html.match(/"entrance":"(\w+)"/)?.[1]);
	expect(entrances).toEqual(["none", "none"]);
	expect((await inspectDesign(root)).stdout).toContain(
		"Motion: entrance fade, stagger none, card transition none.\n  Entrance motion doesn't run on pages published without scripts, or for learners who ask for reduced motion.\n",
	);
});

it("keeps saved values before palette migration and names the substitution", async () => {
	const root = await course(
		manifest(`
palette: clean
colorAccent: "#343434"
colorButtonBackground: "#1a1a1a"
`),
		`---
title: Welcome
design:
  colorButtonText: "#fbfbfb"
  colorText: "#181818"
---

# Welcome

Walk to the marked exit.
`,
	);
	const result = await report(root);
	expect(result.palette).toBe("ink");
	expect(result.paletteSetting).toEqual({
		path: "design.palette",
		value: "clean",
		file: "course.yaml",
		status: "renamed",
	});
	expect(color(result, "accent")).toEqual([
		{
			mode: "light",
			settings: [
				{
					path: "design.colorAccent",
					value: "#343434",
					file: "course.yaml",
					status: "paletteValue",
					migratedTo: "#294c78",
				},
			],
			from: null,
			start: "#294c78",
			published: "#294c78",
			contrastAdjusted: false,
		},
	]);
	expect(color(result, "text")[0]).toMatchObject({
		settings: [
			{
				path: "design.colorText",
				value: "#181818",
				file: "intro.prax",
				status: "paletteValue",
				migratedTo: "#18212d",
			},
		],
		from: null,
		published: "#18212d",
	});
	expect(result.noEffect).toEqual([
		{ path: "design.colorButtonBackground", value: "#1a1a1a", file: "course.yaml" },
		{ path: "design.colorButtonText", value: "#fbfbfb", file: "intro.prax" },
	]);
	await expectReportMatchesExport(root, result);
	const text = (await inspectDesign(root)).stdout;
	expect(text).toContain("  design.palette clean (course.yaml) is an older name for ink.\n");
	expect(text).toContain(
		"    design.colorAccent #343434 (course.yaml) is a colour from a retired palette and becomes #294c78.\n",
	);
	expect(text).toContain(
		"design.colorButtonBackground #1a1a1a (course.yaml) has no effect. The accent is used instead.",
	);
});

it("follows the first lesson's own palette, which leaves course.yaml colours unmigrated", async () => {
	const root = await course(
		manifest(`
palette: clean
colorAccent: "#343434"
`),
		`---
title: Welcome
design:
  palette: clean
  colorButtonBackground: "#1a1a1a"
---

# Welcome

Walk to the marked exit.
`,
	);
	const result = await report(root);
	expect(result.paletteSetting).toMatchObject({ value: "clean", file: "intro.prax" });
	expect(color(result, "accent")[0]).toEqual({
		mode: "light",
		settings: [
			{ path: "design.colorAccent", value: "#343434", file: "course.yaml", status: "used" },
		],
		from: "design.colorAccent",
		start: "#343434",
		published: "#343434",
		contrastAdjusted: false,
	});
	expect(result.noEffect).toEqual([
		{ path: "design.colorButtonBackground", value: "#1a1a1a", file: "intro.prax" },
	]);
	await expectReportMatchesExport(root, result);
});

for (const legacy of ["#121417", "#fafaf7"])
	it(`reports that a legacy colorBackground ${legacy} doesn't reach an auto export`, async () => {
		const root = await course(
			manifest(`palette: ink\ncolorMode: auto\ncolorBackground: "${legacy}"`),
			PLAIN_INTRO,
		);
		const result = await report(root);
		const setting = {
			path: "design.colorBackground",
			value: legacy,
			file: "course.yaml",
			status: "notExported",
		};
		expect(color(result, "background")).toEqual([
			{
				mode: "light",
				settings: [setting],
				from: null,
				start: "#ffffff",
				published: "#ffffff",
				contrastAdjusted: false,
			},
			{
				mode: "dark",
				settings: [setting],
				from: null,
				start: "#121417",
				published: "#121417",
				contrastAdjusted: false,
			},
		]);
		expect(color(result, "text")[0]).toMatchObject({ from: null, start: "#18212d" });
		await expectReportMatchesExport(root, result);
		expect((await inspectDesign(root)).stdout).toContain(
			`  Background, light: #ffffff, the palette value.\n    design.colorBackground ${legacy} (course.yaml) isn't used by HTML or SCORM exports. Set colorBackgroundLight or colorBackgroundDark instead.\n`,
		);
	});

it("reports a fixed dark course in one mode, with legacy and mode-specific settings", async () => {
	const root = await course(
		manifest(`
palette: forest
colorMode: dark
colorBackground: "#202020"
colorText: "#333333"
colorWarning: "#7a5a00"
colorWarningOnLight: "#5a4000"
`),
		PLAIN_INTRO,
	);
	const result = await report(root);
	expect(result.colors.every(({ modes }: Report["colors"][number]) => modes.length === 1)).toBe(
		true,
	);
	expect(color(result, "background")).toEqual([
		expect.objectContaining({
			mode: "dark",
			settings: [expect.objectContaining({ status: "notExported" })],
			from: null,
			start: "#121417",
			published: "#121417",
		}),
	]);
	expect(color(result, "text")[0]).toMatchObject({
		mode: "dark",
		from: "design.colorText",
		start: "#333333",
		contrastAdjusted: true,
	});
	expect(color(result, "warning")[0]).toMatchObject({
		mode: "dark",
		settings: [
			{ path: "design.colorWarning", value: "#7a5a00", file: "course.yaml", status: "used" },
		],
		from: "design.colorWarning",
	});
	await expectReportMatchesExport(root, result);
});

it("shows rejected mode-specific colours, their fallbacks and converted oklch values", async () => {
	const root = await course(
		manifest(`
palette: clear
colorMode: auto
colorAccent: oklch(0.5 0.1 250)
colorSuccess: "#00aa00"
colorSuccessOnDark: "#nope"
colorError: "#aa0000"
colorErrorOnDark: "#ff8888"
`),
		PLAIN_INTRO,
	);
	const result = await report(root);
	expect(color(result, "accent")[0]).toEqual({
		mode: "light",
		settings: [
			{
				path: "design.colorAccent",
				value: "oklch(0.5 0.1 250)",
				file: "course.yaml",
				status: "used",
				convertedTo: "#32669a",
			},
		],
		from: "design.colorAccent",
		start: "#32669a",
		published: "#32669a",
		contrastAdjusted: false,
	});
	expect(color(result, "success")[1]).toMatchObject({
		mode: "dark",
		settings: [
			{ path: "design.colorSuccessOnDark", value: "#nope", status: "invalid" },
			{ path: "design.colorSuccess", value: "#00aa00", status: "used" },
		],
		from: "design.colorSuccess",
		start: "#00aa00",
	});
	expect(color(result, "error")).toEqual([
		expect.objectContaining({
			mode: "light",
			settings: [expect.objectContaining({ path: "design.colorError", status: "used" })],
			from: "design.colorError",
		}),
		expect.objectContaining({
			mode: "dark",
			settings: [
				expect.objectContaining({ path: "design.colorErrorOnDark", status: "used" }),
				expect.objectContaining({ path: "design.colorError", status: "overridden" }),
			],
			from: "design.colorErrorOnDark",
			start: "#ff8888",
		}),
	]);
	expect(result.typography).toEqual({
		pairing: "sans",
		setting: null,
		body: "Source Sans 3",
		headings: "Source Sans 3",
	});
	const { css } = await expectReportMatchesExport(root, result);
	expect(css).not.toContain("Atkinson Hyperlegible");
	const text = (await inspectDesign(root)).stdout;
	expect(text).toContain(
		"    design.colorAccent oklch(0.5 0.1 250) (course.yaml) becomes the sRGB colour #32669a.\n",
	);
	expect(text).toContain(
		"    design.colorSuccessOnDark #nope (course.yaml) isn't a supported colour and is ignored.\n",
	);
	expect(text).toContain(
		"  Error, dark: #ff8888, set by design.colorErrorOnDark (course.yaml).\n    design.colorError #aa0000 (course.yaml) doesn't apply in this mode because design.colorErrorOnDark is set.\n",
	);
	expect(text).toContain(
		"Fonts: Sans, because typography.pairing isn't set. Primary fonts: Source Sans 3 for body text and Source Sans 3 for headings.\n",
	);
});

it("names custom CSS, page styles and motion limits that the report doesn't apply", async () => {
	const root = await course(
		manifest(`
palette: ink
customCss: ":root { --praxity-color-accent: #ff00ff; }"
motionStagger: sequential
slideTransition: fade
`),
		PLAIN_INTRO,
		`---
title: Drills
pageStyles:
  hero:
    background: accent
---

# Drills {style=hero}

Walk to the marked exit.
`,
	);
	const result = await report(root);
	expect(result.customCss).toEqual({ path: "design.customCss", file: "course.yaml" });
	expect(result.pageStyles).toEqual(["drills.prax"]);
	const { css } = await expectReportMatchesExport(root, result);
	expect(css).toContain("--praxity-color-accent: #ff00ff;");
	const text = (await inspectDesign(root)).stdout;
	expect(text).toContain(
		"Motion: entrance none, stagger sequential, card transition fade.\n  Stagger has no effect because entrance is none.\n  The card transition applies to single-layout Card blocks that don't set their own transition.\n",
	);
	expect(text).toContain(
		"Not covered by this report\n  design.customCss (course.yaml) adds CSS after these defaults and can override them.\n  drills.prax defines named page styles, which can change the background and type size of the pages that select them.\n",
	);
	const french = (await inspectDesign(root, "--lang", "fr")).stdout;
	expect(french).toContain(
		"Hors de ce rapport\n  design.customCss (course.yaml) ajoute du CSS après ces valeurs par défaut et peut les remplacer.\n",
	);
});

it("prints the report as text in English and French", async () => {
	const root = await course();
	const english = (await inspectDesign(root)).stdout;
	expect(english).toContain(
		"Harbour Safety: course theme defaults\nHTML and SCORM exports apply these colours, fonts and motion to every page unless a block, a page style or custom CSS changes them.\n",
	);
	expect(english).toContain(
		"Theme settings come from course.yaml and the first lesson in export order, intro.prax. When both set the same key, the lesson's value applies.\n",
	);
	expect(english).toContain(
		`  Accent, light: ${LIGHT_ACCENT}. design.colorAccent (course.yaml) gives #ffd400, which changes to meet contrast.\n`,
	);
	expect(english).toContain(
		"  Success, dark: #9ee1ab, the palette value.\n    design.colorSuccess #285039 (course.yaml) matches the palette's light value, so each mode uses the palette's own value.\n",
	);
	expect(english).toContain(
		"design.colorButtonBackground #ff0000 (course.yaml) has no effect. The accent is used instead.",
	);
	expect(english).toContain(
		"Fonts: Book, set by design.typography.pairing book (course.yaml). Primary fonts: Source Sans 3 for body text and Source Serif 4 for headings.\n",
	);
	expect(english).toContain(
		"Later lesson settings that don't publish\n  HTML and SCORM exports take theme settings from course.yaml and the first lesson only.\n  drills.prax: design.colorAccent\n",
	);
	expect(english).toContain(
		"Design warnings for course.yaml and the first lesson\n  course.yaml: design.typography.body.fontFamily is ignored.",
	);
	const french = (await inspectDesign(root, "--lang", "fr")).stdout;
	expect(french).toContain(
		`  Accent, clair : ${LIGHT_ACCENT}. design.colorAccent (course.yaml) donne #ffd400, qui est modifié pour respecter le contraste.\n`,
	);
	expect(french).toContain(
		"Réglages des leçons suivantes non publiés\n  Les exports HTML et SCORM prennent les réglages du thème de course.yaml et de la première leçon seulement.\n  drills.prax : design.colorAccent\n",
	);
	expect(french).toContain(
		"  course.yaml : design.borderRadius est ignoré. Les cours utilisent les rayons de coin du look v2.\n",
	);
});

it("writes design warnings in the --lang language, not the lesson language", async () => {
	const frenchCourse = await course(
		COURSE.replace("locale: en", "locale: fr"),
		INTRO.replace("title: Welcome", "title: Accueil\nlang: fr"),
	);
	const english = await report(frenchCourse);
	expect(english.course.locale).toBe("fr");
	expect(english.warnings.map(({ message }: { message: string }) => message)).toContain(
		"design.borderRadius is ignored. Courses use look v2 corner radii.",
	);
	expect((await inspectDesign(frenchCourse)).stdout).toContain(
		"  course.yaml: design.borderRadius is ignored. Courses use look v2 corner radii.\n",
	);
	const french = await report(await course(), "--lang", "fr");
	expect(french.warnings.map(({ message }: { message: string }) => message)).toContain(
		"design.borderRadius est ignoré. Les cours utilisent les rayons de coin du look v2.",
	);
});

it("leaves the other inspect modes unchanged and refuses mixed options in the chosen language", async () => {
	const root = await course();
	const schema0 = JSON.parse((await runPraxityCli(["inspect", root], runtime)).stdout);
	expect(Object.keys(schema0).sort()).toEqual([
		"course",
		"lessons",
		"ok",
		"schema",
		"studioVersion",
		"warnings",
	]);
	expect(schema0.schema).toBe("praxity-inspect/0");
	for (const args of [
		["inspect", root, "--design", "--schema", "1"],
		["inspect", root, "--design", "--json", "--json"],
		["inspect", root, "--design", "extra"],
		["inspect", "--design", root],
	]) {
		const refused = await runPraxityCli(args, runtime);
		expect(refused.exitCode, args.join(" ")).toBe(2);
	}
	const duplicate = await runPraxityCli(
		["inspect", root, "--design", "--lang", "fr", "--lang", "fr"],
		runtime,
	);
	expect(duplicate.exitCode).toBe(2);
	expect(duplicate.stderr).toContain("La commande praxity inspect a échoué");
	await rm(join(root, "course.yaml"));
	for (const [lang, message] of [
		["en", "The course directory must contain a regular course.yaml file."],
		["fr", "Le dossier du cours doit contenir un fichier course.yaml ordinaire."],
	]) {
		const missing = await runPraxityCli(["inspect", root, "--design", "--lang", lang], runtime);
		expect(missing.exitCode).toBe(1);
		expect(JSON.parse(missing.stdout).error.message).toBe(message);
	}
});

it("lists --design on the English and French help screens", async () => {
	for (const lang of ["en", "fr"]) {
		const help = await runPraxityCli(["--help", "--lang", lang], runtime);
		expect(help.stdout).toContain("praxity inspect <project-dir> --design [--json]\n");
		expect(help.stdout).toMatch(/\ninspect --design .*HTML (and|et) SCORM/);
	}
});
