import type { ReadLessonResult } from "./read-lesson.ts";
import { type CourseDiagnostic, validateCourse } from "./v4/schema.ts";

export function ruleTargetDiagnostics(
	lessons: readonly { path: string; read: ReadLessonResult }[],
): CourseDiagnostic[] {
	return validateCourse(
		lessons.map(({ path, read }) => ({ path, tree: read.tree })),
	).diagnostics.filter(
		(diagnostic) =>
			diagnostic.code === "logic-block-other-page" ||
			(diagnostic.code === "unknown-logic-name" && diagnostic.message.args.kind !== "variable"),
	);
}
