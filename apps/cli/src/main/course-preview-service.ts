import path from "node:path";
import {
	type CoursePreviewDeployment,
	compileCourse,
	deployCourse,
} from "@praxity/export-pipeline";
import { assertViewerAssetsReady } from "@praxity/export-pipeline/bundle-viewer";
import type { ProjectNarrationWarning } from "../shared/narration-sidecar";
import type { DesignWarning } from "../shared/settings-inheritance";
import {
	buildCourseExportInput,
	ProjectLessonPreparation,
} from "./export/build-export-input-from-project";
import { ProjectAssetInventory } from "./export/project-asset-inventory";
import { CourseIdentitySession } from "./identity-store";
import { resolveCompletionSettings } from "./project-config";
import { withProjectFileTransaction } from "./project-file-transactions";

export interface HostedCourseArtifact {
	readonly entryUrl: string;
	release(): Promise<void>;
}

export type HostedCourseDeployment = CoursePreviewDeployment & {
	lessonFiles?: Record<string, string>;
	editorSeq?: number;
	sourceRevisions?: Record<string, string>;
};

export interface CanvasPreviewDescriptor {
	warnings?: ProjectNarrationWarning[];
	designWarnings?: DesignWarning[];
	entryUrl: string;
	courseId: string;
	coreRevision: string;
	responseRevision: string;
	pages: Array<{ id: string; slug: string }>;
}

export class CoursePreviewService {
	private readonly canvas = new Map<
		string,
		{ start: number; hosted: HostedCourseArtifact; descriptor: CanvasPreviewDescriptor }
	>();
	private readonly building = new Set<Promise<CanvasPreviewDescriptor>>();
	private canvasStart = 0;
	private closed = false;
	private assetInventory?: ProjectAssetInventory;
	private lessonPreparation?: ProjectLessonPreparation;
	private identitySession?: CourseIdentitySession;

	constructor(
		private readonly options: {
			getProjectDir: () => string | null;
			getExportAssetsDir: () => string;
			getWorkspacePath: (projectDir: string) => string | null;
			getFallbackCompletionThreshold: () => number;
			hostCourseArtifact: (deployment: HostedCourseDeployment) => Promise<HostedCourseArtifact>;
			inheritWorkspaceSettings?: boolean;
			manifestPolicy?: "read-only";
			temporaryRoot?: string;
			reviewAnswers?: boolean;
			adviceLocale?: "en" | "fr";
		},
	) {}

	buildCanvas(
		session?: CourseIdentitySession,
		editorSeq?: number,
	): Promise<CanvasPreviewDescriptor> {
		if (this.closed) return Promise.reject(new Error("Course preview service is closed"));
		const task = this.compile(session, editorSeq, ++this.canvasStart);
		this.building.add(task);
		void task.then(
			() => this.building.delete(task),
			() => this.building.delete(task),
		);
		return task;
	}

	canvasHead(): CanvasPreviewDescriptor | undefined {
		return [...this.canvas.values()].sort((a, b) => b.start - a.start)[0]?.descriptor;
	}

	private async compile(
		session: CourseIdentitySession | undefined,
		editorSeq: number | undefined,
		canvasStart: number,
	): Promise<CanvasPreviewDescriptor> {
		const projectDir = this.options.getProjectDir();
		if (!projectDir) throw new Error("No project is currently open.");
		const exportAssetsDir = this.options.getExportAssetsDir();
		await assertViewerAssetsReady(exportAssetsDir, "html");
		const workspacePath = this.options.getWorkspacePath(projectDir);
		const input = await withProjectFileTransaction(
			projectDir,
			async (root) => {
				if (session) this.identitySession = session;
				else if (this.identitySession?.projectDir !== root)
					this.identitySession = new CourseIdentitySession(root);
				if (this.assetInventory?.projectDir !== root)
					this.assetInventory = new ProjectAssetInventory(root);
				if (this.lessonPreparation?.projectDir !== root)
					this.lessonPreparation = new ProjectLessonPreparation(root);
				const assetInventory = this.assetInventory;
				return buildCourseExportInput({
					identitySession: this.identitySession,
					mode: "preview",
					assetInventory,
					lessonPreparation: this.lessonPreparation,
					projectDir: root,
					adviceLocale: this.options.adviceLocale,
					...(await resolveCompletionSettings({
						projectDir: root,
						fallbackCompletionThreshold: this.options.getFallbackCompletionThreshold(),
						adviceLocale: this.options.adviceLocale,
					})),
					viewerVersionPath: path.join(exportAssetsDir, "viewer.version.json"),
					workspacePath,
					inheritWorkspaceSettings: this.options.inheritWorkspaceSettings,
					manifestPolicy: "read-only",
					scope: "course",
				});
			},
			"read",
		);
		const reviewMode = this.options.reviewAnswers === true;
		const artifact = await compileCourse(reviewMode ? { ...input, reviewMode } : input, {
			mode: "desktop",
			prebuiltAssetsDir: exportAssetsDir,
			projectDir,
			temporaryRoot: this.options.temporaryRoot,
		});
		try {
			const deployment = await deployCourse(
				artifact,
				reviewMode ? { format: "standalone", reviewMode } : { format: "standalone" },
			);
			const hosted = await this.options.hostCourseArtifact({
				...deployment,
				editorSeq,
				sourceRevisions: input.sourceRevisions,
				lessonFiles: input.lessonFiles,
				dispose: async () => {
					try {
						await deployment.dispose();
					} finally {
						await artifact.dispose();
					}
				},
			});
			const descriptor = {
				warnings: input.warnings,
				designWarnings: input.designWarnings,
				entryUrl: hosted.entryUrl,
				courseId: artifact.manifest.courseId,
				coreRevision: artifact.manifest.revision,
				responseRevision: deployment.manifest.revision,
				pages: artifact.manifest.pages.map(({ id, slug }) => ({ id, slug })),
			};
			const key = hosted.entryUrl;
			const existing = this.canvas.get(key);
			if (existing) {
				existing.start = Math.max(existing.start, canvasStart);
				await hosted.release();
			} else this.canvas.set(key, { start: canvasStart, hosted, descriptor });
			const oldest = [...this.canvas.entries()].sort((a, b) => a[1].start - b[1].start);
			for (const [key, entry] of oldest.slice(0, Math.max(0, oldest.length - 4))) {
				this.canvas.delete(key);
				await entry.hosted.release();
			}
			return descriptor;
		} catch (error) {
			await artifact.dispose();
			throw error;
		}
	}

	invalidateAssets(file?: string): void {
		this.assetInventory?.invalidate(file);
		if (file === undefined) {
			this.identitySession?.invalidate();
			this.lessonPreparation?.invalidate();
		}
	}

	async dispose(): Promise<void> {
		this.closed = true;
		await Promise.allSettled([...this.building]);
		const hosted = [...this.canvas.values()].map((entry) => entry.hosted);
		this.canvas.clear();
		this.assetInventory = undefined;
		this.lessonPreparation?.invalidate();
		this.lessonPreparation = undefined;
		this.identitySession?.invalidate();
		this.identitySession = undefined;
		await Promise.all(hosted.map((artifact) => artifact.release()));
	}
}
