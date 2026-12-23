import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import { afterEach, expect, it } from "vitest";
import { buildCourseExportInput } from "../export/build-export-input-from-project";
import { CourseIdentitySession, identitySourceError } from "../identity-store";
import { resolveLessonSources, resolveLessonSourcesForWrite } from "../lesson-source";
import { canvasTextBindings } from "../operations/canvas-text-bindings";
import { OperationService } from "../operations/operation-service";

const roots: string[] = [];
afterEach(async () => {
	for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

it("admits the repro lesson's text fields with the compiler's transient lesson identity", async () => {
	const root = await mkdtemp(join(tmpdir(), "canvas-source-error-"));
	roots.push(root);
	const source = await readFile(
		new URL(
			"../../../e2e/browser-editor/fixtures/source-error-feedback-after-options.prax",
			import.meta.url,
		),
		"utf8",
	);
	await writeFile(join(root, "course.yaml"), "title: Example\nlessons: [lesson.prax]\n");
	await writeFile(join(root, "lesson.prax"), source);
	const identitySession = new CourseIdentitySession(root);
	const input = await buildCourseExportInput({
		projectDir: root,
		mode: "preview",
		completionThreshold: 80,
		viewerVersionPath: join(
			import.meta.dirname,
			"../../../resources/export-assets/viewer.version.json",
		),
		identitySession,
		scope: "course",
	});
	const page = splitBlocksIntoPages(input.blocks, "Example")[0];
	if (!page.lessonId) throw new Error("Missing compiled lesson identity");
	await resolveLessonSourcesForWrite(root, {}, { identitySession });
	const current = await resolveLessonSources(root, {}, { identitySession });
	expect(current.transientIds).toBe(true);
	expect(input.lessonFiles?.[page.lessonId]).toBe("lesson.prax");
	expect(current.identity.snapshots[0].lessonId).toBe(page.lessonId);
	expect(
		current.lessons
			.get("lesson.prax")
			?.errors.map((error) => [error.messageRef.key, error.line, error.column]),
	).toEqual([
		["grammar.v4.detached-option-feedback", 23, 1],
		["grammar.v4.detached-option-feedback", 24, 1],
	]);
	const fields = canvasTextBindings(current);
	expect(fields).toHaveLength(14);
	expect(identitySourceError(current)).toMatchObject({ file: "lesson.prax", line: 23 });
	const service = new OperationService(root, identitySession);
	const field = fields[0];
	expect(
		await service.canvasTextApply({
			transactionId: "12345678-1234-4234-8234-123456789abc",
			operation: "setText",
			file: field.file,
			nodeId: field.nodeId,
			baseRevision: field.baseRevision,
			expectedText: field.text,
			field: field.field,
			text: "Revised intro.",
		}),
	).toMatchObject({ ok: false, code: "source-invalid" });
	const repaired = source.replace(/^(correct:.*|incorrect:.*)\r?\n/gmu, "");
	await writeFile(join(root, "lesson.prax"), repaired);
	const recovered = await resolveLessonSources(root, {}, { identitySession });
	expect(identitySourceError(recovered)).toBeUndefined();
	expect(canvasTextBindings(recovered).map((field) => field.text)).toContain("Page d-c1.prax");
});

it("returns only the source location for other source errors", async () => {
	const root = await mkdtemp(join(tmpdir(), "canvas-generic-source-error-"));
	roots.push(root);
	await writeFile(join(root, "course.yaml"), "title: Example\nlessons: [lesson.prax]\n");
	await writeFile(
		join(root, "lesson.prax"),
		"# Lesson\n\n::: unknown-secret-type\nHidden body\n:::\n",
	);
	const identitySession = new CourseIdentitySession(root);
	const current = await resolveLessonSources(root, {}, { identitySession });
	const error = identitySourceError(current);
	expect(error).toMatchObject({ file: "lesson.prax", line: 3 });
	expect(String(error)).not.toMatch(/unknown-secret-type|Hidden|grammar\.v4/);
});
