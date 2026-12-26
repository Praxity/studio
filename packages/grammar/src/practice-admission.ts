import { lessonErrorMessage } from "./lesson-error-messages.ts";
import type { ReadLessonResult } from "./read-lesson.ts";
import { lineColumn } from "./v4/lex/index.ts";
import {
	type CourseDiagnostic,
	type CourseGlossary,
	type CourseLesson,
	collapseSpace,
	validateCourse,
} from "./v4/schema.ts";
import type { MessageRef, TreeNode } from "./v4/tree/types.ts";

export interface PracticeSourceDiagnostic {
	code:
		| "practice-no-tracking"
		| "require-not-completable"
		| "item-visibility"
		| "unknown-block-field"
		| "unknown-logic-name"
		| "logic-block-other-page"
		| "choice-invalid-attempts"
		| "private-choice-practice-only"
		| "unsupported-runtime"
		| "highlight-native-pdf-unsupported"
		| "undefined-glossary-term"
		| "conflicting-glossary-definitions";
	message: string;
	messageRef: MessageRef;
	file: string;
	line: number;
	column: number;
	span: { start: number; end: number };
}

const gateCodes: readonly string[] = ["unknown-logic-name", "logic-block-other-page"];

export type PracticeAdmissionLesson = CourseLesson | { path: string; read: ReadLessonResult };

export function readLessonsAt(
	paths: readonly string[],
	reads: ReadonlyMap<string, ReadLessonResult>,
): { path: string; read: ReadLessonResult }[] {
	return paths.flatMap((path) => {
		const read = reads.get(path);
		return read ? [{ path, read }] : [];
	});
}

function sourceDiagnostic(
	diagnostic: CourseDiagnostic,
	code: PracticeSourceDiagnostic["code"],
	locale: string,
): PracticeSourceDiagnostic {
	return {
		code,
		message: lessonErrorMessage(code, locale, diagnostic.message.args),
		messageRef: diagnostic.message,
		file: diagnostic.path,
		line: diagnostic.line,
		column: diagnostic.column,
		span: { start: diagnostic.span.start, end: diagnostic.span.end },
	};
}

export function practiceAdmissionDiagnostics(
	lessons: readonly PracticeAdmissionLesson[],
	locale = "en",
	format: "runtime" | "native-pdf" = "runtime",
	publishedCourse?: readonly string[],
): PracticeSourceDiagnostic[] {
	const check = (checked: readonly PracticeAdmissionLesson[]) =>
		validateCourse(
			checked.map((lesson) => ({
				path: lesson.path,
				tree: "read" in lesson ? lesson.read.tree : lesson.tree,
			})),
		).diagnostics;
	const published = (publishedCourse ?? []).flatMap(
		(path) => lessons.find((lesson) => lesson.path === path) ?? [],
	);
	const refusesPart = (type: unknown) =>
		publishedCourse !== undefined && (format === "runtime" || type === "float");
	const diagnostics: PracticeSourceDiagnostic[] = [
		...check(lessons).filter(
			({ code, message }) =>
				!gateCodes.includes(code) && (code !== "item-visibility" || refusesPart(message.args.type)),
		),
		...check(published).filter(
			({ code, message }) => gateCodes.includes(code) && message.args.holdsNext,
		),
	].flatMap((diagnostic) => {
		if (
			diagnostic.code !== "practice-no-tracking" &&
			diagnostic.code !== "require-not-completable" &&
			diagnostic.code !== "item-visibility" &&
			diagnostic.code !== "unknown-block-field" &&
			diagnostic.code !== "unknown-logic-name" &&
			diagnostic.code !== "logic-block-other-page" &&
			diagnostic.code !== "private-choice-practice-only"
		)
			return [];
		return [sourceDiagnostic(diagnostic, diagnostic.code, locale)];
	});
	for (const lesson of lessons) {
		if (!("read" in lesson)) continue;
		for (const error of lesson.read.errors) {
			if (
				error.messageRef.key !== "grammar.v4.bad-setting-value" ||
				error.messageRef.args.type !== "choice" ||
				error.attribute !== "attempts"
			)
				continue;
			const line = error.line ?? lineColumn(lesson.read.tree.stream.source, error.start).line;
			const code = "choice-invalid-attempts";
			diagnostics.push({
				code,
				message: lessonErrorMessage(code, locale),
				messageRef: {
					key: `grammar.v4.${code}`,
					args: { blockId: error.blockId, line, column: error.column },
				},
				file: lesson.path,
				line,
				column: error.column,
				span: { start: error.start, end: error.end },
			});
		}
	}
	for (const lesson of format === "native-pdf" ? lessons : []) {
		const tree = "read" in lesson ? lesson.read.tree : lesson.tree;
		const visit = (node: TreeNode): void => {
			if (node.type === "highlight") {
				const span = node.header ?? node.span;
				const position = lineColumn(tree.stream.source, span.start);
				const code = "highlight-native-pdf-unsupported";
				diagnostics.push({
					code,
					message: lessonErrorMessage(code, locale),
					messageRef: { key: `grammar.v4.${code}`, args: { ...position, type: "highlight" } },
					file: lesson.path,
					...position,
					span: { start: span.start, end: span.end },
				});
				return;
			}
			node.children.forEach(visit);
		};
		visit(tree.root);
	}
	return diagnostics;
}

export class CoursePracticeAdmissionError extends Error {
	readonly code: PracticeSourceDiagnostic["code"];
	constructor(readonly diagnostics: PracticeSourceDiagnostic[]) {
		super(
			diagnostics.map((d) => `${d.file}:${d.line}:${d.column}: ${d.code}: ${d.message}`).join("\n"),
		);
		this.name = "CoursePracticeAdmissionError";
		this.code = diagnostics[0].code;
	}
}

export function assertCoursePracticeAdmission(
	lessons: readonly PracticeAdmissionLesson[],
	locale = "en",
	format: "runtime" | "native-pdf" = "runtime",
): void {
	const diagnostics = practiceAdmissionDiagnostics(lessons, locale, format);
	if (diagnostics.length) throw new CoursePracticeAdmissionError(diagnostics);
}

function checkCourseGlossary(
	paths: readonly string[],
	reads: ReadonlyMap<string, ReadLessonResult>,
	locale: string,
) {
	const lessons = readLessonsAt(paths, reads);
	const { diagnostics, glossary } = validateCourse(
		lessons.map(({ path, read }) => ({ path, tree: read.tree })),
	);
	const everyLessonReads = paths.every((path) => reads.get(path)?.hasErrors === false);
	const refusals = diagnostics.flatMap((diagnostic) =>
		diagnostic.code === "conflicting-glossary-definitions" ||
		(diagnostic.code === "undefined-glossary-term" && everyLessonReads)
			? [sourceDiagnostic(diagnostic, diagnostic.code, locale)]
			: [],
	);
	return { refusals, glossary };
}

export function courseGlossaryDiagnostics(
	paths: readonly string[],
	reads: ReadonlyMap<string, ReadLessonResult>,
	locale = "en",
): PracticeSourceDiagnostic[] {
	return checkCourseGlossary(paths, reads, locale).refusals;
}

export function readCourseGlossary(
	paths: readonly string[],
	reads: ReadonlyMap<string, ReadLessonResult>,
	locale = "en",
): CourseGlossary {
	const { refusals, glossary } = checkCourseGlossary(paths, reads, locale);
	if (refusals.length) throw new CoursePracticeAdmissionError(refusals);
	return new Map([...glossary].map(([term, { definition }]) => [term, collapseSpace(definition)]));
}
