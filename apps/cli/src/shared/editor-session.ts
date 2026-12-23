import { z } from "zod";
import { grammarSourceSchema, studioLessonFilenameSchema } from "./ipc-schemas";

export const sourceRevisionSchema = z.string().regex(/^[a-f0-9]{64}$/u);
export const nodeRefSchema = z
	.object({
		kind: z.literal("node"),
		nodeId: z.string().uuid().nullable(),
		path: z.array(z.number().int().nonnegative().safe()),
		fingerprint: sourceRevisionSchema,
	})
	.strict();
export const insertionRefSchema = z
	.object({
		kind: z.literal("insertion"),
		parentId: z.string().uuid().nullable(),
		after: z.string().uuid().nullable(),
		before: z.string().uuid().nullable(),
		parentRef: nodeRefSchema.extend({ nodeId: z.null() }).optional(),
		afterRef: nodeRefSchema.extend({ nodeId: z.null() }).optional(),
		beforeRef: nodeRefSchema.extend({ nodeId: z.null() }).optional(),
	})
	.strict();
const target = z.discriminatedUnion("kind", [nodeRefSchema, insertionRefSchema]);
const safeName = z
	.string()
	.min(1)
	.max(255)
	.refine((name) => name !== "prototype" && !Object.hasOwn(Object.prototype, name));
const offset = z.number().int().nonnegative().safe();
const range = z
	.object({ start: offset, end: offset })
	.strict()
	.refine((range) => range.end >= range.start);
const seedSchema = z
	.object({
		file: studioLessonFilenameSchema,
		target,
		baseRevision: sourceRevisionSchema,
		expectedText: grammarSourceSchema,
		editableText: grammarSourceSchema,
		scope: z.enum(["node", "file"]).optional(),
	})
	.strict();
export const draftSchema = seedSchema
	.extend({
		id: safeName,
		baseText: grammarSourceSchema,
		text: grammarSourceSchema,
		selection: z.tuple([offset, offset]),
		generation: offset,
		status: z.enum(["clean", "dirty", "invalid", "held", "conflict", "orphaned"]),
		diagnostics: z.array(
			z
				.object({
					file: studioLessonFilenameSchema,
					ref: target.nullable(),
					severity: z.enum(["error", "warning", "info"]),
					message: z
						.object({
							key: z
								.string()
								.startsWith("op.")
								.transform((key) => key as `op.${string}`),
							params: z.record(safeName, z.union([z.string(), z.number().finite()])),
						})
						.strict(),
					range: range.optional(),
				})
				.strict(),
		),
		changedAt: z.number().finite(),
		validatedGeneration: z.number().int().min(-1).safe(),
		persistedGeneration: z.number().int().min(-1).safe(),
		persistenceVersion: offset.optional(),
		persistedVersion: z.number().int().min(-1).safe().optional(),
		resolutionEpoch: offset.optional(),
		outside: seedSchema.optional(),
	})
	.strict();
export type Draft = z.output<typeof draftSchema>;
const safeJson = z.unknown().superRefine((input, context) => {
	const visit = (value: unknown): void => {
		if (value === null || typeof value !== "object") return;
		if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
			context.addIssue({ code: "custom", message: "Invalid object prototype" });
			return;
		}
		for (const key of Object.keys(value)) {
			if (key === "prototype" || Object.hasOwn(Object.prototype, key))
				context.addIssue({ code: "custom", message: "Prototype keys are not allowed" });
			else visit((value as Record<string, unknown>)[key]);
		}
	};
	visit(input);
});
export function parseEditorInput<S extends z.ZodTypeAny>(schema: S, input: unknown): z.output<S> {
	safeJson.parse(input);
	return schema.parse(input);
}

export interface CanvasPageScope {
	file?: string;
	editorSeq?: number;
	pageId: string;
	lessonId: string;
	pageIndex: number;
	pageIds?: readonly string[];
	sourceRevisions?: Record<string, string>;
	allLessonPages?: boolean;
}
