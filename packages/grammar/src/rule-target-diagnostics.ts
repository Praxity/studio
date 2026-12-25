import type { ReadLessonResult } from "./read-lesson.ts";
import { type CourseDiagnostic, validateCourse } from "./v4/schema.ts";

export function ruleTargetDiagnostics(
	lessons: readonly { path: string; read: ReadLessonResult }[],
): CourseDiagnostic[] {
	const variables = new Set<unknown>();
	return validateCourse(
		lessons.map(({ path, read }) => ({ path, tree: read.tree })),
	).diagnostics.filter(({ code, message: { args } }) => {
		if (code === "logic-block-other-page") return true;
		if (code !== "unknown-logic-name") return false;
		if (args.kind !== "variable") return true;
		return !variables.has(args.name) && variables.add(args.name);
	});
}
