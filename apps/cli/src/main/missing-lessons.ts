import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { createTranslator } from "use-intl/core";
import type { FileTreeNode } from "../shared/types";
import cliEn from "./cli-messages/en.json" with { type: "json" };
import cliFr from "./cli-messages/fr.json" with { type: "json" };
import { COURSE_MANIFEST_FILENAME, type CourseManifestData } from "./course-manifest-io";
import type { AuthorWarning } from "./export/accessibility-enforcement";
import { readProjectTree } from "./project-tree";

type ListedLessons = Pick<CourseManifestData, "missingLessons" | "orderedLessons">;

export class MissingLessonError extends Error {}

const baseName = (file: string) => file.split(/[\\/]/).at(-1) ?? file;
const looseName = (file: string) => baseName(file).normalize("NFC").toLowerCase();

function filesIn(nodes: readonly FileTreeNode[]): string[] {
	return nodes.flatMap((node) =>
		node.type === "directory" ? filesIn(node.children ?? []) : [node.path.replaceAll("\\", "/")],
	);
}

export async function missingLessonWarnings(
	courseDir: string,
	{ missingLessons, orderedLessons }: ListedLessons,
	locale: "en" | "fr" = "en",
): Promise<AuthorWarning[]> {
	if (!missingLessons.length) return [];
	const t = createTranslator({
		locale,
		messages: locale === "fr" ? cliFr : cliEn,
		namespace: "missingLesson",
	});
	const files = filesIn(await readProjectTree(courseDir, { nestedCourses: false }))
		.filter((file) => !orderedLessons.includes(file))
		.sort((a, b) => Number(a.includes("/")) - Number(b.includes("/")));
	return Promise.all(
		missingLessons.map(async (listed) => {
			const found = files.find((file) => looseName(file) === looseName(listed));
			const linked =
				!found &&
				(await lstat(join(courseDir, listed)).then(
					(entry) => entry.isSymbolicLink(),
					() => false,
				));
			const kind = linked
				? "link"
				: !found
					? "absent"
					: !found.endsWith(".prax")
						? "extension"
						: found.includes("/")
							? "folder"
							: found !== listed && found.normalize("NFC") === listed.normalize("NFC")
								? "accents"
								: "name";
			const name = baseName(kind === "extension" ? listed : (found ?? listed));
			const values = { listed, found: found ?? listed, name };
			return {
				code: "lesson-missing",
				severity: "warning" as const,
				file: COURSE_MANIFEST_FILENAME,
				message: t(`${kind}.message`, values),
				hint: t(`${kind}.hint`, values),
			};
		}),
	);
}

export async function assertListedLessons(
	courseDir: string,
	listed: ListedLessons,
	locale?: "en" | "fr",
): Promise<void> {
	const missing = await missingLessonWarnings(courseDir, listed, locale);
	if (missing.length)
		throw new MissingLessonError(
			missing.map(({ message, hint }) => `${message}. ${hint}`).join("\n"),
		);
}
