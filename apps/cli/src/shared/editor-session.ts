import type { Draft } from "@praxity/editor-core/session";
import type { OperationRefusal } from "@praxity/grammar/src/operations/contract.ts";
import { z } from "zod";
import { grammarSourceSchema, studioLessonFilenameSchema } from "./ipc-schemas";
import type { ProjectWriteResult } from "./project-write-errors";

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
export const clipboardSchema = z
	.object({
		file: studioLessonFilenameSchema,
		text: grammarSourceSchema,
		nodeIds: z.array(z.string().uuid()).min(1),
	})
	.strict()
	.refine((record) => new Set(record.nodeIds).size === record.nodeIds.length);
export type LocalClipboard = z.infer<typeof clipboardSchema>;
export const draftPutSchema = z
	.object({
		draft: draftSchema,
		expectedVersion: z.number().int().min(-1).safe().optional(),
	})
	.strict();
export const draftDeleteSchema = z
	.object({ file: studioLessonFilenameSchema, id: safeName })
	.strict();
const draftRecordSchema = draftSchema.transform((draft): Draft => draft);
export const draftPersistenceOperationSchema = z.discriminatedUnion("action", [
	draftPutSchema.extend({ action: z.literal("put"), draft: draftRecordSchema }),
	draftDeleteSchema.extend({
		action: z.literal("remove"),
		expectedDraft: draftRecordSchema.optional(),
	}),
]);
export type DraftPersistenceOperation = z.infer<typeof draftPersistenceOperationSchema>;
export const draftPersistenceOutcomeSchema = z.discriminatedUnion("status", [
	z
		.object({
			status: z.literal("succeeded"),
			writeResult: z.object({ cleanupError: z.string().optional() }).strict(),
		})
		.strict(),
	z
		.object({
			status: z.literal("refused"),
			code: z.string().min(1),
			reason: z.enum([
				"superseded-generation",
				"metadata-conflict",
				"target-conflict",
				"corrupt-storage",
				"unsafe-path",
				"missing-membership",
				"invalid-input",
				"admission-race",
				"busy",
				"environment",
			]),
			stored: draftRecordSchema.optional(),
		})
		.strict(),
	z.object({ status: z.literal("unknown"), code: z.string().min(1) }).strict(),
]);
export type DraftPersistenceOutcome = z.infer<typeof draftPersistenceOutcomeSchema>;
export type DraftPutResult =
	| {
			ok: false;
			code: "stale" | "conflict";
			message: OperationRefusal["message"];
			reason: "superseded-generation" | "metadata-conflict" | "target-conflict";
			stored: Draft;
	  }
	| { ok: true; writeResult: ProjectWriteResult };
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

export { seedSchema as draftSeedSchema };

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
