import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";
import { serializeNarrationSidecarV2 } from "../../shared/narration-sidecar";
import { canvasTextFields } from "../../test-utils/canvas-text-fields";
import {
	persistFixtureIdentity,
	readIdentityFixture,
	saveLessonFixture,
} from "../../test-utils/identity-fixture";
import { narrationFixture } from "../../test-utils/narration-fixture";
import { readCourseManifestData } from "../course-manifest-io";
import { buildCourseExportInput } from "../export/build-export-input-from-project";
import { exportProject } from "../export/export-project";
import { inspectProjectV1 } from "../export/inspect-project-v1";
import { loadIdentityStore } from "../identity-store";
import { readLessonSource, resolveLessonSources } from "../lesson-source";
import { OperationService } from "../operations/operation-service";

const roots: string[] = [];
async function project() {
	const root = await mkdtemp(join(tmpdir(), "prax-line-endings-"));
	roots.push(root);
	return root;
}
afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

function expectStyle(source: string, eol: string) {
	expect(source).toContain(eol);
	if (eol === "\r\n") expect(source.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
	else expect(source).not.toContain("\r");
}

it("writes submitted lesson bytes literally, including mixed endings and removed final newline", async () => {
	const root = await project();
	const original = "\uFEFF# First\r\n\nBody.\r\n\nUnchanged.\n";
	await writeFile(join(root, "lesson.prax"), original);
	const edited = "\uFEFF# First\r\n\nBody. Typed.\r\n\nUnchanged.\n";
	await saveLessonFixture(root, "lesson.prax", edited);
	expect(await readFile(join(root, "lesson.prax"))).toEqual(Buffer.from(edited));
	await saveLessonFixture(root, "lesson.prax", edited.slice(0, -1));
	expect(await readFile(join(root, "lesson.prax"))).toEqual(Buffer.from(edited.slice(0, -1)));
}, 20_000);

it("does not normalize an explicit lesson replacement or restore its removed newline", async () => {
	const root = await project();
	const original = "# First\r\n\r\nBody.\r\n";
	const edited = "# First\n\nBody. Typed.";
	await writeFile(join(root, "lesson.prax"), original);
	await saveLessonFixture(root, "lesson.prax", edited);
	expect(await readFile(join(root, "lesson.prax"))).toEqual(Buffer.from(edited));
});

for (const source of [
	"---\ntitle: Example\n---\n\n# First\n\nFirst page.\n\n# Second {hideTitle}\n\nSecond page.\n",
	"---\ntitle: Example\n---\n\n# First\n\nFirst page.\n\n# Second\n\n::: note {tone=tip}\nKeep this block.\n:::\n\nSecond page.\n",
]) {
	it.each(["\n", "\r\n"])(
		`shared lesson writer retains exact bytes and final newline with ${source.includes("hideTitle") ? "a hidden title" : "a note block"}, %j`,
		async (eol) => {
			const root = await project();
			const original = source.replace(/\n/g, eol);
			await writeFile(join(root, "lesson.prax"), original);
			await saveLessonFixture(root, "lesson.prax", original.replace(/\r?\n$/, ` Edit.${eol}`));
			expect(await readFile(join(root, "lesson.prax"), "utf8")).toBe(
				original.replace(/\r?\n$/, ` Edit.${eol}`),
			);
		},
		15_000,
	);
}

it.each(["\n", "\r\n"])(
	"preserves existing lesson line endings through consecutive text edits and identity migration, %j",
	async (eol) => {
		const root = await project();
		const legacy =
			"---\ntitle: Example\n---\n\n# Cards {hideTitle}\n\n::: cards Topics\n:: Alpha\nA stable card paragraph retains its identity during consecutive line ending edits. Original words.\n:::\n".replace(
				/\n/g,
				eol,
			);
		await writeFile(join(root, "lesson.prax"), legacy);
		await persistFixtureIdentity(root);
		const identity = await readIdentityFixture(root);
		const originalParagraph = (await loadIdentityStore(root)).snapshots
			.flatMap((snapshot) => Object.entries(snapshot.nodes))
			.find(([, node]) => node.type === "body" && node.matchText.endsWith("Original words."));
		if (!originalParagraph) throw new Error("Missing card fixture paragraph");
		let baseline = await readLessonSource(root, "lesson.prax");
		expectStyle(baseline, eol);
		expect(baseline).not.toContain("id: page-");
		expect(baseline).not.toContain("id: block-");
		for (const word of ["First edit.", "Second edit."]) {
			const field = (await canvasTextFields(root)).find(
				(field) => field.nodeId === originalParagraph[0],
			);
			if (!field) throw new Error("Missing card text field");
			expect(
				await new OperationService(root).canvasTextApply({
					transactionId: randomUUID(),
					operation: "setText",
					file: field.file,
					nodeId: field.nodeId,
					baseRevision: field.baseRevision,
					expectedText: field.text,
					field: field.field,
					text: field.text.replace(/(?:Original words\.|First edit\.)/, word),
				}),
			).toMatchObject({ ok: true });
			baseline = await readLessonSource(root, "lesson.prax");
			expectStyle(baseline, eol);
			expect(baseline).toContain(word);
			expect(
				(await loadIdentityStore(root)).snapshots
					.flatMap((snapshot) => Object.entries(snapshot.nodes))
					.find(([id]) => id === originalParagraph[0])?.[1],
			).toMatchObject({
				status: "active",
				matchText: `A stable card paragraph retains its identity during consecutive line ending edits. ${word}`,
			});
		}
		expect((await readIdentityFixture(root)).pageIds["lesson.prax"]).toEqual(
			identity.pageIds["lesson.prax"],
		);
	},
	20_000,
);

it("loads CRLF lesson metadata and keeps manifest bytes when a lesson is added", async () => {
	const root = await project();
	await writeFile(join(root, "course.yaml"), "title: Course\r\nlessons: [lesson.prax]\r\n");
	await writeFile(
		join(root, "lesson.prax"),
		"---\r\ntitle: Lesson title\r\n---\r\n\r\n# Intro\r\n\r\n# Next {hideTitle}\r\n\r\nBody.\r\n",
	);
	const course = await readCourseManifestData(root);
	const lesson = (await resolveLessonSources(root)).lessons.get("lesson.prax");
	expect(lesson?.frontmatter.title).toBe("Lesson title");
	expect(lesson?.pages).toHaveLength(2);
	expectStyle(course.manifestSource ?? "", "\r\n");
	await persistFixtureIdentity(root);
	const source = "# Added\r\n\r\nBody.\r\n";
	await saveLessonFixture(root, "added.prax", source);
	expect(await readFile(join(root, "course.yaml"), "utf8")).toBe(
		"title: Course\r\nlessons: [lesson.prax]\r\n",
	);
	expect(await readFile(join(root, "added.prax"), "utf8")).toBe(source);
	expect(Object.keys((await readIdentityFixture(root)).lessonIds).sort()).toEqual([
		"added.prax",
		"lesson.prax",
	]);
}, 14_242);

it("exports a CRLF course with LF-authored narration anchors and zero unlinked entries", async () => {
	const root = await project();
	await writeFile(
		join(root, "course.yaml"),
		"id: example-course\r\ntitle: Example\r\nnarrationEnabled: true\r\nlessons: [lesson.prax]\r\n",
	);
	await writeFile(
		join(root, "lesson.prax"),
		"---\r\ntitle: Example\r\n---\r\n\r\n# Welcome\r\n\r\nFirst words.\r\nSecond line.\r\n",
	);
	const fixture = await narrationFixture(root, "lesson.prax");
	const item = fixture.items.find((item) => item.segment.target.role === "body");
	if (!item) throw new Error("Missing multiline narration target");
	const sidecar = fixture.update(item.segment.target, {
		script: "Preserved custom narration.",
		reviewedRevision: item.segment.revision,
	});
	await writeFile(
		join(root, "narration.yaml"),
		serializeNarrationSidecarV2(sidecar).replace(/\n/g, "\r\n"),
	);

	const viewerVersionPath = join(root, "viewer-version.json");
	await writeFile(viewerVersionPath, '{"appVersion":"0.3.0","viewerSourceHash":"test"}');
	const input = await buildCourseExportInput({
		manifestPolicy: "write" as const,
		projectDir: root,
		viewerVersionPath,
		completionThreshold: 0.8,
		scope: "course",
	});
	expect(JSON.stringify(input.blocks)).not.toContain("\\r");
	expect(
		(
			(input.blocks.find((block) => block.type === "pageBreak")?.data._narrationSegments ??
				[]) as Array<{
				script: string;
				target: { id: string };
			}>
		).find((segment) => segment.target.id === item.segment.target.id)?.script,
	).toBe("Preserved custom narration.");
	const inspection = await inspectProjectV1(root, "test");
	expect(inspection.lessons.map((lesson) => lesson.unlinkedNarrationCount)).toEqual([0]);
	const result = await exportProject({
		manifestPolicy: "write" as const,
		projectDir: root,
		format: "html",
		exportAssetsDir: resolve(import.meta.dirname, "../../../resources/export-assets"),
		scope: "course",
		fallbackCompletionThreshold: 0.8,
		enforceAccessibility: true,
	});
	expect(result).toMatchObject({ title: "Example", pageCount: 1 });
	if (!("zip" in result)) throw new Error("HTML export did not return a ZIP");
	expect([...result.zip.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
});
