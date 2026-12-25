import { createHash } from "node:crypto";
import { join } from "node:path";
import { type IdentityOperation, serializeIdentity } from "@praxity/content-identity";
import {
	type CourseGlossary,
	type DialogueCast,
	lessonDisplayBlocks,
	type ReadLessonResult,
	readLesson,
	resolveDialogueSpeakers,
} from "@praxity/grammar";
import { OldFormatError } from "../shared/old-format-error";
import { readCourseManifestData } from "./course-manifest-io";
import {
	type CourseIdentitySession,
	type ResolvedCourseIdentity,
	readCourseIdentity,
	resolveCourseIdentity,
} from "./identity-store";
import { readFileWithin } from "./path-security";
import { withProjectFileTransaction } from "./project-file-transactions";

function assertLessonFilename(filename: string): void {
	if (!/^[^/\\]+\.prax$/i.test(filename) || filename === ".prax")
		throw Object.assign(new Error("Invalid lesson filename"), { code: "ELESSONPATH" });
}
export function refuseGrammar3(
	filename: string,
	source: string,
	lessonReads?: Map<string, ReadLessonResult>,
): void {
	const read = lessonReads?.get(source) ?? readLesson(source);
	if (read.tree.stream.source !== source) throw new Error("Parsed lesson source revision differs");
	lessonReads?.set(source, read);
	if (read.errors.some((error) => error.messageRef.key === "grammar.v4.grammar-3"))
		throw new OldFormatError([filename]);
}
const digest = (source: string) => createHash("sha256").update(source).digest("hex");

export async function readLessonSource(
	courseDir: string,
	filename: string,
	options: {
		lessonReads?: Map<string, ReadLessonResult>;
	} = {},
): Promise<string> {
	assertLessonFilename(filename);
	return withProjectFileTransaction(
		courseDir,
		async (root) => {
			const bytes = (await readFileWithin(root, join(root, filename))) as Buffer;
			const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
			refuseGrammar3(filename, source, options.lessonReads);
			return source;
		},
		"read",
	);
}

export async function admitLessonSources(
	courseDir: string,
	filenames: readonly string[],
	options: Parameters<typeof readLessonSource>[2] = {},
): Promise<void> {
	const old: string[] = [];
	for (const filename of filenames)
		try {
			await readLessonSource(courseDir, filename, options);
		} catch (error) {
			if (!(error instanceof OldFormatError)) throw error;
			old.push(filename);
		}
	if (old.length) throw new OldFormatError(old);
}

export async function resolveLessonSources(
	courseDir: string,
	sources: Readonly<Record<string, string>> = {},
	options: {
		identitySession?: CourseIdentitySession;
		strict?: boolean;
		operations?: readonly IdentityOperation[];
		lessonReads?: Map<string, ReadLessonResult>;
	} = {},
): Promise<ResolvedCourseIdentity> {
	return withProjectFileTransaction(
		courseDir,
		async (root) => {
			const { lessonFilesOnDisk } = await readCourseManifestData(root);
			return options.strict
				? resolveCourseIdentity(root, { lessonPaths: lessonFilesOnDisk, sources, ...options })
				: readCourseIdentity(root, { lessonPaths: lessonFilesOnDisk, sources, ...options });
		},
		"read",
	);
}

export async function resolveLessonSourcesForWrite(
	courseDir: string,
	sources: Readonly<Record<string, string>> = {},
	options: Parameters<typeof resolveLessonSources>[2] = {},
): Promise<ResolvedCourseIdentity> {
	return withProjectFileTransaction(
		courseDir,
		async (root) => {
			const { lessonFilesOnDisk } = await readCourseManifestData(root);
			return resolveCourseIdentity(root, { lessonPaths: lessonFilesOnDisk, sources, ...options });
		},
		"write",
	);
}

export async function parseLessonSource(
	courseDir: string,
	filename: string,
	source: string,
	options: {
		cast?: DialogueCast;
		glossary?: CourseGlossary;
		identity?: ResolvedCourseIdentity;
	} = {},
) {
	assertLessonFilename(filename);
	const lessonReads = new Map<string, ReadLessonResult>();
	const admitted = options.identity?.lessons.get(filename);
	if (admitted?.tree.stream.source === source) lessonReads.set(source, admitted);
	refuseGrammar3(filename, source, lessonReads);
	const resolved =
		options.identity ??
		(await resolveLessonSources(courseDir, { [filename]: source }, { lessonReads }));
	const parsed = resolved.lessons.get(filename);
	if (!parsed || parsed.tree.stream.source !== source)
		throw new Error(`Identity source revision differs for ${filename}`);
	const head = resolved.identity.heads.find((head) => head.path === filename);
	const snapshot = resolved.identity.snapshots.find(
		(snapshot) => digest(serializeIdentity(snapshot)) === head?.head,
	);
	if (!snapshot) throw new Error(`Identity snapshot missing for ${filename}`);
	const { blocks, warnings: dialogueWarnings } = resolveDialogueSpeakers(
		parsed.blocks,
		options.cast,
	);
	return {
		...parsed,
		blocks,
		displayBlocks: options.glossary?.size
			? resolveDialogueSpeakers(lessonDisplayBlocks(parsed, options.glossary), options.cast).blocks
			: blocks,
		dialogueWarnings,
		lessonId: snapshot.lessonId,
		courseId: resolved.identity.course.courseId,
		revision: snapshot.sourceHash,
		identity: resolved,
	};
}
