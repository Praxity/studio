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

async function course(manifest = COURSE) {
	const root = await mkdtemp(join(tmpdir(), "inspect-design-"));
	roots.push(root);
	await writeFile(join(root, "course.yaml"), manifest);
	await writeFile(join(root, "intro.prax"), INTRO);
	await writeFile(join(root, "drills.prax"), DRILLS);
	await persistFixtureIdentity(root);
	return root;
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

const LIGHT_ACCENT = "#986e00";
const LIGHT_TEXT = "#2f3542";
const DARK_TEXT = "#cad2e1";

it("reports authored and published colours for both modes of an auto course without network or writes", async () => {
	const root = await course();
	const before = await snapshot(root);
	const fetch = vi.spyOn(globalThis, "fetch");
	const report = JSON.parse((await inspectDesign(root, "--json")).stdout);

	expect(fetch).not.toHaveBeenCalled();
	expect(await snapshot(root)).toEqual(before);
	expect(report).toMatchObject({
		ok: true,
		schema: "praxity-inspect-design/0",
		course: { title: "Harbour Safety", locale: "en" },
		sources: ["course.yaml", "intro.prax"],
		palette: "ink",
		colorMode: "auto",
	});
	const color = (role: string) =>
		report.colors.find((entry: { role: string }) => entry.role === role).modes;
	expect(color("accent")).toEqual([
		{
			mode: "light",
			authored: [{ path: "design.colorAccent", value: "#ffd400", file: "course.yaml" }],
			from: "design.colorAccent",
			start: "#ffd400",
			published: LIGHT_ACCENT,
			corrected: true,
		},
		{
			mode: "dark",
			authored: [{ path: "design.colorAccent", value: "#ffd400", file: "course.yaml" }],
			from: "design.colorAccent",
			start: "#ffd400",
			published: "#ffd400",
			corrected: false,
		},
	]);
	expect(color("text")).toEqual([
		expect.objectContaining({
			mode: "light",
			from: "design.colorText",
			start: "#6b7280",
			published: LIGHT_TEXT,
			corrected: true,
		}),
		expect.objectContaining({
			mode: "dark",
			from: "design.colorText",
			start: "#6b7280",
			published: DARK_TEXT,
			corrected: true,
		}),
	]);
	expect(color("background")).toEqual([
		{
			mode: "light",
			authored: [{ path: "design.colorBackgroundLight", value: "#fffdf5", file: "course.yaml" }],
			from: "design.colorBackgroundLight",
			start: "#fffdf5",
			published: "#fffdf5",
			corrected: false,
		},
		{
			mode: "dark",
			authored: [{ path: "design.colorBackgroundDark", value: "#10151c", file: "intro.prax" }],
			from: "design.colorBackgroundDark",
			start: "#10151c",
			published: "#10151c",
			corrected: false,
		},
	]);
	expect(color("success")).toEqual([
		expect.objectContaining({ mode: "light", from: "design.colorSuccess", start: "#285039" }),
		{
			mode: "dark",
			authored: [{ path: "design.colorSuccess", value: "#285039", file: "course.yaml" }],
			from: null,
			start: "#9ee1ab",
			published: "#9ee1ab",
			corrected: false,
		},
	]);
	expect(color("error")).toEqual([
		expect.objectContaining({
			mode: "light",
			authored: [{ path: "design.colorError", value: "#nope", file: "course.yaml" }],
			from: null,
			start: "#78343c",
		}),
		expect.objectContaining({ mode: "dark", from: null, start: "#ffbddb" }),
	]);
	expect(report.sharedAccent).toEqual([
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
	expect(report.noEffect).toEqual([
		{ path: "design.colorButtonBackground", value: "#ff0000", file: "course.yaml" },
		{ path: "design.colorButtonText", value: "#00ff00", file: "course.yaml" },
		{ path: "design.colorSecondary", value: "#0f766e", file: "course.yaml" },
		{ path: "design.colorTertiary", value: "not-a-colour", file: "course.yaml" },
	]);
	expect(report.typography).toEqual({
		pairing: "book",
		body: "Source Sans 3",
		headings: "Source Serif 4",
	});
	expect(report.motion).toEqual({
		motionEntrance: "fade",
		motionStagger: "none",
		slideTransition: "none",
	});
	expect(report.notPublished).toEqual([
		{ file: "drills.prax", path: "design.colorAccent" },
		{ file: "drills.prax", path: "design.typography" },
		{ file: "drills.prax", path: "design.motionEntrance" },
	]);
	expect(
		report.warnings.map((warning: { file: string; path: string }) => [warning.file, warning.path]),
	).toEqual([
		["course.yaml", "design.typography.body.fontFamily"],
		["course.yaml", "design.borderRadius"],
	]);
});

it("matches the colours, fonts and motion in a real HTML export", async () => {
	const root = await course();
	const report = JSON.parse((await inspectDesign(root, "--json")).stdout);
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
	const zip = new AdmZip(result.zip);
	const css = zip
		.getEntries()
		.filter((entry) => entry.entryName.endsWith(".css"))
		.map((entry) => entry.getData().toString("utf8"))
		.join("\n");
	const block = (selector: string) => {
		const start = css.indexOf(`${selector} { --`);
		expect(start, selector).toBeGreaterThanOrEqual(0);
		return css.slice(start, css.indexOf("}", start));
	};
	const token = (body: string, name: string) =>
		body.match(new RegExp(`${name}: (#[0-9a-f]{6});`))?.[1];
	const blocks = {
		light: block(":root, :root[data-mantine-color-scheme]"),
		dark: block(":root.praxity-theme-dark, :root.praxity-theme-dark[data-mantine-color-scheme]"),
	};
	for (const { role, modes } of report.colors as Array<{
		role: string;
		modes: Array<{ mode: "light" | "dark"; published: string }>;
	}>)
		for (const { mode, published } of modes)
			expect(token(blocks[mode], `--praxity-color-${role}`), `${role} ${mode}`).toBe(published);
	for (const shared of report.sharedAccent as Array<Record<string, string>>) {
		const body = blocks[shared.mode as "light" | "dark"];
		expect(token(body, "--praxity-color-button-background")).toBe(shared.buttonBackground);
		expect(token(body, "--praxity-color-button-text")).toBe(shared.buttonText);
		expect(token(body, "--praxity-color-focus")).toBe(shared.focus);
		expect(token(body, "--praxity-color-link")).toBe(shared.link);
		expect(token(body, "--praxity-color-secondary")).toBe(shared.secondary);
		expect(token(body, "--praxity-color-tertiary")).toBe(shared.tertiary);
	}
	expect(css).not.toMatch(/#ff0000|#00ff00|#0f766e|#0055ff/i);
	expect(css).toContain("Source Serif 4");
	expect(css).not.toContain("Comic Sans MS");
	expect(css).not.toContain("Atkinson Hyperlegible Next");
	const html = zip
		.getEntries()
		.filter((entry) => entry.entryName.endsWith(".html"))
		.map((entry) => entry.getData().toString("utf8"))
		.join("\n");
	expect(html).toContain('"entrance":"fade"');
	expect(html).not.toContain('"entrance":"slide"');
});

it("prints the report as text in English and French", async () => {
	const root = await course();
	const english = (await inspectDesign(root)).stdout;
	expect(english).toContain(
		`Accent, light: design.colorAccent #ffd400 (course.yaml) publishes as ${LIGHT_ACCENT} to meet contrast.`,
	);
	expect(english).toContain(
		"Success, dark: design.colorSuccess #285039 (course.yaml) is replaced by the palette value #9ee1ab.",
	);
	expect(english).toContain(
		"design.colorButtonBackground #ff0000 (course.yaml) has no effect. The accent is used instead.",
	);
	expect(english).toContain(
		"Lesson settings that don't publish\n  HTML and SCORM exports take design from course.yaml and the first lesson only.\n  drills.prax: design.colorAccent\n",
	);
	const french = (await inspectDesign(root, "--lang", "fr")).stdout;
	expect(french).toContain(
		`Accent, clair : design.colorAccent #ffd400 (course.yaml) est publié en ${LIGHT_ACCENT} pour respecter le contraste.`,
	);
	expect(french).toContain(
		"Réglages des leçons non publiés\n  Les exports HTML et SCORM prennent la présentation de course.yaml et de la première leçon seulement.\n  drills.prax : design.colorAccent\n",
	);
});

it("leaves the other inspect modes unchanged and refuses mixed options", async () => {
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
});
