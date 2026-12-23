import type { CourseIdentitySession } from "../main/identity-store";
import { resolveLessonSources } from "../main/lesson-source";
import { canvasTextBindings } from "../main/operations/canvas-text-bindings";

export async function canvasTextFields(root: string, identitySession?: CourseIdentitySession) {
	return canvasTextBindings(await resolveLessonSources(root, {}, { identitySession }));
}
