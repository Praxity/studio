import { createHash, randomUUID } from "node:crypto";
import type {
	OperationFileBase,
	OperationRefusal,
	OperationRefusalCode,
	OperationRequest,
	OperationResult,
	OperationTarget,
} from "@praxity/grammar/src/operations/contract.ts";
import { type AppliedOperation, applyOperation } from "@praxity/operations";
import { z } from "zod";
import {
	insertionRefSchema,
	nodeRefSchema,
	sourceRevisionSchema,
} from "../../shared/editor-session";
import { studioLessonFilenameSchema } from "../../shared/ipc-schemas";
import type { ProjectWriteResult } from "../../shared/project-write-errors";
import { readCourseManifestData } from "../course-manifest-io";
import {
	CourseIdentitySession,
	type IdentityRetiredLocation,
	IdentityRetirementError,
	IdentitySourceError,
	identitySourceError,
	persistCourseIdentity,
	projectWriteRefusal,
	type ResolvedCourseIdentity,
	readCourseIdentity,
	resolveCourseIdentity,
	resolveReadOperation,
} from "../identity-store";
import { readLessonSource } from "../lesson-source";
import { acknowledgeProjectWrite, withProjectFileTransaction } from "../project-file-transactions";

import { admitCanvasText } from "./canvas-text-bindings";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const lessonPath = studioLessonFilenameSchema;
const revision = sourceRevisionSchema;
const nodeRef = nodeRefSchema;
const insertionRef = insertionRefSchema;
const canvasTextRequestSchema = z
	.object({
		transactionId: z.string().min(1),
		operation: z.literal("setText"),
		file: lessonPath,
		nodeId: z.string().min(1),
		baseRevision: revision,
		expectedText: z.string(),
		field: z.string().min(1),
		text: z.string(),
	})
	.strict();
const requestSchema = z
	.object({
		transactionId: z.string().min(1),
		operation: z.string().min(1),
		files: z.array(z.object({ path: lessonPath, baseRevision: revision }).strict()).nonempty(),
		targets: z
			.array(
				z
					.object({
						file: lessonPath,
						ref: z.discriminatedUnion("kind", [nodeRef, insertionRef]),
						expectedText: z.string().optional(),
						inline: z
							.object({
								start: z.number().int().nonnegative().safe(),
								end: z.number().int().nonnegative().safe(),
								expectedText: z.string(),
							})
							.strict()
							.optional(),
					})
					.strict(),
			)
			.nonempty(),
		args: z
			.unknown()
			.refine((args) => !args || typeof args !== "object" || !Object.hasOwn(args, "__proto__"))
			.pipe(z.record(z.string(), z.unknown())),
	})
	.strict()
	.superRefine((request, context) => {
		if (
			new Set(request.files.map((file) => file.path)).size !== request.files.length ||
			request.targets.some(
				(target) =>
					!request.files.some((file) => file.path === target.file) ||
					(target.ref.kind === "node" && target.expectedText === undefined) ||
					(target.inline && target.inline.end < target.inline.start),
			)
		) {
			context.addIssue({ code: z.ZodIssueCode.custom, message: "invalid-args" });
		}
	});

export type OperationServiceResult =
	| (OperationResult & {
			writeResult: ProjectWriteResult;
			correspondence: NonNullable<ResolvedCourseIdentity["correspondence"]>;
	  })
	| (OperationRefusal & {
			retirements?: IdentityRetiredLocation[];
			sourceError?: SourceRefusal;
	  });
export type SourceRefusal = Pick<IdentitySourceError, "file" | "line" | "diagnostic" | "intended">;
interface OperationOptions {
	expectedRevision?: OperationFileBase;
}
const refusal = (
	transactionId: string,
	code: OperationRefusalCode,
	target?: OperationTarget,
): OperationRefusal => ({
	ok: false,
	transactionId,
	code,
	message: { key: `op.${code}`, params: {} },
	...(target ? { file: target.file } : {}),
	...(target?.ref.kind === "node" && target.ref.nodeId ? { member: target.ref.nodeId } : {}),
});
const sourceRefusal = (transactionId: string, error: IdentitySourceError) => ({
	...refusal(transactionId, error.code === "bad_yaml" ? "bad-yaml" : "source-invalid"),
	file: error.file,
	sourceError: {
		file: error.file,
		line: error.line,
		diagnostic: error.diagnostic,
		intended: error.intended,
	},
});
export const operationTransactionId = (input: unknown) =>
	typeof input === "object" &&
	input !== null &&
	"transactionId" in input &&
	typeof input.transactionId === "string"
		? input.transactionId
		: "";

export class OperationService {
	private readonly canvasIdentitySession: CourseIdentitySession;
	private readonly committed = new Set<string>();
	constructor(
		private readonly root: string,
		private readonly identitySession?: CourseIdentitySession,
	) {
		this.canvasIdentitySession = identitySession ?? new CourseIdentitySession(root);
	}

	async canvasTextApply(input: unknown): Promise<OperationServiceResult> {
		const parsed = canvasTextRequestSchema.safeParse(input);
		if (!parsed.success) return refusal(operationTransactionId(input), "invalid-args");
		const request = parsed.data;
		return this.write(request.transactionId, async (root) => {
			const current = await this.snapshot(root, true, this.canvasIdentitySession);
			const admitted = admitCanvasText(current, request);
			if ("ok" in admitted) return admitted;
			return this.apply(admitted, {
				expectedRevision: { path: request.file, baseRevision: request.baseRevision },
			});
		});
	}

	async canvasTextResolve(input: unknown): ReturnType<OperationService["resolve"]> {
		const parsed = canvasTextRequestSchema.safeParse(input);
		if (!parsed.success) return refusal(operationTransactionId(input), "invalid-args");
		const request = parsed.data;
		return withProjectFileTransaction(
			this.root,
			async (root) => {
				const current = await this.snapshot(root, true, this.canvasIdentitySession);
				const admitted = admitCanvasText(current, request);
				if ("ok" in admitted) return admitted;
				return this.resolve(admitted, {
					expectedRevision: { path: request.file, baseRevision: request.baseRevision },
				});
			},
			"read",
			false,
		);
	}

	async resolve(
		input: unknown,
		options: OperationOptions = {},
	): Promise<OperationResult | (OperationRefusal & { sourceError?: SourceRefusal })> {
		const parsed = requestSchema.safeParse(input);
		if (!parsed.success) return refusal(operationTransactionId(input), "invalid-args");
		return withProjectFileTransaction(
			this.root,
			async (root) => {
				const current = await this.snapshot(root, true);
				const sourceError = identitySourceError(
					current,
					parsed.data.targets.map((target) => target.file),
				);
				if (sourceError) return sourceRefusal(parsed.data.transactionId, sourceError);
				const planned = this.plan(parsed.data, current, options.expectedRevision, true);
				if (
					!planned.ok &&
					planned.member &&
					!current.identity.sourceMappings.some((node) => node.id === planned.member)
				) {
					const { member: _member, ...refused } = planned;
					return refused;
				}
				return planned;
			},
			"read",
		);
	}

	async apply(input: unknown, options: OperationOptions = {}): Promise<OperationServiceResult> {
		const parsed = requestSchema.safeParse(input);
		if (!parsed.success) return refusal(operationTransactionId(input), "invalid-args");
		return this.write(parsed.data.transactionId, async (root) => {
			if (this.committed.has(parsed.data.transactionId))
				return refusal(parsed.data.transactionId, "not-allowed");
			const current = await this.snapshot(root);
			const sourceError = identitySourceError(
				current,
				parsed.data.targets.map((target) => target.file),
			);
			if (sourceError) throw sourceError;
			const planned = this.plan(parsed.data, current, options.expectedRevision);
			if (!planned.ok) return projectWriteRefusal(current, planned);
			const writeResult = await this.commit(root, current, planned);
			if (!writeResult) return refusal(parsed.data.transactionId, "conflict");
			this.committed.add(parsed.data.transactionId);
			return {
				...publicResult(planned),
				correspondence: writeResult.identity.correspondence ?? [],
				writeResult: writeResult.writeResult,
			};
		});
	}

	private async write(
		transactionId: string,
		work: (root: string) => Promise<OperationServiceResult>,
	): Promise<OperationServiceResult> {
		let result: OperationServiceResult | undefined;
		const acknowledgement = await acknowledgeProjectWrite(
			withProjectFileTransaction(
				this.root,
				async (root) => {
					result = await work(root);
					return result;
				},
				"write",
				false,
			),
		).catch((error: unknown) => {
			if (error instanceof IdentityRetirementError) {
				result = {
					...refusal(transactionId, "identity-retirement-pending"),
					retirements: error.retirements,
				};
				return {};
			}
			if (error instanceof IdentitySourceError) {
				result = sourceRefusal(transactionId, error);
				return {};
			}
			throw error;
		});
		if (!result) throw new Error("Operation write returned no result");
		return result.ok
			? { ...result, writeResult: { ...result.writeResult, ...acknowledgement } }
			: result;
	}

	private async snapshot(root: string, readOnly = false, identitySession = this.identitySession) {
		const { lessonFilesOnDisk } = await readCourseManifestData(root);
		const lessonReads = identitySession?.lessonReads() ?? new Map();
		for (const file of lessonFilesOnDisk) {
			lessonPath.parse(file);
			await readLessonSource(root, file, { lessonReads });
		}
		return (readOnly ? readCourseIdentity : resolveCourseIdentity)(root, {
			lessonPaths: lessonFilesOnDisk,
			lessonReads,
			identitySession,
		});
	}

	private plan(
		request: OperationRequest,
		current: ResolvedCourseIdentity,
		expectedRevision?: OperationFileBase,
	): AppliedOperation | OperationRefusal;
	private plan(
		request: OperationRequest,
		current: ResolvedCourseIdentity,
		expectedRevision: OperationFileBase | undefined,
		readOnly: true,
	): OperationResult | OperationRefusal;
	private plan(
		request: OperationRequest,
		current: ResolvedCourseIdentity,
		expectedRevision?: OperationFileBase,
		readOnly = false,
	): AppliedOperation | OperationResult | OperationRefusal {
		if (expectedRevision) {
			const lesson = current.lessons.get(expectedRevision.path);
			if (!lesson || digest(lesson.tree.stream.source) !== expectedRevision.baseRevision)
				return refusal(request.transactionId, "stale");
		}
		if (
			["applyInverse", "cutBlocks", "copyBlocks", "pasteBlocks", "discardCut"].includes(
				request.operation,
			)
		)
			return refusal(request.transactionId, "not-allowed");
		const targets: OperationTarget[] = [];
		for (const base of request.files)
			if (!current.lessons.has(base.path)) return refusal(request.transactionId, "not-allowed");
		for (const target of request.targets) {
			const lesson = current.lessons.get(target.file);
			const base = request.files.find((file) => file.path === target.file);
			if (!lesson || !base) return refusal(request.transactionId, "invalid-args", target);
			const source = lesson.tree.stream.source;
			if (target.ref.kind !== "node") {
				if (base.baseRevision !== digest(source))
					return refusal(request.transactionId, "stale", target);
				targets.push(target);
				continue;
			}
			const ref = target.ref;
			const found = findNode(current, target.file, ref);
			if (!found.node) return refusal(request.transactionId, found.code, target);
			const node = found.node;
			if (source.slice(node.span.start, node.span.end) !== target.expectedText)
				return refusal(request.transactionId, "conflict", target);
			const inline = target.inline;
			if (inline && base.baseRevision !== digest(source)) {
				return refusal(request.transactionId, "stale", target);
			}
			targets.push({
				...target,
				ref: { kind: "node", nodeId: node.id, path: node.path, fingerprint: node.fingerprint },
				...(inline ? { inline } : {}),
			});
		}
		const files = sourceFiles(current);
		for (const base of request.files) {
			if (
				!request.targets.some((target) => target.file === base.path) &&
				base.baseRevision !== digest(current.lessons.get(base.path)?.tree.stream.source ?? "")
			)
				return refusal(request.transactionId, "stale");
		}
		const prepared = {
			...request,
			targets,
			files: files.map((file) => ({ path: file.path, baseRevision: digest(file.source) })),
		};
		const planned = readOnly
			? resolveReadOperation(current, prepared)
			: applyOperation(files, prepared, {
					identity: current.identity,
					activeHistoryIds: current.activeHistoryIds,
					readerRoles: true,
					allocateId: randomUUID,
					digest,
				});
		if (
			planned.ok &&
			planned.files.some(
				(file) =>
					file.fromRevision !== file.toRevision &&
					!request.files.some((base) => base.path === file.path),
			)
		)
			return refusal(request.transactionId, "invalid-args");
		return planned;
	}

	private async commit(
		root: string,
		current: ResolvedCourseIdentity,
		planned: AppliedOperation,
	): Promise<{ identity: ResolvedCourseIdentity; writeResult: ProjectWriteResult } | null> {
		try {
			const resolved = await resolveCourseIdentity(root, {
				lessonPaths: [...current.lessons.keys()],
				operationBase: current,
				operationPlan: planned,
				identitySession: this.identitySession,
				sources: Object.fromEntries(planned.history.after.map((file) => [file.path, file.source])),
				operations: planned.evidence,
			});
			const durable = await persistCourseIdentity(root, resolved);
			if (!durable.writeResult)
				throw new Error("Operation persistence returned no acknowledgement");
			return { identity: durable, writeResult: durable.writeResult };
		} catch (error) {
			if ((error as { code?: string } | null)?.code === "ECONFLICT") return null;
			throw error;
		}
	}
}

function findNode(
	current: ResolvedCourseIdentity,
	file: string,
	ref: { nodeId: string | null; fingerprint: string },
) {
	const matches = current.identity.sourceMappings.filter(
		(node) =>
			node.file === file &&
			(ref.nodeId ? node.id === ref.nodeId : node.fingerprint === ref.fingerprint),
	);
	if (!matches.length) return { code: "orphaned" as const, node: undefined };
	if (matches.length !== 1) return { code: "ambiguous" as const, node: undefined };
	return { code: undefined, node: matches[0] };
}

function sourceFiles(current: ResolvedCourseIdentity) {
	return [...current.lessons]
		.filter(([path]) => !identitySourceError(current, [path]))
		.map(([path, lesson]) => ({
			path,
			source: lesson.tree.stream.source,
		}));
}
function publicResult({
	identity: _identity,
	evidence: _evidence,
	history: _history,
	clipboard: _clipboard,
	clipboardText: _clipboardText,
	...result
}: AppliedOperation): OperationResult {
	return structuredClone(result);
}
