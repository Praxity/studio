import { z } from "zod";

export const studioPortSchema = z.number().int().min(1).max(65_535);

export const grammarSourceSchema = z
	.string()
	.max(5_000_000, "String must contain at most 5000000 character(s)");

export const projectConfigSchema = z.object({
	version: z.number().int().positive(),
	export: z.object({
		format: z.enum(["scorm-1.2", "scorm-2004", "html"]),
		completionThreshold: z.number().min(0).max(1),
		requireKnowledgeChecks: z.boolean().optional(),
		passingScore: z.number().gt(0).max(1).optional(),
	}),
	cloud: z
		.object({
			projectId: z.string(),
		})
		.optional(),
});

export const narrationConfigureSchema = z.object({
	apiKey: z.string().trim().min(1).max(250).nullable(),
	region: z.enum(["eu", "us", "jp"]),
});

export const lessonFilenameSchema = z
	.string()
	.min(1)
	.max(255)
	.regex(/^[^/\\]+\.prax$/i, { message: "Must be a .prax filename" });

export const studioLessonFilenameSchema = lessonFilenameSchema.refine(
	(filename) => !filename.startsWith(".") && !/[:\x00-\x1f]/u.test(filename),
);

export type ExportFormat = "scorm-1.2" | "scorm-2004" | "xapi" | "html" | "pdf";
