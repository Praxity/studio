import { join } from "node:path";
import { type ReadLessonResult, readLesson } from "@praxity/grammar";
import { OldFormatError } from "../shared/old-format-error";
import { readFileWithin } from "./path-security";
import { withProjectFileTransaction } from "./project-file-transactions";

export function assertLessonFilename(filename: string): void {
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
			let source: string;
			try {
				source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
			} catch (error) {
				throw new Error(`Invalid UTF-8 in ${filename}`, { cause: error });
			}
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
