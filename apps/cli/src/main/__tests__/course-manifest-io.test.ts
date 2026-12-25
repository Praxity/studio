import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { saveLessonFixture } from "../../test-utils/identity-fixture";
import { readCourseManifestData } from "../course-manifest-io";
import { readLessonSource, resolveLessonSources } from "../lesson-source";
import { writeProjectFiles } from "../project-file-transactions";

describe("course manifest and lesson files", () => {
	let courseDir: string;

	beforeEach(async () => {
		courseDir = await mkdtemp(join(tmpdir(), "praxity-course-"));
		await mkdir(join(courseDir, "assets"), { recursive: true });
	});

	afterEach(async () => {
		await rm(courseDir, { recursive: true, force: true });
	});

	async function writeCourseYaml(content: string) {
		await writeFile(join(courseDir, "course.yaml"), content);
	}

	async function writeLessonFile(filename: string, content: string) {
		await writeFile(join(courseDir, filename), content);
	}

	describe("readCourseManifestData", () => {
		it("returns the exact manifest snapshot bytes without source ID migration", async () => {
			await writeCourseYaml("# Retain this comment\ntitle: Test\nlessons: [intro.prax]\n");
			await writeLessonFile("intro.prax", "Content.");
			const loaded = await readCourseManifestData(courseDir);
			const raw = await readFile(join(courseDir, "course.yaml"), "utf8");
			expect(loaded.manifestSource).toBe(raw);
			expect(raw).toContain("# Retain this comment");
			expect(raw).toBe("# Retain this comment\ntitle: Test\nlessons: [intro.prax]\n");
			await writeProjectFiles(courseDir, [
				{
					path: "course.yaml",
					content: raw.replace("title: Test", "title: Edited"),
					expectedContent: loaded.manifestSource,
				},
			]);
			expect(await readFile(join(courseDir, "course.yaml"), "utf8")).toContain("title: Edited");
		});
		it("keeps snapshot bytes immutable when an external edit follows loading", async () => {
			const raw = "# Exact formatting\nid: existing-course\ntitle: Original\nlessons: []\n";
			await writeCourseYaml(raw);
			const loaded = await readCourseManifestData(courseDir);
			await writeCourseYaml("id: existing-course\ntitle: External\nlessons: []\n");
			expect(loaded.manifestSource).toBe(raw);
			await expect(
				writeProjectFiles(courseDir, [
					{
						path: "course.yaml",
						content: "title: Draft\n",
						expectedContent: loaded.manifestSource,
					},
				]),
			).rejects.toThrow("changed on disk");
		});
		it("persists one course ID for an existing project without changing its metadata", async () => {
			await writeCourseYaml("# Course comment\ntitle: Test Course\nlessons:\n  - intro.prax\n");
			await writeLessonFile("intro.prax", "Content.");

			await saveLessonFixture(courseDir, "intro.prax", "# Content\nContent.");
			const firstIdentity = await resolveLessonSources(courseDir, {}, { strict: true });
			const first = await readCourseManifestData(courseDir);
			const second = await readCourseManifestData(courseDir);
			const yaml = await readFile(join(courseDir, "course.yaml"), "utf-8");

			expect(firstIdentity.identity.course.courseId).toMatch(/^[0-9a-f-]{36}$/);
			expect(
				(await resolveLessonSources(courseDir, {}, { strict: true })).identity.course.courseId,
			).toBe(firstIdentity.identity.course.courseId);
			expect(second.manifest).toEqual(first.manifest);
			expect(yaml).toContain("# Course comment");
			expect(yaml).toBe("# Course comment\ntitle: Test Course\nlessons:\n  - intro.prax\n");
		});

		it("detects unlisted .prax files", async () => {
			await writeCourseYaml("title: Test\nlessons:\n  - intro.prax\n");
			await writeLessonFile("intro.prax", "Hello.");
			await writeLessonFile("extra.prax", "Unlisted.");

			const result = await readCourseManifestData(courseDir);
			expect(result.orderedLessons).toEqual(["intro.prax"]);
			expect(result.unlistedLessons).toEqual(["extra.prax"]);
		});

		it("skips missing files referenced in manifest", async () => {
			await writeCourseYaml("title: Test\nlessons:\n  - exists.prax\n  - missing.prax\n");
			await writeLessonFile("exists.prax", "Content.");

			const result = await readCourseManifestData(courseDir);
			expect(result.orderedLessons).toEqual(["exists.prax"]);
		});

		it("handles missing course.yaml by auto-discovering lessons", async () => {
			await writeLessonFile("alpha.prax", "Alpha content.");
			await writeLessonFile("beta.prax", "Beta content.");

			const result = await readCourseManifestData(courseDir);
			expect(result.manifest.title).toBe("");
			expect(result.orderedLessons).toEqual(["alpha.prax", "beta.prax"]);
		});

		it("refuses an invalid manifest without overwriting it to add an ID", async () => {
			const invalid = "title: [broken";
			await writeCourseYaml(invalid);

			const entries = await readdir(courseDir);
			await expect(readCourseManifestData(courseDir)).rejects.toThrow(/Plain YAML required/);
			expect(await readdir(courseDir)).toEqual(entries);
			expect(await readFile(join(courseDir, "course.yaml"), "utf-8")).toBe(invalid);
		});
	});

	describe("readLessonSource", () => {
		it("reads a lesson file", async () => {
			const source = "---\ntitle: Test\n---\n# Test {hideTitle}\nContent.";
			await saveLessonFixture(courseDir, "test.prax", source);
			const result = await readLessonSource(courseDir, "test.prax");
			expect(result).toContain("Content.");
			expect(result).toBe(source);
			expect(result).not.toContain("firstPage:");
			const identity = await resolveLessonSources(courseDir, {}, { strict: true });
			expect(identity.lessons.get("test.prax")?.pages[0].id).toMatch(/^[0-9a-f-]{36}$/);
			expect(await readFile(join(courseDir, "test.prax"), "utf-8")).toBe(result);
		});

		it("names a lesson that isn't UTF-8", async () => {
			await writeFile(join(courseDir, "test.prax"), Buffer.from("# Caf\xe9\n", "latin1"));
			await expect(readLessonSource(courseDir, "test.prax")).rejects.toThrow(
				"Invalid UTF-8 in test.prax",
			);
		});

		it("writes a lesson file", async () => {
			await writeLessonFile("test.prax", "Original.");
			await saveLessonFixture(courseDir, "test.prax", "# Test\nUpdated.");
			const result = await readLessonSource(courseDir, "test.prax");
			expect(result).toContain("Updated.");
			expect(result).toBe("# Test\nUpdated.");
			expect(
				(await resolveLessonSources(courseDir, {}, { strict: true })).lessons.get("test.prax")
					?.pages[0].id,
			).toMatch(/^[0-9a-f-]{36}$/);
		});
	});
});
