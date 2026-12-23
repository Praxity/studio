import { randomUUID } from "node:crypto";
import { mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	assertViewerAssetsReady: vi.fn(),
	buildCourseExportInput: vi.fn(),
	compileCourse: vi.fn(),
	deployCourse: vi.fn(),
	hostCourseArtifact: vi.fn(),
}));

vi.mock("@praxity/export-pipeline/bundle-viewer", () => ({
	assertViewerAssetsReady: mocks.assertViewerAssetsReady,
}));
vi.mock("@praxity/export-pipeline", () => ({
	compileCourse: mocks.compileCourse,
	deployCourse: mocks.deployCourse,
}));
vi.mock("../export/build-export-input-from-project", async (importOriginal) => ({
	...(await importOriginal<typeof import("../export/build-export-input-from-project")>()),
	buildCourseExportInput: mocks.buildCourseExportInput,
}));

import { CoursePreviewService } from "../course-preview-service";

describe("CoursePreviewService", () => {
	let projectDir: string;
	beforeEach(async () => {
		projectDir = await mkdtemp(join(tmpdir(), "preview-admission-"));
		vi.clearAllMocks();
	});
	afterEach(async () => {
		await rm(projectDir, { recursive: true, force: true });
	});

	it("owns the artifact and hosted deployment until the service closes", async () => {
		const alias = join(projectDir, "alias");
		await symlink(projectDir, alias, "junction");
		const artifact = {
			manifest: {
				courseId: "course-1",
				revision: "a".repeat(64),
				pages: [{ id: "page-1", slug: "welcome" }],
			},
			dispose: vi.fn().mockResolvedValue(undefined),
		};
		const deployment = {
			manifest: { revision: "b".repeat(64) },
			dispose: vi.fn().mockResolvedValue(undefined),
		};
		const entryUrl = `praxity-course://${"c".repeat(32)}/r/${"b".repeat(64)}/index.html`;
		mocks.buildCourseExportInput.mockResolvedValue({ courseId: "course-1" });
		mocks.compileCourse.mockResolvedValue(artifact);
		mocks.deployCourse.mockResolvedValue(deployment);
		mocks.hostCourseArtifact.mockImplementation(async (ownedDeployment) => ({
			entryUrl,
			release: vi.fn(() => ownedDeployment.dispose()),
		}));
		const service = new CoursePreviewService({
			getProjectDir: () => alias,
			getExportAssetsDir: () => "/app/export-assets",
			getWorkspacePath: () => "/project",
			getFallbackCompletionThreshold: () => 0.8,
			hostCourseArtifact: mocks.hostCourseArtifact,
		});

		const descriptor = await service.buildCanvas();
		const retained = mocks.buildCourseExportInput.mock.calls[0][0].assetInventory;
		const preparation = mocks.buildCourseExportInput.mock.calls[0][0].lessonPreparation;
		expect(retained.projectDir).toBe(await realpath(projectDir));
		expect(preparation.projectDir).toBe(await realpath(projectDir));
		await service.buildCanvas();
		expect(mocks.buildCourseExportInput.mock.calls[1][0].assetInventory).toBe(retained);
		expect(mocks.buildCourseExportInput.mock.calls[1][0].lessonPreparation).toBe(preparation);

		expect(mocks.assertViewerAssetsReady).toHaveBeenCalledWith("/app/export-assets", "html");
		expect(mocks.deployCourse).toHaveBeenCalledWith(artifact, { format: "standalone" });
		expect(descriptor).toMatchObject({
			entryUrl,
			courseId: "course-1",
			coreRevision: "a".repeat(64),
			responseRevision: "b".repeat(64),
			pages: [{ id: "page-1", slug: "welcome" }],
		});
		expect(deployment.dispose).toHaveBeenCalledOnce();
		expect(artifact.dispose).toHaveBeenCalledOnce();
		await service.dispose();
		expect(deployment.dispose).toHaveBeenCalledTimes(2);
		expect(artifact.dispose).toHaveBeenCalledTimes(2);
	});

	it.each([true, false])(
		"compiles and deploys answer keys only for the canvas of a review session (review %s)",
		async (reviewAnswers) => {
			const artifact = {
				manifest: { courseId: "course-1", revision: "a".repeat(64), pages: [] },
				dispose: vi.fn().mockResolvedValue(undefined),
			};
			mocks.buildCourseExportInput.mockResolvedValue({ courseId: "course-1" });
			mocks.compileCourse.mockResolvedValue(artifact);
			mocks.deployCourse.mockResolvedValue({
				manifest: { revision: "b".repeat(64) },
				dispose: vi.fn().mockResolvedValue(undefined),
			});
			mocks.hostCourseArtifact.mockImplementation(async () => ({
				entryUrl: `http://127.0.0.1/preview/${randomUUID()}/index.html`,
				release: vi.fn().mockResolvedValue(undefined),
			}));
			const service = new CoursePreviewService({
				getProjectDir: () => projectDir,
				getExportAssetsDir: () => "/app/export-assets",
				getWorkspacePath: () => null,
				getFallbackCompletionThreshold: () => 0.8,
				hostCourseArtifact: mocks.hostCourseArtifact,
				reviewAnswers,
			});

			await service.buildCanvas();

			expect(mocks.compileCourse.mock.calls.map(([input]) => input.reviewMode)).toEqual([
				reviewAnswers ? true : undefined,
			]);
			expect(mocks.deployCourse.mock.calls.map(([, target]) => target)).toEqual([
				reviewAnswers ? { format: "standalone", reviewMode: true } : { format: "standalone" },
			]);
		},
	);

	it("disposes the core artifact when deployment or hosting fails", async () => {
		const artifact = {
			manifest: { courseId: "course-1", revision: "a".repeat(64), pages: [] },
			dispose: vi.fn().mockResolvedValue(undefined),
		};
		mocks.buildCourseExportInput.mockResolvedValue({ courseId: "course-1" });
		mocks.compileCourse.mockResolvedValue(artifact);
		mocks.deployCourse.mockRejectedValue(new Error("deployment failed"));
		const service = new CoursePreviewService({
			getProjectDir: () => projectDir,
			getExportAssetsDir: () => "/app/export-assets",
			getWorkspacePath: () => "/project",
			getFallbackCompletionThreshold: () => 0.8,
			hostCourseArtifact: mocks.hostCourseArtifact,
		});

		await expect(service.buildCanvas()).rejects.toThrow("deployment failed");
		expect(artifact.dispose).toHaveBeenCalledOnce();
	});
});
