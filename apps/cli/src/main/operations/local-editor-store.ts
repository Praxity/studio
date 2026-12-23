import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { z } from "zod";
import { type Draft, draftSchema, parseEditorInput } from "../../shared/editor-session";
import { studioLessonFilenameSchema } from "../../shared/ipc-schemas";
import { createFileWithin, isWithin, readFileWithin } from "../path-security";
import { checkPrivateProjectPath, PrivateProjectPathError } from "../private-project-folder";
import { isProjectRecoveryPath, withProjectFileTransaction } from "../project-file-transactions";

const bucketFields = {
	file: studioLessonFilenameSchema,
	drafts: z.array(draftSchema),
};
const bucketSchema = z
	.object({
		schema: z.literal(2),
		...bucketFields,
	})
	.strict()
	.superRefine((bucket, context) => {
		if (
			bucket.drafts.some((draft) => draft.file !== bucket.file) ||
			new Set(bucket.drafts.map((draft) => draft.id)).size !== bucket.drafts.length
		)
			context.addIssue({ code: "custom", message: "Invalid draft bucket" });
	});
const legacyBucketSchema = z
	.object({ schema: z.literal(1), lessonId: z.string().uuid(), ...bucketFields })
	.strict();
const bucketPath = (file: string) =>
	`${local}/drafts/file-${createHash("sha256").update(file).digest("hex")}.json`;
const local = ".praxity/local";

class DraftStorageError extends Error {
	constructor(
		readonly reason: "corrupt-storage" | "unsafe-path" | "admission-race",
		message: string,
	) {
		super(message);
	}
}
async function checkedLocalPath(
	root: string,
	relative: string,
	allowAbsentCaseAlias = false,
): Promise<{ missing: string[] }> {
	try {
		return await checkPrivateProjectPath(root, relative, { allowAbsentCaseAlias });
	} catch (error) {
		if (!(error instanceof PrivateProjectPathError)) throw error;
		const message =
			error.reason === "link"
				? "Local editor paths cannot be symbolic links"
				: error.reason === "parent"
					? "Local editor parent is not a directory"
					: "Local editor path case alias is not allowed";
		throw new DraftStorageError("unsafe-path", message);
	}
}
async function optionalText(root: string, path: string): Promise<string | null> {
	if ((await checkedLocalPath(root, path)).missing.length) return null;
	return (await readFileWithin(root, join(root, path), "utf8")) as string;
}

type SkippedDraftFile = {
	file: string;
	reason: "unrecognized-file" | "invalid-draft" | "unreadable-file";
};

async function storedDrafts(root: string, skipped: SkippedDraftFile[]) {
	if ((await checkedLocalPath(root, `${local}/drafts`, true)).missing.length) return [];
	if (!(await lstat(join(root, local, "drafts"))).isDirectory())
		throw new DraftStorageError("unsafe-path", "Local draft storage is not a directory");
	const drafts: Draft[] = [];
	for (const filename of await readdir(join(root, local, "drafts"))) {
		if (!/^(?:[a-f0-9-]+|file-[a-f0-9]{64})\.json$/u.test(filename)) {
			skipped.push({ file: filename, reason: "unrecognized-file" });
			continue;
		}
		try {
			const path = `${local}/drafts/${filename}`;
			const text = await optionalText(root, path);
			if (text === null)
				throw new DraftStorageError("admission-race", "Draft disappeared during read");
			const parsed = parseEditorInput(
				z.union([bucketSchema, legacyBucketSchema]),
				JSON.parse(text),
			);
			const bucket = parseEditorInput(bucketSchema, {
				schema: 2,
				file: parsed.file,
				drafts: parsed.drafts,
			});
			if (
				path !==
				(parsed.schema === 1 ? `${local}/drafts/${parsed.lessonId}.json` : bucketPath(bucket.file))
			)
				throw new DraftStorageError(
					"corrupt-storage",
					"Draft lesson identity differs from filename",
				);
			drafts.push(...bucket.drafts);
		} catch (error) {
			if (error instanceof DraftStorageError && error.reason === "unsafe-path") throw error;
			skipped.push({
				file: filename,
				reason:
					error instanceof SyntaxError ||
					error instanceof z.ZodError ||
					error instanceof DraftStorageError
						? "invalid-draft"
						: "unreadable-file",
			});
		}
	}
	return drafts;
}

export class LocalEditorStore {
	constructor(private readonly root: string) {}
	async draftInventory() {
		const skippedDraftFiles: SkippedDraftFile[] = [];
		const drafts = await withProjectFileTransaction(
			this.root,
			(root) => storedDrafts(root, skippedDraftFiles),
			"read",
		);
		return { drafts, skippedDraftFiles };
	}
	async draftExport(destination: string) {
		const { drafts, skippedDraftFiles } = await this.draftInventory();
		const requested = resolve(destination);
		const output = join(await realpath(dirname(requested)), basename(requested));
		const root = await realpath(this.root);
		if (isWithin(join(root, dirname(local)), output) || isProjectRecoveryPath(output))
			throw new DraftStorageError(
				"unsafe-path",
				"Draft exports cannot use metadata or recovery storage",
			);
		await mkdir(output);
		const files = [];
		for (const [index, draft] of drafts.entries()) {
			const name = `draft-${index + 1}.txt`;
			await createFileWithin(output, join(output, name), draft.text, "utf8");
			files.push({ id: draft.id, file: draft.file, path: name });
		}
		return { directory: output, files, skippedDraftFiles };
	}
}
