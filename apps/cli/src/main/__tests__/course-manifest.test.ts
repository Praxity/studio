import { describe, expect, it } from "vitest";
import {
	type CourseManifest,
	parseCourseManifest,
	validateManifest,
} from "../../shared/course-manifest";

describe("parseCourseManifest", () => {
	it.each([
		"../course/",
		"/courses/start",
		"?course=1",
		"#overview",
		"https://example.org/course?a=1&b=2",
	])("reads courseHomeUrl %s", (courseHomeUrl) => {
		const manifest = parseCourseManifest(`courseHomeUrl: '${courseHomeUrl}'`);
		expect(manifest.courseHomeUrl).toBe(courseHomeUrl);
	});
	it.each([
		"javascript:alert(1)",
		"JaVaScRiPt:alert(1)",
		"data:text/html,test",
		"http://example.org/",
		"mailto:hello@example.org",
		"file:///course",
		"//example.org/",
		"\\\\example.org/",
		"java\nscript:alert(1)",
		"https:example.org",
		"https://",
		"",
		"  javascript:alert(1)",
		42,
		null,
	])("refuses malformed or unsafe courseHomeUrl %j", (value) => {
		expect(() => parseCourseManifest(`courseHomeUrl: ${JSON.stringify(value)}`)).toThrow(
			"courseHomeUrl must be a relative URL or an absolute HTTPS URL.",
		);
	});
	it("uses the caller language rather than the course language for refusals", () => {
		expect(() =>
			parseCourseManifest("locale: fr-CA\ncourseHomeUrl: 'data:text/html,test'"),
		).toThrow("courseHomeUrl must be a relative URL or an absolute HTTPS URL.");
		expect(() =>
			parseCourseManifest("locale: en\ncourseHomeUrl: 'data:text/html,test'", "fr"),
		).toThrow("courseHomeUrl doit être une URL relative ou une URL HTTPS absolue.");
	});
	it.each([
		["FR", "fr"],
		["fr-ca", "fr-CA"],
		["es-419", "es-419"],
		['""', ""],
		['"  "', ""],
		["", undefined],
	])("reads the course language %s as %j", (written, language) => {
		expect(parseCourseManifest(`locale: ${written}`).locale).toBe(language);
	});
	it.each([
		["fr_CA", "fr-CA", "fr-CA"],
		["French", "fr", "fr"],
		["5", "a code such as en, fr or fr-CA", "un code comme en, fr ou fr-CA"],
	])("refuses the course language %s and offers %s", (written, english, french) => {
		expect(() => parseCourseManifest(`locale: ${written}`)).toThrow(
			`The language code in course.yaml (locale) isn’t valid. Use ${english}.`,
		);
		expect(() => parseCourseManifest(`locale: ${written}`, "fr")).toThrow(
			`Le code de langue dans course.yaml (locale) n’est pas valide. Utilisez ${french}.`,
		);
	});
	it("leaves courseHomeUrl absent by default", () => {
		expect(parseCourseManifest("title: Course").courseHomeUrl).toBeUndefined();
	});
	it("parses and validates cast", () => {
		const manifest = parseCourseManifest(
			"title: T\nlessons: [a.prax]\ncast:\n  roger:\n    name: Roger\n    avatar: assets/roger.png\n    side: end\n  'bad key':\n    name: X\n",
		);
		expect(manifest.cast).toEqual({
			roger: { name: "Roger", avatar: "assets/roger.png", side: "end" },
		});
		expect(() => parseCourseManifest("title: T\ncast: 3\n")).not.toThrow();
	});
	it("warns about an invalid cast entry and keeps the valid ones", () => {
		const manifest = parseCourseManifest(
			"title: T\ncast:\n  good:\n    name: Good\n  nameless:\n    avatar: assets/missing.png\n",
		);
		expect(manifest.cast).toEqual({ good: { name: "Good" } });
		expect(manifest.castWarnings?.join(" ")).toContain("nameless");
	});
	it("reads the deck opt-in and rejects malformed persisted values", () => {
		expect(parseCourseManifest("title: Old course").moduleDeck).toBeUndefined();
		for (const enabled of [true, false]) {
			const manifest = parseCourseManifest(`title: Course\nmoduleDeck: ${enabled}`);
			expect(manifest.moduleDeck).toBe(enabled);
		}
		for (const value of ["yes", "{}", "[]", "1", "null"])
			expect(() => parseCourseManifest(`moduleDeck: ${value}`)).toThrow(
				"moduleDeck must be a boolean",
			);
	});
	it("parses a valid course.yaml", () => {
		const yaml = `
title: Safety Training
id: 3f26f6f8-6377-4c99-ab86-cb3593d67a5e
description: Workplace safety program
locale: en
theme: brand-theme
lessons:
  - intro.prax
  - hazards.prax
design:
  accentHue: 200
badge: false
`;
		const result = parseCourseManifest(yaml);
		expect(result).not.toHaveProperty("id");
		expect(result.title).toBe("Safety Training");
		expect(result.description).toBe("Workplace safety program");
		expect(result.locale).toBe("en");
		expect(result.theme).toBe("brand-theme");
		expect(result.lessons).toEqual(["intro.prax", "hazards.prax"]);
		expect(result.design).toEqual({ accentHue: 200 });
		expect(result).not.toHaveProperty("badge");
	});

	it("provides defaults for missing fields", () => {
		const result = parseCourseManifest("title: Minimal Course\n");
		expect(result.lessons).toEqual([]);
		expect(result.locale).toBeUndefined();
		expect(result.theme).toBeUndefined();
		expect(result.design).toEqual({});
		expect(result).not.toHaveProperty("badge");
	});

	it("handles empty/invalid YAML gracefully", () => {
		expect(parseCourseManifest("")).toEqual(expect.objectContaining({ title: "", lessons: [] }));
		expect(parseCourseManifest("not: [valid: yaml: {")).toEqual(
			expect.objectContaining({ title: "", lessons: [] }),
		);
	});
});

describe("validateManifest", () => {
	it("reports missing lesson files", () => {
		const manifest: CourseManifest = {
			title: "Test",
			lessons: ["exists.prax", "missing.prax"],
			design: {},
		};
		const filesOnDisk = ["exists.prax", "unlisted.prax"];
		const result = validateManifest(manifest, filesOnDisk);
		expect(result.missingFiles).toEqual(["missing.prax"]);
		expect(result.unlistedFiles).toEqual(["unlisted.prax"]);
		expect(result.duplicates).toEqual([]);
	});

	it("detects duplicate entries", () => {
		const manifest: CourseManifest = {
			title: "Test",
			lessons: ["a.prax", "b.prax", "a.prax"],
			design: {},
		};
		const result = validateManifest(manifest, ["a.prax", "b.prax"]);
		expect(result.duplicates).toEqual(["a.prax"]);
	});
});
