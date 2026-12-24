import { cp, mkdtemp, rename, rm, stat, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { persistFixtureIdentity } from "../../test-utils/identity-fixture";
import type { CoursePreviewService } from "../course-preview-service";
import type { CourseIdentitySession } from "../identity-store";
import { resolveLessonSources } from "../lesson-source";
import { createStudioProjectSession } from "../studio/project-session";

const roots: string[] = [];
const sessions: Awaited<ReturnType<typeof createStudioProjectSession>>[] = [];
const source = "# Page\n\n::: note Note {tone=info}\nBefore.\n:::\n";
afterEach(async () => {
	await Promise.all(sessions.splice(0).map((session) => session.close()));
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
async function fixture() {
	const root = await mkdtemp(join(tmpdir(), "p3-preview-"));
	roots.push(root);
	await writeFile(join(root, "lesson.prax"), source);
	await persistFixtureIdentity(root);
	const readLessons = async (identitySession: CourseIdentitySession) =>
		structuredClone(
			[...(await resolveLessonSources(root, {}, { identitySession })).lessons].map(
				([file, lesson]) => ({ file, pages: lesson.pages, blocks: lesson.blocks }),
			),
		);
	const session = await createStudioProjectSession(root, {
		buildCanvas: readLessons,
		invalidateAssets() {},
		dispose: async () => {},
	} as unknown as CoursePreviewService);
	sessions.push(session);
	return { root, build: () => session.invoke("canvasPreviewBuild", {}) };
}

it("the next canvas build reads a same-size source change within one timestamp second", async () => {
	const { root, build } = await fixture();
	expect(JSON.stringify(await build())).toContain("Before.");
	const file = join(root, "lesson.prax");
	const second = Math.floor(Date.now() / 1000);
	await utimes(file, second + 0.1, second + 0.1);
	const before = await stat(file);
	await writeFile(file, source.replace("Before.", "After!."));
	await utimes(file, second + 0.2, second + 0.2);
	const after = await stat(file);
	expect(after.size).toBe(before.size);
	expect(Math.floor(after.mtimeMs / 1000)).toBe(Math.floor(before.mtimeMs / 1000));
	const built = JSON.stringify(await build());
	expect(built).toContain("After!.");
	expect(built).not.toContain("Before.");
});

it("a retargeted identity junction fails the canvas build and restoration recovers it", async () => {
	const { root, build } = await fixture();
	const baseline = await build();
	const saved = join(root, "saved-store");
	const link = join(root, ".praxity");
	const outside = await mkdtemp(join(tmpdir(), "p3-outside-"));
	roots.push(outside);
	await rename(link, saved);
	await cp(saved, outside, { recursive: true });
	await symlink(outside, link, "junction");
	await expect(build()).rejects.toThrow();
	await rm(link);
	await symlink(saved, link, "junction");
	expect(await build()).toEqual(baseline);
});

it("says why the preview stops when the course language becomes invalid", async () => {
	const { root, build } = await fixture();
	await build();
	await writeFile(join(root, "course.yaml"), "title: T\nlocale: French\nlessons: [lesson.prax]\n");
	await expect(build()).rejects.toMatchObject({
		status: 422,
		code: "project_invalid",
		message: "The language code in course.yaml (locale) isn’t valid. Use fr.",
	});
});
