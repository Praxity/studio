import { choiceFactError } from "@praxity/content-model";
import { type PracticeDiagnosticCode, practiceDiagnosticMessage } from "./practice-diagnostics.ts";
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
		| "choice-invalid-attempts"
		| "private-choice-practice-only"
		| "blank-answer-glossary-term"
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

export type PracticeAdmissionLesson = CourseLesson | { path: string; read: ReadLessonResult };

function sourceDiagnostic(
	diagnostic: CourseDiagnostic,
	code: Extract<PracticeDiagnosticCode, PracticeSourceDiagnostic["code"]>,
	locale: string,
): PracticeSourceDiagnostic {
	return {
		code,
		message: practiceDiagnosticMessage(code, locale, undefined, diagnostic.message.args),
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
): PracticeSourceDiagnostic[] {
	const diagnostics: PracticeSourceDiagnostic[] = validateCourse(
		lessons.map((lesson) => ({
			path: lesson.path,
			tree: "read" in lesson ? lesson.read.tree : lesson.tree,
		})),
	).diagnostics.flatMap((diagnostic) => {
		if (
			diagnostic.code !== "practice-no-tracking" &&
			diagnostic.code !== "require-not-completable" &&
			diagnostic.code !== "private-choice-practice-only"
		)
			return [];
		return [sourceDiagnostic(diagnostic, diagnostic.code, locale)];
	});
	for (const lesson of lessons) {
		if (!("read" in lesson)) continue;
		for (const error of lesson.read.errors) {
			const blankTerm = error.messageRef.key === "grammar.v4.blank-answer-glossary-term";
			if (
				!blankTerm &&
				(error.messageRef.key !== "grammar.v4.bad-setting-value" ||
					error.messageRef.args.type !== "choice" ||
					error.attribute !== "attempts")
			)
				continue;
			const line = error.line ?? lineColumn(lesson.read.tree.stream.source, error.start).line;
			const code = blankTerm ? "blank-answer-glossary-term" : "choice-invalid-attempts";
			diagnostics.push({
				code,
				message: blankTerm
					? practiceDiagnosticMessage("blank-answer-glossary-term", locale)
					: choiceFactError(error.blockId, "attempts", locale).message,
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
					message: practiceDiagnosticMessage(code, locale),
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
	const lessons = paths.flatMap((path) => {
		const read = reads.get(path);
		return read ? [{ path, read }] : [];
	});
	const { diagnostics, glossary } = validateCourse(
		lessons.map(({ path, read }) => ({ path, tree: read.tree })),
	);
	const refusals = lessons.some(({ read }) => read.hasErrors)
		? []
		: diagnostics.flatMap((diagnostic) =>
				diagnostic.code === "undefined-glossary-term" ||
				diagnostic.code === "conflicting-glossary-definitions"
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
