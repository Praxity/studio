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

function lesson(title: string, design: string) {
	return `---\ntitle: ${title}\ndesign:\n${design
		.trim()
		.split("\n")
		.map((line) => `  ${line}`)
		.join("\n")}\n---\n\n# ${title}\n\nWalk to the marked exit.\n`;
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
		mode: "light" | "dark";
		generated: string;
		saved: Array<{ path: string; value: unknown; file: string; differs: boolean }>;
	}>;
	sharedAccent: Array<Record<string, string>>;
	typography: { body: string; headings: string };
};

function color(result: Report, role: string) {
	return result.colors.filter((entry) => entry.role === role);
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
	for (const { role, mode, generated } of result.colors)
		expect(token(blocks[mode], `--praxity-color-${role}`), `${role} ${mode}`).toBe(generated);
	for (const shared of result.sharedAccent) {
		const body = blocks[shared.mode];
		for (const [name, value] of Object.entries(shared))
			if (name !== "mode")
				expect(
					token(body, `--praxity-color-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`),
					`${name} ${shared.mode}`,
				).toBe(value);
	}
	expect(css).toContain(result.typography.body);
	expect(css).toContain(result.typography.headings);
	return { css, pages };
}

const LIGHT_ACCENT = "#986e00";

it("reports saved settings next to generated colours for both modes of an auto course without network or writes", async () => {
	const root = await course();
	const before = await snapshot(root);
	const fetch = vi.spyOn(globalThis, "fetch");
	const result = await report(root);

	expect(fetch).not.toHaveBeenCalled();
	expect(await snapshot(root)).toEqual(before);
	expect(JSON.stringify(result)).not.toMatch(
		/"(status|from|start|published|contrastAdjusted|migratedTo|convertedTo|paletteSetting)"/,
	);
	expect(result).toMatchObject({
		ok: true,
		schema: "praxity-inspect-design/0",
		course: { title: "Harbour Safety", locale: "en" },
		sources: ["course.yaml", "intro.prax"],
		palette: {
			generated: "ink",
			saved: [{ path: "design.palette", value: "ink", file: "course.yaml", differs: false }],
		},
		colorMode: "auto",
	});
	const accent = { path: "design.colorAccent", value: "#ffd400", file: "course.yaml" };
	expect(color(result, "accent")).toEqual([
		{
			role: "accent",
			mode: "light",
			generated: LIGHT_ACCENT,
			saved: [{ ...accent, differs: true }],
		},
		{ role: "accent", mode: "dark", generated: "#ffd400", saved: [{ ...accent, differs: false }] },
	]);
	expect(color(result, "background")).toEqual([
		{
			role: "background",
			mode: "light",
			generated: "#fffdf5",
			saved: [
				{
					path: "design.colorBackgroundLight",
					value: "#fffdf5",
					file: "course.yaml",
					differs: false,
				},
			],
		},
		{
			role: "background",
			mode: "dark",
			generated: "#10151c",
			saved: [
				{
					path: "design.colorBackgroundDark",
					value: "#10151c",
					file: "intro.prax",
					differs: false,
				},
			],
		},
	]);
	const success = { path: "design.colorSuccess", value: "#285039", file: "course.yaml" };
	expect(color(result, "success")).toEqual([
		{
			role: "success",
			mode: "light",
			generated: "#285039",
			saved: [{ ...success, differs: false }],
		},
		{ role: "success", mode: "dark", generated: "#9ee1ab", saved: [{ ...success, differs: true }] },
	]);
	expect(color(result, "error").map(({ saved }) => saved)).toEqual([
		[{ path: "design.colorError", value: "#nope", file: "course.yaml", differs: true }],
		[{ path: "design.colorError", value: "#nope", file: "course.yaml", differs: true }],
	]);
	expect(color(result, "warning").map(({ saved }) => saved)).toEqual([[], []]);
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
		body: "Source Sans 3",
		headings: "Source Serif 4",
		saved: [
			{ path: "design.typography.pairing", value: "book", file: "course.yaml", differs: false },
			{
				path: "design.typography.body.fontFamily",
				value: ["Comic Sans MS"],
				file: "course.yaml",
				differs: true,
			},
		],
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
});

it("shows saved values before palette migration next to the generated values", async () => {
	const root = await course(
		manifest(`
palette: clean
accentHueCustomized: true
colorAccent: "#343434"
colorButtonBackground: "#1a1a1a"
`),
		lesson("Welcome", 'colorButtonText: "#fbfbfb"\ncolorText: "#181818"'),
	);
	const result = await report(root);
	expect(result.palette).toEqual({
		generated: "ink",
		saved: [{ path: "design.palette", value: "clean", file: "course.yaml", differs: true }],
	});
	expect(color(result, "accent")).toEqual([
		{
			role: "accent",
			mode: "light",
			generated: "#294c78",
			saved: [{ path: "design.colorAccent", value: "#343434", file: "course.yaml", differs: true }],
		},
	]);
	expect(color(result, "text")).toEqual([
		{
			role: "text",
			mode: "light",
			generated: "#18212d",
			saved: [{ path: "design.colorText", value: "#181818", file: "intro.prax", differs: true }],
		},
	]);
	expect(result.noEffect).toEqual([
		{ path: "design.colorButtonBackground", value: "#1a1a1a", file: "course.yaml" },
		{ path: "design.colorButtonText", value: "#fbfbfb", file: "intro.prax" },
	]);
	await expectReportMatchesExport(root, result);
	const text = (await inspectDesign(root)).stdout;
	expect(text).toContain(
		"Generated palette: ink.\n  Saved design.palette clean (course.yaml) differs from the generated value.\n",
	);
	expect(text).toContain(
		"  Accent, light: generated #294c78.\n    Saved design.colorAccent #343434 (course.yaml) differs from the generated value.\n",
	);
	expect(text).not.toMatch(/older name|retired|palette value|becomes|meet contrast/);
});

it("shows both saved values when course.yaml and the first lesson set the same key", async () => {
	const root = await course(
		manifest('palette: clean\ncolorAccent: "#343434"'),
		lesson("Welcome", 'palette: clean\ncolorAccent: "#0b5fff"'),
	);
	const result = await report(root);
	expect(result.palette.saved.map(({ file }: { file: string }) => file)).toEqual([
		"course.yaml",
		"intro.prax",
	]);
	expect(color(result, "accent")[0].saved).toEqual([
		{ path: "design.colorAccent", value: "#343434", file: "course.yaml", differs: true },
		{ path: "design.colorAccent", value: "#0b5fff", file: "intro.prax", differs: false },
	]);
	await expectReportMatchesExport(root, result);
});

it("reports the generated colours that a legacy colorBackground leaves in an auto export", async () => {
	const root = await course(
		manifest('palette: ink\ncolorMode: auto\ncolorBackground: "#121417"'),
		PLAIN_INTRO,
	);
	const result = await report(root);
	const legacy = { path: "design.colorBackground", value: "#121417", file: "course.yaml" };
	expect(color(result, "background")).toEqual([
		{
			role: "background",
			mode: "light",
			generated: "#ffffff",
			saved: [{ ...legacy, differs: true }],
		},
		{
			role: "background",
			mode: "dark",
			generated: "#121417",
			saved: [{ ...legacy, differs: false }],
		},
	]);
	expect(color(result, "text")[0]).toEqual({
		role: "text",
		mode: "light",
		generated: "#27323e",
		saved: [],
	});
	expect(color(result, "accent")[0]).toEqual({
		role: "accent",
		mode: "light",
		generated: "#4e73a2",
		saved: [],
	});
	await expectReportMatchesExport(root, result);
	const text = (await inspectDesign(root)).stdout;
	expect(text).toContain(
		"  Background, light: generated #ffffff.\n    Saved design.colorBackground #121417 (course.yaml) differs from the generated value.\n",
	);
	expect(text).toContain("  Text, light: generated #27323e. No saved setting.\n");
	expect(text).toContain("  Accent, light: generated #4e73a2. No saved setting.\n");
	expect(text).not.toMatch(/palette value|isn't used|meet contrast/);
});

it("reports a fixed dark course in one mode with only that mode's keys", async () => {
	const root = await course(
		manifest(`
palette: forest
colorMode: dark
colorWarning: "#7a5a00"
colorWarningOnLight: "#5a4000"
`),
		PLAIN_INTRO,
	);
	const result = await report(root);
	expect(result.colors.every(({ mode }: Report["colors"][number]) => mode === "dark")).toBe(true);
	expect(color(result, "warning")[0].saved).toEqual([
		expect.objectContaining({ path: "design.colorWarning", value: "#7a5a00" }),
	]);
	await expectReportMatchesExport(root, result);
});

it("compares colours by value, so another notation of the generated colour matches", async () => {
	const root = await course(
		manifest(`
palette: clear
colorMode: auto
colorBackgroundLight: "#FFE"
colorAccent: oklch(0.5 0.1 250)
colorSuccess: "#00aa00"
colorSuccessOnDark: "#nope"
`),
		PLAIN_INTRO,
	);
	const result = await report(root);
	expect(color(result, "background")[0]).toEqual({
		role: "background",
		mode: "light",
		generated: "#ffffee",
		saved: [
			{ path: "design.colorBackgroundLight", value: "#FFE", file: "course.yaml", differs: false },
		],
	});
	expect(color(result, "accent")[0]).toEqual({
		role: "accent",
		mode: "light",
		generated: "#32669a",
		saved: [
			{
				path: "design.colorAccent",
				value: "oklch(0.5 0.1 250)",
				file: "course.yaml",
				differs: false,
			},
		],
	});
	expect(color(result, "success")[1].saved).toEqual([
		{ path: "design.colorSuccess", value: "#00aa00", file: "course.yaml", differs: false },
		{ path: "design.colorSuccessOnDark", value: "#nope", file: "course.yaml", differs: true },
	]);
	await expectReportMatchesExport(root, result);
	expect((await inspectDesign(root)).stdout).toContain(
		"    Saved design.colorAccent oklch(0.5 0.1 250) (course.yaml) matches the generated value.\n",
	);
});

it("shows saved and generated font choices without claiming another pairing", async () => {
	const legacy = await course(
		manifest("palette: ink\ntypography:\n  body:\n    fontFamily: [Atkinson Hyperlegible]"),
		PLAIN_INTRO,
		lesson("Drills", "typography:\n  pairing: sans"),
	);
	const legacyResult = await report(legacy);
	expect(legacyResult.typography).toEqual({
		pairing: "clear",
		body: "Atkinson Hyperlegible Next",
		headings: "Atkinson Hyperlegible Next",
		saved: [
			{
				path: "design.typography.body.fontFamily",
				value: ["Atkinson Hyperlegible"],
				file: "course.yaml",
				differs: true,
			},
		],
	});
	expect(legacyResult.warnings).toEqual([]);
	await expectReportMatchesExport(legacy, legacyResult);

	const bogus = await course(
		manifest("palette: ink\ntypography:\n  pairing: bogus"),
		PLAIN_INTRO,
		lesson("Drills", "typography:\n  pairing: clear\n  body:\n    fontFamily: [Comic Sans MS]"),
	);
	const bogusResult = await report(bogus);
	expect(bogusResult.typography).toEqual({
		pairing: "sans",
		body: "Source Sans 3",
		headings: "Source Sans 3",
		saved: [
			{ path: "design.typography.pairing", value: "bogus", file: "course.yaml", differs: true },
		],
	});
	expect(bogusResult.warnings).toEqual([]);
	expect(bogusResult.notPublished).toEqual([{ file: "drills.prax", path: "design.typography" }]);
	const text = (await inspectDesign(bogus)).stdout;
	expect(text).toContain(
		"Generated fonts: Sans pairing, with Source Sans 3 for body text and Source Sans 3 for headings.\n  Saved design.typography.pairing bogus (course.yaml) differs from the generated value.\n",
	);
	expect(text).not.toContain("Clear");

	const firstLesson = await course(
		manifest("palette: ink"),
		lesson("Welcome", "typography:\n  pairing: clear\n  body:\n    fontFamily: [Comic Sans MS]"),
	);
	const firstResult = await report(firstLesson);
	expect(firstResult.typography.pairing).toBe("clear");
	expect(firstResult.warnings).toEqual([
		expect.objectContaining({
			file: "intro.prax",
			path: "design.typography.body.fontFamily",
			message:
				"design.typography.body.fontFamily is ignored. Courses use the Clear pairing; set typography.pairing to sans, book or clear.",
		}),
	]);
});

it("names custom CSS and page styles that the report doesn't apply", async () => {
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
	expect(result.motion).toEqual({
		motionEntrance: "none",
		motionStagger: "sequential",
		slideTransition: "fade",
	});
	const { css } = await expectReportMatchesExport(root, result);
	expect(css).toContain("--praxity-color-accent: #ff00ff;");
	const text = (await inspectDesign(root)).stdout;
	expect(text).toContain(
		"Not covered by this report\n  design.customCss (course.yaml) adds CSS after these defaults and can override them.\n  drills.prax defines named styles that can change slide backgrounds and layouts in Slides and Guided slides. Ordinary pages do not use them.\n",
	);
	const french = (await inspectDesign(root, "--lang", "fr")).stdout;
	expect(french).toContain(
		"Hors de ce rapport\n  design.customCss (course.yaml) ajoute du CSS après ces valeurs par défaut et peut les remplacer.\n  drills.prax définit des styles qui peuvent modifier l’arrière-plan et la disposition des diapositives, y compris les diapositives guidées. Ces styles ne s’appliquent pas aux pages ordinaires.\n",
	);
});

it("prints the report as text in English and French", async () => {
	const root = await course();
	const english = (await inspectDesign(root)).stdout;
	expect(english).toContain(
		"Harbour Safety: course theme defaults\nHTML and SCORM exports use these course defaults. Blocks, page styles and custom CSS can change how a page looks. Some pages display without animation.\nSaved settings come from course.yaml and the first lesson, intro.prax. When both set the same key, the first lesson takes precedence.\n",
	);
	expect(english).toContain("Generated colour mode: auto (light and dark).\n");
	expect(english).toContain(
		`  Accent, light: generated ${LIGHT_ACCENT}.\n    Saved design.colorAccent #ffd400 (course.yaml) differs from the generated value.\n  Accent, dark: generated #ffd400.\n    Saved design.colorAccent #ffd400 (course.yaml) matches the generated value.\n`,
	);
	expect(english).toContain(
		"design.colorButtonBackground #ff0000 (course.yaml) has no effect. The accent is used instead.",
	);
	expect(english).toContain(
		'Generated fonts: Book pairing, with Source Sans 3 for body text and Source Serif 4 for headings.\n  Saved design.typography.pairing book (course.yaml) matches the generated value.\n  Saved design.typography.body.fontFamily ["Comic Sans MS"] (course.yaml) differs from the generated value.\n',
	);
	expect(english).toContain(
		"Motion defaults: entrance fade, stagger none, transition between cards none.\n",
	);
	expect(english).toContain(
		"Later lesson settings that don't publish\n  HTML and SCORM exports take theme settings from course.yaml and the first lesson only.\n  drills.prax: design.colorAccent\n",
	);
	expect(english).toContain(
		"Design warnings for course.yaml and the first lesson\n  course.yaml: design.typography.body.fontFamily is ignored.",
	);
	const french = (await inspectDesign(root, "--lang", "fr")).stdout;
	expect(french).toContain(
		"Les exports HTML et SCORM utilisent ces réglages par défaut du cours. Les blocs, les styles de page et le CSS personnalisé peuvent modifier l’apparence d’une page. Certaines pages s’affichent sans animation.\nLes réglages proviennent de course.yaml et de la première leçon, intro.prax. Si les deux fichiers définissent la même clé, la première leçon a priorité.\n",
	);
	expect(french).toContain(
		"Animations par défaut : apparition fade, affichage successif none, transition entre les cartes none.\n",
	);
	expect(french).toContain(
		`  Accent, clair : valeur générée ${LIGHT_ACCENT}.\n    Réglage enregistré design.colorAccent #ffd400 (course.yaml) : différent de la valeur générée.\n`,
	);
	expect(french).toContain(
		"  Avertissement, clair : valeur générée #624218. Aucun réglage enregistré.\n",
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

it.each([
	["en", "Project has no readable lessons"],
	["fr", "Le projet n’a aucune leçon lisible"],
])("refuses design inspection of a course with no lessons in %s", async (lang, message) => {
	const root = await mkdtemp(join(tmpdir(), "inspect-design-"));
	roots.push(root);
	await writeFile(join(root, "course.yaml"), "title: Empty\nlessons: []\n");
	const before = await snapshot(root);
	const result = await runPraxityCli(["inspect", root, "--design", "--lang", lang], runtime);
	expect(result.exitCode).toBe(1);
	expect(JSON.parse(result.stdout).error).toEqual({ code: "project_invalid", message });
	expect(result.stderr).toContain(message);
	expect(await snapshot(root)).toEqual(before);
});

it("leaves the other inspect modes unchanged and refuses in the chosen language", async () => {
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
	const manifestText = await readFile(join(root, "course.yaml"), "utf8");
	await writeFile(
		join(root, "course.yaml"),
		manifestText.replace("locale: en", "locale: en\ncourseHomeUrl: http://example.com/"),
	);
	for (const [lang, message] of [
		["en", "courseHomeUrl must be a relative URL or an absolute HTTPS URL."],
		["fr", "courseHomeUrl doit être une URL relative ou une URL HTTPS absolue."],
	]) {
		const invalid = await runPraxityCli(["inspect", root, "--design", "--lang", lang], runtime);
		expect(invalid.exitCode).toBe(1);
		expect(JSON.parse(invalid.stdout).error).toEqual({ code: "project_invalid", message });
	}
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
